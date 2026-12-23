import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { vision } from '../ar/vision';
import { perf, quality } from '../quality';

/**
 * Screen area (uv 0..1 from the top-left) where the 3D scene must stay visible even though a
 * hand is there – e.g. the pet sitting on a child's palm is in front of that palm.
 */
export const occlusionHole = { on: false, x: 0.5, y: 0.5, rx: 0.1, ry: 0.1 };

/**
 * Lets real people and hands appear IN FRONT of the pet world.
 * Drawn last, it fades the 3D picture out wherever the vision mask says a person or hand is,
 * so the real camera image (video underneath, or the AR passthrough) shows through.
 *
 * Edges: the mask is low resolution (~256 px), so it is upsampled with a joint bilateral
 * filter guided by the full-resolution camera picture – mask samples whose colour matches
 * this pixel count more – which snaps the cut-out to the real outline of hair, shoulders and
 * fingers instead of a blurry blob. Pixels far from any edge skip the work entirely, and only the
 * part of the screen that has a person or hand in it is drawn at all.
 */
export function Occluder() {
  const radius = quality.tier === 'high' ? 2 : 1;
  const { mesh, tex, mat } = useMemo(() => {
    const tex = new THREE.CanvasTexture(vision.mask);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    const mat = new THREE.ShaderMaterial({
      defines: { R: radius },
      uniforms: {
        tMask: { value: tex },
        tGuide: { value: null as THREE.Texture | null },
        uGuide: { value: 0 },
        uScale: { value: new THREE.Vector2(1, 1) },
        uOffset: { value: new THREE.Vector2() },
        uTexel: { value: new THREE.Vector2(1 / 256, 1 / 256) },
        uHole: { value: new THREE.Vector4(0.5, 0.5, 0, 0) },
        uRect: { value: new THREE.Vector4(0, 0, 1, 1) },
      },
      vertexShader: /* glsl */ `
        uniform vec4 uRect;
        varying vec2 vUv;
        void main() { vUv = mix(uRect.xy, uRect.zw, uv); gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tMask, tGuide;
        uniform float uGuide;
        uniform vec2 uScale, uOffset, uTexel;
        uniform vec4 uHole;
        varying vec2 vUv;
        float m(vec2 p) { return texture2D(tMask, p).a; }
        void main() {
          vec2 img = vec2(vUv.x, 1.0 - vUv.y) * uScale + uOffset;
          if (img.x < 0.0 || img.y < 0.0 || img.x > 1.0 || img.y > 1.0) discard;
          vec2 t = vec2(img.x, 1.0 - img.y);
          // Quick look around: nothing there (most of the screen) -> no work at all.
          vec2 o = uTexel * float(R) * 1.5;
          float c = m(t);
          vec4 n = vec4(m(t + vec2(o.x, 0.0)), m(t - vec2(o.x, 0.0)), m(t + vec2(0.0, o.y)), m(t - vec2(0.0, o.y)));
          float lo = min(min(min(n.x, n.y), min(n.z, n.w)), c);
          float hi = max(max(max(n.x, n.y), max(n.z, n.w)), c);
          if (hi < 0.02) discard;
          float a;
          if (lo > 0.98) a = 1.0;
          else if (uGuide > 0.5) {
            // Joint bilateral upsampling guided by the camera colours.
            vec3 c0 = texture2D(tGuide, t).rgb;
            float sum = 0.0, wsum = 0.0;
            for (int j = -R; j <= R; j++)
              for (int i = -R; i <= R; i++) {
                vec2 p = t + vec2(float(i), float(j)) * uTexel;
                vec3 d = texture2D(tGuide, p).rgb - c0;
                float w = exp(-float(i * i + j * j) / (0.9 * float(R * R) + 0.6) - dot(d, d) * 28.0);
                sum += m(p) * w;
                wsum += w;
              }
            a = sum / max(wsum, 1e-4);
            a = smoothstep(0.3, 0.7, a);
          } else {
            // No camera picture to follow (WebXR): soft tent blur, then re-sharpen.
            vec2 q = uTexel * 1.5;
            a = c * 0.25;
            a += (m(t + vec2(q.x, 0.0)) + m(t - vec2(q.x, 0.0)) + m(t + vec2(0.0, q.y)) + m(t - vec2(0.0, q.y))) * 0.125;
            a += (m(t + q) + m(t - q) + m(t + vec2(q.x, -q.y)) + m(t + vec2(-q.x, q.y))) * 0.0625;
            a = smoothstep(0.2, 0.8, a);
          }
          if (uHole.z > 0.0) {
            vec2 h = (vec2(vUv.x, 1.0 - vUv.y) - uHole.xy) / uHole.zw;
            a *= smoothstep(0.8, 1.0, length(h));
          }
          gl_FragColor = vec4(0.0, 0.0, 0.0, a);
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      // result = destination * (1 - mask): erases both colour and alpha where people are.
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 10000;
    mesh.raycast = () => undefined;
    return { mesh, tex, mat };
  }, [radius]);

  // The camera video as a texture (the guide for the edges). The weakest devices skip it.
  const guide = useRef<{ video: HTMLVideoElement; tex: THREE.VideoTexture } | null>(null);
  useEffect(
    () => () => {
      tex.dispose();
      mat.dispose();
      mesh.geometry.dispose();
      guide.current?.tex.dispose();
      guide.current = null;
    },
    [tex, mat, mesh],
  );

  const seen = useRef(-1);
  const size = useRef('');
  useFrame(() => {
    mesh.visible = vision.running && vision.covering;
    if (!mesh.visible) return;
    if (vision.maskVersion !== seen.current) {
      seen.current = vision.maskVersion;
      // The GPU texture can't grow in place: reallocate it when the mask size changes.
      const s = `${vision.mask.width}x${vision.mask.height}`;
      if (s !== size.current) {
        size.current = s;
        tex.dispose();
      }
      tex.needsUpdate = true;
      mat.uniforms.uTexel.value.set(1 / Math.max(1, vision.mask.width), 1 / Math.max(1, vision.mask.height));
    }
    const video = perf.sharpEdges ? vision.guide : null;
    if (video !== (guide.current?.video ?? null)) {
      guide.current?.tex.dispose();
      guide.current = null;
      if (video) {
        const vt = new THREE.VideoTexture(video);
        vt.minFilter = vt.magFilter = THREE.LinearFilter;
        vt.generateMipmaps = false;
        guide.current = { video, tex: vt };
      }
      mat.uniforms.tGuide.value = guide.current?.tex ?? null;
    }
    mat.uniforms.uGuide.value = guide.current && video && video.readyState >= 2 ? 1 : 0;
    mat.uniforms.uScale.value.set(vision.uvScale[0], vision.uvScale[1]);
    mat.uniforms.uOffset.value.set(vision.uvOffset[0], vision.uvOffset[1]);
    // Where that part of the camera picture is on screen, with room for the edge filter.
    const [x0, y0, x1, y1] = vision.bounds;
    const px = (radius * 1.5 + 2) * mat.uniforms.uTexel.value.x, py = (radius * 1.5 + 2) * mat.uniforms.uTexel.value.y;
    const [sx, sy] = vision.uvScale, [ox, oy] = vision.uvOffset;
    const clamp = THREE.MathUtils.clamp;
    const left = clamp((x0 - px - ox) / sx, 0, 1), right = clamp((x1 + px - ox) / sx, 0, 1), top = clamp((y0 - py - oy) / sy, 0, 1), bottom = clamp((y1 + py - oy) / sy, 0, 1);
    mesh.visible = right > left && bottom > top;
    mat.uniforms.uRect.value.set(left, 1 - bottom, right, 1 - top);
    const h = occlusionHole;
    mat.uniforms.uHole.value.set(h.x, h.y, h.on ? h.rx : 0, h.on ? h.ry : 1);
  });
  return <primitive object={mesh} />;
}