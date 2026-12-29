import * as THREE from 'three';
import { fingerRadius } from '../ar/gestures';
import { fitFrame } from '../ar/motion';
import type { TrackedHand } from '../ar/vision';
import type { Box } from '../ar/visionCore';
import { CameraCopy, passMaterial, pictureTarget, runPass } from './screenPass';

/**
 * Cuts real people and hands out of the 3D picture, on the GPU.
 *
 * People: the model's mask is only 256 px. When a new one arrives it is sharpened once, against the
 * colours of the very picture it was made from, and packed together with those colours. Every
 * screen frame then only looks at the thin band along the outline: the mask's gradient is a vector
 * pointing into the person, which tells what the person and the background look like right there.
 * Where the live camera pixel lies on the line between those two colours is how much it covers,
 * so the cut follows the real edge even if the person moved since the mask was made.
 *
 * Hands: 21 tracked points joined by tapered capsules, drawn as shapes at full screen resolution.
 * Their edges move to where the picture changes from this finger's skin to what is right beside it.
 * Where both look alike (a wooden floor, the next finger) colour says nothing and the shape is used as it is.
 */

/** Size of the packed mask: enough for clean outlines, small enough to filter thoroughly. */
const PACK_SIZE = 512;

const HOLE = /* glsl */ `
  uniform vec4 uHole;
  float hole(vec2 s) { return uHole.z > 0.0 ? smoothstep(0.8, 1.0, length((s - uHole.xy) / uHole.zw)) : 1.0; }`;

// result = destination * (1 - mask): erases both colour and alpha where people are.
const ERASE = {
  transparent: true,
  depthTest: false,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.ZeroFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
} as const;

/** Bones as [from, to, thickness at from, thickness at to]; 1 = a finger. The last two rows fill the palm. */
const BONES = [
  [0, 1, 1.5, 1.35], [1, 2, 1.35, 1.15], [2, 3, 1.15, 1.02], [3, 4, 1.02, 0.86],
  [5, 6, 1.12, 1], [6, 7, 1, 0.92], [7, 8, 0.92, 0.8],
  [9, 10, 1.12, 1], [10, 11, 1, 0.92], [11, 12, 0.92, 0.8],
  [13, 14, 1.12, 1], [14, 15, 1, 0.9], [15, 16, 0.9, 0.78],
  [17, 18, 1.05, 0.9], [18, 19, 0.9, 0.8], [19, 20, 0.8, 0.7],
  [0, 5, 1.6, 1.3], [0, 9, 1.6, 1.4], [0, 13, 1.6, 1.4], [0, 17, 1.6, 1.25],
  [1, 5, 1.3, 1.3], [1, 9, 1.4, 1.3], [2, 5, 1.1, 1.2],
];
const MAX_SHAPES = (BONES.length + 1) * 2;

const inverse = new THREE.Matrix3(), m3 = new THREE.Matrix3();
const corner = new THREE.Vector3();

export class Cutout {
  readonly group = new THREE.Group();
  private readonly copy = new CameraCopy();
  /** Colours of the picture the next mask will belong to, and the finished colours + mask. */
  private readonly colours = pictureTarget();
  private readonly pack = pictureTarget();
  private hasColours = false;
  private readonly mask = new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat);
  private readonly refine = passMaterial(
    /* glsl */ `
      uniform sampler2D tMask, tColour;
      uniform float uColour;
      uniform vec2 uTexel;
      varying vec2 vUv;
      float m(vec2 p) { return texture2D(tMask, vec2(p.x, 1.0 - p.y)).r; } // the mask starts at the top
      void main() {
        vec4 c = vec4(texture2D(tColour, vUv).rgb * uColour, m(vUv));
        vec2 o = uTexel * 2.5;
        float e = m(vUv + vec2(o.x, 0.0)), w = m(vUv - vec2(o.x, 0.0)), n = m(vUv + vec2(0.0, o.y)), s = m(vUv - vec2(0.0, o.y));
        float lo = min(min(min(e, w), min(n, s)), c.a), hi = max(max(max(e, w), max(n, s)), c.a);
        if (uColour > 0.5 && hi - lo > 0.05) {
          float sum = 0.0, total = 0.0;
          for (int j = -3; j <= 3; j++)
            for (int i = -3; i <= 3; i++) {
              vec2 p = vUv + vec2(float(i), float(j)) * uTexel;
              vec3 d = texture2D(tColour, p).rgb - c.rgb;
              float k = exp(-float(i * i + j * j) * 0.16 - dot(d, d) * 60.0);
              sum += m(p) * k;
              total += k;
            }
          c.a = sum / total;
        }
        gl_FragColor = c;
      }`,
    { tMask: { value: this.mask }, tColour: { value: this.colours.texture }, uColour: { value: 0 }, uTexel: { value: new THREE.Vector2() } },
  );

  private readonly shared = { tLive: { value: null as THREE.Texture | null }, uGuide: { value: 0 }, uLive: { value: new THREE.Vector4(1, 1, 0, 0) }, uHole: { value: new THREE.Vector4(0.5, 0.5, 0, 0) } };
  private readonly personUniforms = { ...this.shared, tPack: { value: this.pack.texture }, uTexel: { value: new THREE.Vector2() }, uRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uToMask: { value: new THREE.Matrix3() } };
  private readonly handUniforms = { ...this.shared, uView: { value: new THREE.Vector2(1, 1) } };

  readonly person = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      ...ERASE,
      uniforms: this.personUniforms,
      vertexShader: /* glsl */ `
        uniform vec4 uRect, uLive;
        uniform mat3 uToMask;
        varying vec2 vUv, vLive;
        varying vec3 vMask;
        void main() {
          vUv = mix(uRect.xy, uRect.zw, uv);
          vMask = uToMask * vec3(vUv, 1.0);
          vLive = vUv * uLive.xy + uLive.zw;
          gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tPack, tLive;
        uniform float uGuide;
        uniform vec2 uTexel;
        varying vec2 vUv, vLive;
        varying vec3 vMask;
        ${HOLE}
        float d2(vec3 a, vec3 b) { vec3 d = a - b; return dot(d, d); }
        void main() {
          vec2 p = vMask.xy / vMask.z;
          // Quick look around: nothing there (most of the screen) or fully inside -> no more work.
          vec2 o = uTexel * 1.5;
          vec4 c = texture2D(tPack, p);
          vec4 e = texture2D(tPack, p + vec2(o.x, 0.0)), w = texture2D(tPack, p - vec2(o.x, 0.0));
          vec4 n = texture2D(tPack, p + vec2(0.0, o.y)), s = texture2D(tPack, p - vec2(0.0, o.y));
          vec4 around = vec4(e.a, w.a, n.a, s.a);
          float hi = max(max(max(e.a, w.a), max(n.a, s.a)), c.a);
          if (hi < 0.02) discard;
          float a = 1.0;
          if (min(min(min(e.a, w.a), min(n.a, s.a)), c.a) < 0.98) {
            a = smoothstep(0.1, 0.9, (c.a * 2.0 + dot(around, vec4(1.0))) / 6.0);
            vec2 g = vec2(e.a - w.a, n.a - s.a);
            float steep = length(g);
            if (uGuide > 0.5 && steep > 0.02) {
              // The gradient points into the person: collect both sides' colours along it.
              vec2 d = g / steep * uTexel * 4.0;
              vec4 i = texture2D(tPack, p + d), u = texture2D(tPack, p - d);
              vec4 rest = 1.0 - around;
              float wi = i.a * 2.0, wu = (1.0 - u.a) * 2.0;
              float si = max(wi + dot(around, vec4(1.0)), 0.01), su = max(wu + dot(rest, vec4(1.0)), 0.01);
              vec3 inside = (i.rgb * wi + e.rgb * around.x + w.rgb * around.y + n.rgb * around.z + s.rgb * around.w) / si;
              vec3 outside = (u.rgb * wu + e.rgb * rest.x + w.rgb * rest.y + n.rgb * rest.z + s.rgb * rest.w) / su;
              // How mixed each side is by itself: in a busy pattern colour says little about the edge.
              float busy = (d2(i.rgb, inside) * wi + d2(e.rgb, inside) * around.x + d2(w.rgb, inside) * around.y + d2(n.rgb, inside) * around.z + d2(s.rgb, inside) * around.w) / si
                + (d2(u.rgb, outside) * wu + d2(e.rgb, outside) * rest.x + d2(w.rgb, outside) * rest.y + d2(n.rgb, outside) * rest.z + d2(s.rgb, outside) * rest.w) / su;
              // Where does this pixel lie on the line from background to person?
              vec3 live = texture2D(tLive, vLive).rgb, line = inside - outside, here = live - outside;
              float contrast = dot(line, line);
              float t = clamp(dot(here, line) / max(contrast, 1e-4), 0.0, 1.0);
              float trust = smoothstep(1.2, 3.5, contrast / (busy + 0.004)) * smoothstep(1.2, 0.3, d2(here, line * t) / (contrast + 0.01)) * smoothstep(0.1, 0.5, i.a - u.a);
              // Nothing changed here since the mask was made? Then the mask is still right.
              trust *= smoothstep(0.002, 0.012, d2(live, c.rgb));
              a = mix(a, smoothstep(0.2, 0.8, t), trust);
            }
          }
          gl_FragColor = vec4(0.0, 0.0, 0.0, a * hole(vec2(vUv.x, 1.0 - vUv.y)));
        }`,
    }),
  );

  private readonly lines = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SHAPES * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly strengths = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SHAPES), 1).setUsage(THREE.DynamicDrawUsage);
  private readonly sizes = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SHAPES * 4), 4).setUsage(THREE.DynamicDrawUsage);
  readonly hands: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;

  constructor() {
    this.group.renderOrder = 10000; // after every layer of the 3D scene
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aLine', this.lines);
    g.setAttribute('aSize', this.sizes);
    g.setAttribute('aStrength', this.strengths);
    g.instanceCount = 0;
    this.hands = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        ...ERASE,
        side: THREE.DoubleSide, // screen y points down, which turns the triangles around
        uniforms: this.handUniforms,
        vertexShader: /* glsl */ `
          attribute vec4 aLine; // from, to (px from the top-left of the view)
          attribute vec4 aSize; // radius at both ends (first one negative: a sleeve, not skin), palm centre
          attribute float aStrength;
          uniform vec2 uView;
          uniform vec4 uLive;
          uniform sampler2D tLive;
          uniform float uGuide;
          varying vec2 vPos, vUv, vLive;
          varying vec4 vShape;
          varying vec3 vSkin, vLeft, vRight;
          varying float vStrength;
          vec3 look(vec2 px) { vec2 s = px / uView; return texture2D(tLive, vec2(s.x, 1.0 - s.y) * uLive.xy + uLive.zw).rgb; }
          void main() {
            vec2 along = aLine.zw - aLine.xy;
            float len = max(length(along), 0.001);
            vec2 x = along / len, y = vec2(-x.y, x.x);
            float r = max(abs(aSize.x), aSize.y) * 1.6 + 1.5;
            // Local space: x along the bone, y across it.
            vPos = vec2(position.x > 0.0 ? len + r : -r, position.y * r);
            vShape = vec4(len, abs(aSize.xy), aSize.x < 0.0 ? 1.0 : 0.0);
            vec2 px = aLine.xy + x * vPos.x + y * vPos.y;
            vUv = px / uView;
            vLive = vec2(vUv.x, 1.0 - vUv.y) * uLive.xy + uLive.zw;
            // This hand's skin in this light: the palm is the safest place to look.
            vSkin = vLeft = vRight = vec3(0.0);
            vStrength = aStrength;
            if (uGuide > 0.5) {
              vec2 k = aSize.zw;
              float q = abs(aSize.x) * 0.7;
              vSkin = (look(k) * 2.0 + look(k + vec2(q, 0.0)) + look(k - vec2(q, 0.0)) + look(k + vec2(0.0, q)) + look(k - vec2(0.0, q))) / 6.0;
              // A finger is often lighter or darker than the palm: use its own middle, if that is skin at all.
              vec2 mid = (aLine.xy + aLine.zw) * 0.5, side = y * max(abs(aSize.x), aSize.y) * 1.9;
              vec3 own = look(mid), v = own - vSkin;
              vec3 tint = v - dot(v, vec3(0.299, 0.587, 0.114));
              vSkin = mix(vSkin, own, 0.7 * smoothstep(0.03, 0.008, dot(tint, tint)));
              vLeft = look(mid - side);
              vRight = look(mid + side);
            }
            gl_Position = vec4(vUv.x * 2.0 - 1.0, 1.0 - vUv.y * 2.0, 0.0, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D tLive;
          uniform float uGuide;
          varying vec2 vPos, vUv, vLive;
          varying vec4 vShape;
          varying vec3 vSkin, vLeft, vRight;
          varying float vStrength;
          ${HOLE}
          void main() {
            // Distance to a tapered capsule, as a share of the finger's thickness.
            float len = vShape.x, r0 = vShape.y, r1 = vShape.z;
            float b = clamp((r0 - r1) / len, -0.99, 0.99), k = sqrt(1.0 - b * b);
            vec2 p = vec2(abs(vPos.y), vPos.x);
            float h = dot(p, vec2(-b, k));
            float d = h < 0.0 ? length(p) - r0 : h > k * len ? length(p - vec2(0.0, len)) - r1 : dot(p, vec2(k, b)) - r0;
            d /= mix(r0, r1, clamp(vPos.x / len, 0.0, 1.0));
            if (d > 0.55) discard;
            float soft = 0.2;
            if (uGuide > 0.5 && vShape.w < 0.5 && d > -0.45) {
              // Brightness changes a lot across a hand, its tint hardly does.
              vec3 live = texture2D(tLive, vLive).rgb, v = live - vSkin;
              float light = dot(v, vec3(0.299, 0.587, 0.114));
              vec3 tint = v - light;
              float like = exp(-dot(tint, tint) * 90.0 - light * light * 5.0);
              like = smoothstep(0.1, 0.6, like);
              // Where between the background beside the finger (0) and its skin (1) is this pixel?
              vec3 back = vPos.y < 0.0 ? vLeft : vRight, line = vSkin - back;
              float contrast = dot(line, line);
              float t = smoothstep(0.25, 0.75, dot(live - back, line) / max(contrast, 1e-4));
              // Cut away only what is skin by neither measure, and grow only over what is skin by both.
              // With more skin beside it (the palm, the next finger) only the skin colour itself can tell.
              d += mix(mix(0.28, -0.05, like), 0.28 * (1.0 - max(like, t)) - 0.22 * min(like, t), smoothstep(0.008, 0.04, contrast));
              soft = 0.16;
            }
            gl_FragColor = vec4(0.0, 0.0, 0.0, smoothstep(soft, -soft, d) * vStrength * hole(vUv));
          }`,
      }),
    );
    for (const m of [this.person, this.hands]) {
      m.frustumCulled = false;
      m.renderOrder = 10000;
      m.raycast = () => undefined;
      m.visible = false;
      this.group.add(m);
    }
  }

  /** Keeps the colours of the picture that is being analysed for the next mask (null = no camera picture to look at). */
  capture(gl: THREE.WebGLRenderer, camera: THREE.Texture | null, width: number, height: number) {
    this.hasColours = !!camera;
    if (!camera) return;
    this.colours.setSize(...fitFrame(width, height, PACK_SIZE));
    this.copy.run(gl, camera, this.colours);
  }

  /** A new mask arrived. */
  setMask(gl: THREE.WebGLRenderer, data: Uint8Array<ArrayBuffer>, w: number, h: number) {
    const im = this.mask.image;
    if (im.width !== w || im.height !== h) this.mask.dispose(); // GPU textures can't change size in place
    this.mask.image = { data, width: w, height: h };
    this.mask.minFilter = this.mask.magFilter = THREE.LinearFilter;
    this.mask.needsUpdate = true;
    if (this.hasColours) this.pack.setSize(this.colours.width, this.colours.height);
    else this.pack.setSize(w, h);
    this.refine.uniforms.uColour.value = this.hasColours ? 1 : 0;
    this.refine.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.personUniforms.uTexel.value.set(1 / w, 1 / h);
    runPass(gl, this.refine, this.pack);
  }

  /** The camera picture on screen now (null = soft edges), and where it is: image = screen * scale + offset (from the top-left). */
  setLive(live: THREE.Texture | null, scale: readonly number[], offset: readonly number[]) {
    this.shared.tLive.value = live;
    this.shared.uGuide.value = live ? 1 : 0;
    this.shared.uLive.value.set(scale[0], scale[1], offset[0], 1 - scale[1] - offset[1]);
  }

  setHole(on: boolean, x: number, y: number, rx: number, ry: number) {
    this.shared.uHole.value.set(x, y, on ? rx : 0, on ? ry : 1);
  }

  /** Draws the person. `box` = covered part of the mask; `shift` moves a screen point to where it was in the mask's picture. */
  placePerson(box: Box, scale: readonly number[], offset: readonly number[], shift: THREE.Matrix3 | null) {
    // Screen (from the top-left) -> mask (from the top-left).
    const toMask = this.personUniforms.uToMask.value.set(scale[0], 0, offset[0], 0, scale[1], offset[1], 0, 0, 1);
    if (shift) toMask.multiply(shift);
    // The covered box on screen, with room for the edge filter. Someone cut off by the picture's edge goes on past it.
    inverse.copy(toMask).invert();
    const t = this.personUniforms.uTexel.value;
    const x0 = box[0] <= 0 ? -0.2 : box[0] - t.x * 4, x1 = box[2] >= 1 ? 1.2 : box[2] + t.x * 4;
    const y0 = box[1] <= 0 ? -0.2 : box[1] - t.y * 4, y1 = box[3] >= 1 ? 1.2 : box[3] + t.y * 4;
    let left = 1, right = 0, top = 1, bottom = 0;
    for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
      corner.set(x, y, 1).applyMatrix3(inverse);
      left = Math.min(left, corner.x / corner.z);
      right = Math.max(right, corner.x / corner.z);
      top = Math.min(top, corner.y / corner.z);
      bottom = Math.max(bottom, corner.y / corner.z);
    }
    left = Math.max(0, left);
    top = Math.max(0, top);
    right = Math.min(1, right);
    bottom = Math.min(1, bottom);
    this.person.visible = right > left && bottom > top;
    this.personUniforms.uRect.value.set(left, 1 - bottom, right, 1 - top);
    // GPU textures count from the bottom: flip both ends.
    toMask.premultiply(m3.set(1, 0, 0, 0, -1, 1, 0, 0, 1)).multiply(m3.set(1, 0, 0, 0, -1, 1, 0, 0, 1));
  }

  /** Draws the hands. Points in CSS px; `forearm` also covers the arm behind the wrist (when no person mask does). */
  placeHands(hands: readonly Pick<TrackedHand, 'pts' | 'world' | 'strength'>[], view: { left: number; top: number; width: number; height: number }, forearm: boolean) {
    const L = this.lines.array as Float32Array, S = this.sizes.array as Float32Array;
    let n = 0;
    for (const { pts: P, world, strength } of hands.slice(0, 2)) {
      const finger = Math.max(1, fingerRadius(P, world));
      const px = (P[0].x + P[5].x + P[9].x * 2 + P[17].x) / 5 - view.left, py = (P[0].y + P[5].y + P[9].y * 2 + P[17].y) / 5 - view.top;
      const add = (x0: number, y0: number, x1: number, y1: number, r0: number, r1: number) => {
        L.set([x0 - view.left, y0 - view.top, x1 - view.left, y1 - view.top], n * 4);
        S.set([finger * r0, finger * r1, px, py], n * 4);
        this.strengths.array[n] = strength;
        n++;
      };
      for (const [i, j, r0, r1] of BONES) add(P[i].x, P[i].y, P[j].x, P[j].y, r0, r1);
      if (forearm) add(P[0].x, P[0].y, P[0].x + (P[0].x - P[9].x) * 3, P[0].y + (P[0].y - P[9].y) * 3, -1.9, 2.4);
    }
    this.hands.geometry.instanceCount = n;
    this.hands.visible = n > 0;
    if (!n) return;
    this.handUniforms.uView.value.set(view.width, view.height);
    for (const a of [this.lines, this.sizes, this.strengths]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
  }

  dispose() {
    this.copy.dispose();
    this.colours.dispose();
    this.pack.dispose();
    this.mask.dispose();
    this.refine.dispose();
    for (const m of [this.person, this.hands]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
