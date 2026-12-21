import * as THREE from 'three';

/**
 * Shared, cached materials and geometries for all procedural models.
 * Everything here lives for the whole app session and is reused across pets, foods and
 * thumbnails, so it must NOT be disposed by individual models.
 */

let gradient: THREE.DataTexture | null = null;
function toonGradient() {
  if (!gradient) {
    const data = new Uint8Array([150, 150, 150, 255, 215, 215, 215, 255, 255, 255, 255, 255]);
    gradient = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
    gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
    gradient.needsUpdate = true;
  }
  return gradient;
}

/** Pushes a colour towards a richer, more saturated version of itself so everything pops. */
export function vivid(hex: string) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return c.setHSL(hsl.h, Math.min(1, hsl.s * 1.12 + 0.03), hsl.l > 0.85 ? hsl.l : hsl.l * 0.96);
}

const materials = new Map<string, THREE.Material>();
export function toon(color: string, opts: { emissive?: string; transparent?: boolean; opacity?: number } = {}) {
  const key = `${color}|${opts.emissive ?? ''}|${opts.opacity ?? 1}`;
  let m = materials.get(key);
  if (!m) {
    m = new THREE.MeshToonMaterial({
      color: vivid(color),
      gradientMap: toonGradient(),
      emissive: opts.emissive ?? '#000000',
      transparent: opts.transparent ?? (opts.opacity ?? 1) < 1,
      opacity: opts.opacity ?? 1,
    });
    m.userData.shared = true;
    materials.set(key, m);
  }
  return m;
}

const geometries = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry) {
  let g = geometries.get(key);
  if (!g) {
    g = make();
    g.userData.shared = true;
    geometries.set(key, g);
  }
  return g;
}

// ---- Quad-only meshes: every primitive below is built from a subdivided box grid, so the
// topology is pure quads (each quad is split into two triangles only for the GPU). ----

/** Cube-sphere of radius `r` (even quad distribution, no poles). */
function quadSphere(n: number, r = 1) {
  const g = new THREE.BoxGeometry(2, 2, 2, n, n, n);
  const p = g.attributes.position as THREE.BufferAttribute;
  const nr = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const sx = x * Math.sqrt(1 - (y * y) / 2 - (z * z) / 2 + (y * y * z * z) / 3);
    const sy = y * Math.sqrt(1 - (x * x) / 2 - (z * z) / 2 + (x * x * z * z) / 3);
    const sz = z * Math.sqrt(1 - (x * x) / 2 - (y * y) / 2 + (x * x * y * y) / 3);
    p.setXYZ(i, sx * r, sy * r, sz * r);
    nr.setXYZ(i, sx, sy, sz);
  }
  return g;
}

/** Capsule of radius 0.5 and total height 2, from a cube-sphere with its halves pulled apart. */
function quadCapsule(n: number) {
  const g = quadSphere(n, 0.5);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + (p.getY(i) >= 0 ? 0.5 : -0.5));
  return g;
}

/** Cylinder (radius 1 at the bottom, `top` at the top, height 1) from a box grid mapped square -> disc. */
function quadCylinder(top: number, n: number, rows: number) {
  const g = new THREE.BoxGeometry(1, 1, 1, n, rows, n);
  const p = g.attributes.position as THREE.BufferAttribute;
  const nr = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2, v = p.getZ(i) * 2, y = p.getY(i);
    const x = u * Math.sqrt(1 - (v * v) / 2), z = v * Math.sqrt(1 - (u * u) / 2);
    const rad = THREE.MathUtils.lerp(1, top, y + 0.5);
    p.setXYZ(i, x * rad, y, z * rad);
    if (Math.abs(nr.getY(i)) > 0.5) nr.setXYZ(i, 0, Math.sign(nr.getY(i)), 0);
    else {
      const l = Math.hypot(x, z) || 1;
      nr.setXYZ(i, x / l, 0, z / l);
    }
  }
  return g;
}

function quadRoundBox(r: number) {
  const g = new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  const p = g.attributes.position as THREE.BufferAttribute;
  const nr = g.attributes.normal as THREE.BufferAttribute;
  const v = new THREE.Vector3(), inner = new THREE.Vector3();
  const lim = 0.5 - r;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    inner.set(THREE.MathUtils.clamp(v.x, -lim, lim), THREE.MathUtils.clamp(v.y, -lim, lim), THREE.MathUtils.clamp(v.z, -lim, lim));
    v.sub(inner).normalize();
    nr.setXYZ(i, v.x, v.y, v.z);
    p.setXYZ(i, inner.x + v.x * r, inner.y + v.y * r, inner.z + v.z * r);
  }
  return g;
}

export const geo = {
  sphere: (seg = 20) => cached(`sphere${seg}`, () => quadSphere(Math.max(3, Math.round(seg * 0.6)))),
  cylinder: (top = 1, seg = 16) => cached(`cyl${top}-${seg}`, () => quadCylinder(top, Math.max(2, Math.round(seg / 3)), 2)),
  cone: (seg = 16) => cached(`cone${seg}`, () => quadCylinder(0.04, Math.max(2, Math.round(seg / 3)), 4)),
  capsule: () => cached('capsule', () => quadCapsule(7)),
  box: () => cached('box', () => new THREE.BoxGeometry(1, 1, 1)),
  roundBox: () => cached('roundbox', () => quadRoundBox(0.1)),
  torus: (arc = Math.PI * 2) => cached(`torus${arc.toFixed(2)}`, () => new THREE.TorusGeometry(1, 0.32, 10, 24, arc)),
  circle: () => cached('circle', () => new THREE.CircleGeometry(1, 32)),
};

export function mesh(
  g: THREE.BufferGeometry,
  color: string,
  pos: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] | number = 1,
  rot: [number, number, number] = [0, 0, 0],
) {
  const m = new THREE.Mesh(g, toon(color));
  m.position.set(...pos);
  if (typeof scale === 'number') m.scale.setScalar(scale);
  else m.scale.set(...scale);
  m.rotation.set(...rot);
  return m;
}

/** An empty group used as an animation pivot. */
export function pivot(pos: [number, number, number] = [0, 0, 0], ...children: THREE.Object3D[]) {
  const g = new THREE.Group();
  g.position.set(...pos);
  if (children.length) g.add(...children);
  return g;
}

// ---- Fur: shell rendering. The base mesh is drawn normally and a few offset "shells" are
// drawn on top in ONE instanced draw call; each shell keeps only the strands still tall enough. ----

/** Shared clock for the fur sway; advanced by the pet animation. */
export const furTime = { value: 0 };
const SHELLS = 16;
const furMaterials = new Map<string, THREE.Material>();
const shellGeometries = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

function shellGeometry(g: THREE.BufferGeometry) {
  let s = shellGeometries.get(g);
  if (!s) {
    s = new THREE.InstancedBufferGeometry();
    s.index = g.index;
    for (const [name, attr] of Object.entries(g.attributes)) s.setAttribute(name, attr);
    s.setAttribute('aLayer', new THREE.InstancedBufferAttribute(Float32Array.from({ length: SHELLS }, (_, i) => (i + 1) / SHELLS), 1));
    (s as THREE.InstancedBufferGeometry).instanceCount = SHELLS;
    s.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);
    s.userData.shared = true;
    shellGeometries.set(g, s);
  }
  return s;
}

type Clear = [number, number, number, number];

function furMaterial(color: string, length: number, clear: Clear[], minY: number) {
  const key = `minY${minY}|` + `${color}|${length.toFixed(4)}|${clear.map((c) => c.map((v) => v.toFixed(3)).join(',')).join(';')}`;
  let m = furMaterials.get(key);
  if (!m) {
    const mat = new THREE.MeshToonMaterial({ color: vivid(color), gradientMap: toonGradient() });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = furTime;
      sh.uniforms.uLen = { value: length };
      sh.uniforms.uMinY = { value: minY };
      sh.uniforms.uClear = { value: Array.from({ length: 4 }, (_, i) => new THREE.Vector4(...(clear[i] ?? [0, 0, 0, 0]))) };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aLayer;\nvarying vec3 vFurPos;\nvarying float vLayer;\nuniform float uTime;\nuniform float uLen;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vFurPos = position;
          vLayer = aLayer;
          vec3 sway = vec3(sin(uTime * 2.0 + position.y * 9.0), -0.35, cos(uTime * 1.7 + position.x * 9.0)) * 0.18;
          transformed += normalize(normal + sway * aLayer) * uLen * aLayer;
          transformed.y -= 0.5 * uLen * aLayer * aLayer; // strands droop under their own weight`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vFurPos;
          varying float vLayer;
          uniform vec4 uClear[4];
          uniform float uMinY;
          float furHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }`,
        )
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>
          for (int i = 0; i < 4; i++) if (uClear[i].w > 0.0 && distance(vFurPos, uClear[i].xyz) < uClear[i].w) discard;
          if (vFurPos.y < uMinY) discard; // no fur growing out of the underside (paws, feet)
          vec3 fq = vFurPos * 36.0;
          float fh = furHash(floor(fq));
          // Clumps: neighbouring strands share a length and a tone, like real fur.
          float ch = furHash(floor(vFurPos * 7.0) + 7.0);
          if (vLayer > 0.7 + 0.3 * ch) discard;
          // Round strands that thin out towards the tip, with a few gaps so the coat looks natural.
          if (fh < 0.02 || length(fract(fq) - 0.5) > 0.85 * (1.0 - pow(vLayer, 1.9)) * (0.6 + 0.4 * fh)) discard;`,
        )
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.rgb *= mix(0.9, 1.1, vLayer) * (0.9 + 0.2 * fh) * (0.94 + 0.12 * ch);');
    };
    mat.customProgramCacheKey = () => 'fur-shell';
    mat.userData.shared = true;
    furMaterials.set(key, mat);
    m = mat;
  }
  return m;
}

/** Like `mesh()`, but covered in shader fur of `length` (scene units). */
export function furMesh(
  g: THREE.BufferGeometry,
  color: string,
  pos: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] | number = 1,
  rot: [number, number, number] = [0, 0, 0],
  length = 0.075,
  /** Fur-free spheres [x, y, z, radius] in the parent's space (eyes, nose, mouth). */
  clears: Clear[] = [],
  /** Fur is skipped below this local height (keeps paws and feet clean on the floor). */
  minY = -10,
) {
  const m = mesh(g, color, pos, scale, rot);
  const avg = typeof scale === 'number' ? scale : (scale[0] + scale[1] + scale[2]) / 3;
  const sc = typeof scale === 'number' ? [scale, scale, scale] : scale;
  const local = clears.slice(0, 4).map(([x, y, z, r]): Clear => [(x - pos[0]) / sc[0], (y - pos[1]) / sc[1], (z - pos[2]) / sc[2], r / avg]);
  const shells = new THREE.Mesh(shellGeometry(g), furMaterial(color, length / avg, local, minY));
  shells.frustumCulled = false;
  m.add(shells);
  return m;
}
// ---- Feathers: built in the shader from layered 3D noise (no tiling texture, no seams). ----
// Layers, bottom to top: soft colour patches (fbm), rounded downy feathers (cellular noise,
// also used as a bump map so light catches each feather), fine down grain, a paler belly,
// and a fuzzy light rim around the silhouette.

let featherGradient: THREE.DataTexture | null = null;
/** Softer 5-step toon ramp so the feather bumps shade gently instead of in hard bands. */
function softGradient() {
  if (!featherGradient) {
    const v = [150, 185, 212, 236, 255];
    const data = new Uint8Array(v.flatMap((x) => [x, x, x, 255]));
    featherGradient = new THREE.DataTexture(data, v.length, 1, THREE.RGBAFormat);
    featherGradient.minFilter = featherGradient.magFilter = THREE.NearestFilter;
    featherGradient.needsUpdate = true;
  }
  return featherGradient;
}

const FEATHER_GLSL = /* glsl */ `
  varying vec3 vFeatherPos;
  varying vec3 vFeatherNormal;
  varying vec3 vFeatherDir;
  uniform float uBelly;
  uniform vec3 uScl;

  float fHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float fNoise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(fHash(i), fHash(i + vec3(1, 0, 0)), f.x), mix(fHash(i + vec3(0, 1, 0)), fHash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(fHash(i + vec3(0, 0, 1)), fHash(i + vec3(1, 0, 1)), f.x), mix(fHash(i + vec3(0, 1, 1)), fHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float fFbm(vec3 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 4; i++) { s += a * fNoise(p); p = p * 2.03 + 11.3; a *= 0.5; }
    return s;
  }

  // Feathers laid in overlapping rows like roof shingles, all pointing down the body.
  // Each feather is a teardrop with a central shaft and angled barbs.
  // Returns (height, shade, aoFromFeatherAbove, unused).
  vec4 featherAt(float theta, float phi) {
    const float F_TAU = 6.28318530718;
    float rowH = 0.055 / uScl.y;           // spacing between rows (radians)
    float len = rowH * 1.9;                // each feather reaches well over the next row
    float rxz = 0.5 * (uScl.x + uScl.z);
    float r0 = floor(theta / rowH);
    vec4 res = vec4(0.0, 0.8, 0.8, 0.0);
    float best = -1.0;
    for (int k = 0; k < 2; k++) {          // 0 = this row, 1 = the row above, which lies on top
      float r = r0 - float(k);
      float t = (theta - r * rowH) / len;
      if (t < 0.0 || t > 1.05) continue;
      float n = max(4.0, floor(F_TAU * sin(clamp((r + 0.5) * rowH, 0.05, 3.09)) * rxz / 0.062));
      float u = phi / F_TAU * n + (mod(r, 2.0) > 0.5 ? 0.5 : 0.0);
      float c0 = floor(u);
      for (int j = -1; j <= 1; j++) {
        float c = c0 + float(j);
        float id = fHash(vec3(r, mod(c, n), 3.7));
        float tl = t * (0.88 + 0.24 * id);
        if (tl > 1.0) continue;
        float x = u - (c + 0.5) + (id - 0.5) * 0.18;
        float w = 0.7 * pow(sin(3.14159 * tl), 0.5) * (0.55 + 0.45 * tl);
        if (abs(x) >= w) continue;
        float xn = x / w;
        float shaft = 1.0 - smoothstep(0.0, 0.08, abs(xn));
        float barb = 0.5 + 0.5 * sin((tl * 7.0 - abs(xn) * 1.8) * 6.2832 + id * 6.0);
        float h = float(k) * 1.2 + (1.0 - xn * xn) * 0.5 + tl * 0.35 + barb * 0.08 + shaft * 0.06;
        if (h > best) {
          best = h;
          float shade = mix(0.84, 1.1, tl)              // darker root, light fluffy tip
                      * (0.92 + 0.16 * id)              // every feather a slightly different tone
                      * (0.94 + 0.08 * barb)            // fine barb lines
                      * mix(1.0, 0.88, xn * xn)         // edges curl away from the light
                      + shaft * 0.05;
          // Feathers of the lower row sit in the shadow of the row above.
          float ao = k == 0 ? mix(0.72, 1.0, smoothstep(0.42, 0.62, t)) : 1.0;
          res = vec4(h, shade, ao, 0.0);
        }
      }
    }
    return res;
  }

  vec3 featherPerturb(vec3 surfPos, vec3 surfNorm, vec2 dHdxy, float faceDir) {
    vec3 sx = normalize(dFdx(surfPos)), sy = normalize(dFdy(surfPos));
    vec3 r1 = cross(sy, surfNorm), r2 = cross(surfNorm, sx);
    float det = dot(sx, r1) * faceDir;
    vec3 grad = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2);
    return normalize(abs(det) * surfNorm - grad);
  }
`;
const featherMaterials = new Map<string, THREE.Material>();

function featherMaterial(color: string, scale: THREE.Vector3, belly: number) {
  const key = `${color}|${scale.toArray().map((v) => v.toFixed(3)).join(',')}|${belly}`;
  let m = featherMaterials.get(key);
  if (m) return m;
  const mat = new THREE.MeshToonMaterial({ color: vivid(color), gradientMap: softGradient() });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uScl = { value: scale };
    sh.uniforms.uBelly = { value: belly };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFeatherPos;\nvarying vec3 vFeatherNormal;\nvarying vec3 vFeatherDir;\nuniform vec3 uScl;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFeatherPos = position * uScl;\n  vFeatherNormal = normal;\n  vFeatherDir = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${FEATHER_GLSL}`).replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
      {
        vec3 d = normalize(vFeatherDir);
        vec3 fp = vFeatherPos;
        // A little noise on the lookup makes feather outlines soft and fluffy instead of perfect.
        float wob = fNoise(fp * 45.0) - 0.5;
        float theta = acos(clamp(d.y, -1.0, 1.0)) + wob * 0.025;
        float phi = atan(d.z, d.x) + wob * 0.04;
        vec4 f = featherAt(theta, phi);
        float poles = smoothstep(0.1, 0.35, sqrt(max(0.0, 1.0 - d.y * d.y))); // fade to plain down at the very top and bottom
        float h = f.x * poles;

        normal = featherPerturb(-vViewPosition, normal, vec2(dFdx(h), dFdy(h)) * 0.5, faceDirection);

        float down = fFbm(fp * 90.0);
        float patches = fFbm(fp * 4.0);
        vec3 col = diffuseColor.rgb;
        col *= mix(1.0, f.y * f.z, poles);
        col *= 0.95 + 0.1 * down;
        col *= 0.93 + 0.14 * patches;
        vec3 n = normalize(vFeatherNormal);
        float belly = uBelly * smoothstep(0.1, 0.85, n.z) * smoothstep(0.55, -0.35, n.y);
        col = mix(col, mix(col, vec3(1.0, 0.97, 0.8), 0.5), belly);
        float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.4);
        col = mix(col, col * 1.12 + 0.05, rim * (0.35 + 0.4 * down));
        diffuseColor.rgb = col;
      }`,
    );
  };
  mat.customProgramCacheKey = () => 'feather-v3';
  mat.userData.shared = true;
  featherMaterials.set(key, mat);
  return mat;
}

/** Like `mesh()`, but covered in soft stylised feathers. `belly` > 0 adds a pale front. */
export function featherMesh(
  g: THREE.BufferGeometry,
  color: string,
  pos: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] | number = 1,
  rot: [number, number, number] = [0, 0, 0],
  belly = 0,
) {
  const sc = typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale);
  const m = new THREE.Mesh(g, featherMaterial(color, sc, belly));
  m.position.set(...pos);
  m.scale.copy(sc);
  m.rotation.set(...rot);
  return m;
}
/** Soft round shadow texture used instead of real-time shadows (much cheaper on phones). */
let blobTex: THREE.Texture | null = null;
export function blobShadow(size = 1, opacity = 0.28) {
  if (!blobTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    const grd = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
    grd.addColorStop(0, 'rgba(60,45,30,1)');
    grd.addColorStop(1, 'rgba(60,45,30,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 64, 64);
    blobTex = new THREE.CanvasTexture(c);
    blobTex.userData.shared = true;
  }
  const m = new THREE.Mesh(
    geo.circle(),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity, depthWrite: false }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.002;
  m.scale.setScalar(size / 2);
  m.renderOrder = -1;
  return m;
}

/** Dispose an object tree, skipping shared cached resources. */
export function disposeObject(root: THREE.Object3D) {
  root.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) o.dispose();
    const m = o as THREE.Mesh;
    if (m.geometry && !m.geometry.userData.shared) m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mat of mats) {
      if (mat.userData.shared) continue;
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture && !v.userData.shared) v.dispose();
      mat.dispose();
    }
  });
}
