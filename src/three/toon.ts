import * as THREE from 'three';
import { perf, quality } from '../quality';
import { COLOR_RANGE } from './petBake';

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
  sphere: (seg = 20) => cached(`sphere${seg}`, () => quadSphere(Math.max(2, Math.round(seg * (quality.tier === 'high' ? 0.6 : 0.4))))),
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

// ---- Pet surfaces. Pets are single baked meshes (see petSculpt.ts) with per-vertex colour,
// fur length, feather amount and skin weights. These materials read those attributes. ----

/** Shared clock for the fur sway; advanced by the pet animation. */
export const furTime = { value: 0 };

let softRamp: THREE.DataTexture | null = null;
/** Softer 5-step toon ramp so small surface detail shades gently instead of in hard bands. */
function softGradient() {
  if (!softRamp) {
    const v = [150, 185, 212, 236, 255];
    softRamp = new THREE.DataTexture(new Uint8Array(v.flatMap((x) => [x, x, x, 255])), v.length, 1, THREE.RGBAFormat);
    softRamp.minFilter = softRamp.magFilter = THREE.NearestFilter;
    softRamp.needsUpdate = true;
  }
  return softRamp;
}

const NOISE_GLSL = /* glsl */ `
  float fHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float fNoise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(fHash(i), fHash(i + vec3(1, 0, 0)), f.x), mix(fHash(i + vec3(0, 1, 0)), fHash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(fHash(i + vec3(0, 0, 1)), fHash(i + vec3(1, 0, 1)), f.x), mix(fHash(i + vec3(0, 1, 1)), fHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
`;

/** Soft colour patches for foods. (Pets have theirs baked into the vertex colours, see petBake.ts.) */
const VARIATION_GLSL = /* glsl */ `
  vec3 softVariation(vec3 p, vec3 col) {
    float big = fNoise(p * 4.5), mid = fNoise(p * 14.0 + 3.1);
    col *= (0.88 + 0.22 * big) * (0.95 + 0.1 * mid);
    col.b *= 0.98 + 0.04 * (1.0 - big);
    return col;
  }
`;

/** Undoes the scaling of the packed coat colours (see packMesh). */
const petTint = new THREE.Color(COLOR_RANGE, COLOR_RANGE, COLOR_RANGE);

let skinMat: THREE.Material | null = null;
/** Base surface of a baked pet: everything is in the vertex colours. */
export function petSkinMaterial() {
  if (!skinMat) {
    skinMat = new THREE.MeshToonMaterial({ color: petTint, vertexColors: true, gradientMap: softGradient() });
    skinMat.userData.shared = true;
  }
  return skinMat;
}

const shellGeometries = new Map<string, { g: THREE.InstancedBufferGeometry; full: number }>();
/** Outermost layer first, so the depth test skips the layers hidden underneath it. */
function setLayers(g: THREE.InstancedBufferGeometry, full: number) {
  const n = Math.max(2, Math.round(full * perf.fur));
  const layers = g.getAttribute('aLayer') as THREE.InstancedBufferAttribute;
  for (let i = 0; i < n; i++) layers.setX(i, (n - i) / n);
  layers.needsUpdate = true;
  g.instanceCount = n;
}

/** Same mesh drawn `count` times in one instanced draw call, each copy pushed a bit further out. */
export function shellGeometry(g: THREE.BufferGeometry, count: number) {
  const key = `${g.uuid}|${count}`;
  let s = shellGeometries.get(key);
  if (!s) {
    const inst = new THREE.InstancedBufferGeometry();
    inst.index = g.index;
    // Only what the fur shader reads: fewer attributes to fetch for every layer.
    for (const name of ['position', 'normal', 'color', 'aFurLen', 'skinIndex', 'skinWeight']) inst.setAttribute(name, g.attributes[name]);
    inst.setAttribute('aLayer', new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
    inst.boundingSphere = g.boundingSphere;
    inst.boundingBox = g.boundingBox;
    inst.userData.shared = true;
    s = { g: inst, full: count };
    setLayers(inst, count);
    shellGeometries.set(key, s);
  }
  return s.g;
}

/** Applies perf.fur to every fur coat (called by the governor). */
export function applyFurDetail() {
  for (const { g, full } of shellGeometries.values()) setLayers(g, full);
}
const furMats = new Map<number, THREE.Material>();
/**
 * Fur shells for a baked pet. Length and coverage come from the mesh's aFurLen attribute.
 * `density` = strands per unit; small pictures need fewer, thicker strands or they turn to grain.
 */
export function furShellMaterial(density = 115, length = 0.07) {
  const hit = furMats.get(density);
  if (hit) return hit;
  const mat = new THREE.MeshToonMaterial({ color: petTint, vertexColors: true, gradientMap: softGradient() });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = furTime;
    sh.uniforms.uLen = { value: length };
    sh.uniforms.uDensity = { value: density };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aLayer;\nattribute float aFurLen;\nvarying vec3 vFurPos;\nvarying float vLayer;\nvarying float vFurLen;\nuniform float uTime;\nuniform float uLen;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vFurPos = position;
        vLayer = aLayer;
        vFurLen = aFurLen;
        float furL = uLen * aFurLen;
        vec3 sway = vec3(sin(uTime * 2.0 + position.y * 30.0), -0.35, cos(uTime * 1.7 + position.x * 30.0)) * 0.18;
        transformed += normalize(normal + sway * aLayer) * furL * aLayer;
        transformed.y -= 0.5 * furL * aLayer * aLayer; // strands droop under their own weight`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vFurPos;\nvarying float vLayer;\nvarying float vFurLen;\nuniform float uDensity;\n  float fHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }`)
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        if (vFurLen < 0.06) discard;
        vec3 fq = vFurPos * uDensity;
        float fh = fHash(floor(fq));
        // Clumps: neighbouring strands share a length and a tone, like real fur.
        float ch = fHash(floor(vFurPos * 22.0) + 7.0);
        if (vLayer > 0.7 + 0.3 * ch) discard;
        // Round strands that thin out towards the tip.
        if (fh < 0.02 || length(fract(fq) - 0.5) > 0.85 * (1.0 - pow(vLayer, 1.9)) * (0.6 + 0.4 * fh)) discard;`,
      )
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.rgb *= mix(0.88, 1.1, vLayer) * (0.9 + 0.2 * fh) * (0.94 + 0.12 * ch);');
  };
  mat.customProgramCacheKey = () => 'fur-shell-v6';
  mat.userData.shared = true;
  furMats.set(density, mat);
  return mat;
}

// ---- Feathers (chick): feather shapes laid in overlapping rows like roof shingles. ----
// Each vertex knows which body part it belongs to (aFC centre, aFR radii), so the rows wrap
// around the body, head and wings separately and every feather points down that part.
const FEATHER_GLSL = /* glsl */ `
  varying vec3 vFeatherDir;
  varying vec3 vFScl;
  varying float vFeather;

  // Returns (height, shade, shadowFromRowAbove, unused).
  vec4 featherAt(float theta, float phi) {
    const float F_TAU = 6.28318530718;
    float rowH = 0.055 / vFScl.y;
    float len = rowH * 1.9;
    float rxz = 0.5 * (vFScl.x + vFScl.z);
    float r0 = floor(theta / rowH);
    vec4 res = vec4(0.0, 0.8, 0.8, 0.0);
    float best = -1.0;
    for (int k = 0; k < 2; k++) {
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
          float shade = mix(0.9, 1.08, tl) * (0.92 + 0.16 * id) * (0.94 + 0.08 * barb) * mix(1.0, 0.88, xn * xn) + shaft * 0.05;
          float ao = k == 0 ? mix(0.84, 1.0, smoothstep(0.42, 0.62, t)) : 1.0;
          res = vec4(h, shade, ao, 0.0);
        }
      }
    }
    return res;
  }

  vec3 featherPerturb(vec3 surfPos, vec3 surfNorm, vec2 dHdxy, float faceDir) {
    vec3 sx = normalize(dFdx(surfPos) + 1e-7), sy = normalize(dFdy(surfPos) + 1e-7);
    vec3 r1 = cross(sy, surfNorm), r2 = cross(surfNorm, sx);
    float det = dot(sx, r1) * faceDir;
    vec3 grad = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2);
    return normalize(abs(det) * surfNorm - grad);
  }
`;

let featherMat: THREE.Material | null = null;
/** Feathered surface for a baked pet (the chick). */
export function featherSkinMaterial() {
  if (featherMat) return featherMat;
  const mat = new THREE.MeshToonMaterial({ color: petTint, vertexColors: true, gradientMap: softGradient() });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aFC;\nattribute vec3 aFR;\nattribute float aFeather;\nvarying vec3 vPetPos;\nvarying vec3 vFeatherDir;\nvarying vec3 vFScl;\nvarying float vFeather;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPetPos = position;\n  vFeatherDir = (position - aFC) / aFR;\n  vFScl = aFR;\n  vFeather = aFeather;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vPetPos;\n${NOISE_GLSL}\n${FEATHER_GLSL}`)
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        float featherPx = length(fwidth(vPetPos));
        vec4 f = vec4(0.0, 1.0, 1.0, 0.0);
        float amt = 0.0;
        if (vFeather > 0.5 && featherPx < 0.014) {
          vec3 d = normalize(vFeatherDir);
          float wob = fNoise(vPetPos * 45.0) - 0.5; // soft, fluffy feather outlines
          f = featherAt(acos(clamp(d.y, -1.0, 1.0)) + wob * 0.025, atan(d.z, d.x) + wob * 0.04);
          amt = smoothstep(0.55, 0.9, vFeather) * smoothstep(0.1, 0.35, sqrt(max(0.0, 1.0 - d.y * d.y)));
          // Fade out feathers that would be smaller than a pixel (small cards, far away).
          amt *= 1.0 - smoothstep(0.005, 0.014, featherPx);
        }
        // Derivatives compare neighbouring pixels, so they must be taken outside the branch above.
        float fHeight = f.x * amt;
        vec2 slope = clamp(vec2(dFdx(fHeight), dFdy(fHeight)) * 0.35, -0.6, 0.6);
        if (amt > 0.001) {
          normal = featherPerturb(-vViewPosition, normal, slope, faceDirection);
          diffuseColor.rgb *= mix(1.0, f.y * f.z, amt);
          float rim = pow(max(0.0, 1.0 - abs(dot(normal, normalize(vViewPosition)))), 2.4);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.12 + 0.05, rim * 0.5 * amt);
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'feather-skin-v4';
  mat.userData.shared = true;
  featherMat = mat;
  return mat;
}
// ---- Polished food surfaces: same noise variation as the pets, plus a soft rim light. ----
const polished = new Map<string, THREE.Material>();
function polishMaterial(src: THREE.Material, noiseScale: number) {
  const key = `${src.uuid}|${noiseScale.toFixed(2)}`;
  let m = polished.get(key);
  if (m) return m;
  const plain = quality.tier === 'low'; // no per-pixel noise or rim light on the weakest phones
  const s = src as THREE.MeshStandardMaterial;
  if (s.map) s.map.userData.shared = true; // the texture belongs to the cached GLB
  const mat = new THREE.MeshToonMaterial({
    color: s.color ? s.color.clone() : new THREE.Color('#ffffff'),
    map: s.map ?? null,
    vertexColors: s.vertexColors,
    transparent: s.transparent,
    opacity: s.opacity,
    gradientMap: softGradient(),
  });
  if (!plain) mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNS = { value: noiseScale };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;\nuniform float uNS;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vec3 np = position;\n#ifdef USE_INSTANCING\n  np = (instanceMatrix * vec4(position, 1.0)).xyz;\n#endif\n  vObjPos = np * uNS;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObjPos;\n${NOISE_GLSL}\n${VARIATION_GLSL}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = softVariation(vObjPos, diffuseColor.rgb);')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n  gl_FragColor.rgb += pow(max(0.0, 1.0 - abs(dot(normal, normalize(vViewPosition)))), 3.0) * 0.14;');
  };
  if (!plain) mat.customProgramCacheKey = () => 'polished-v2';
  mat.userData.shared = true;
  polished.set(key, mat);
  return mat;
}

/** Gives every mesh in a model the polished look. Noise is sized so ~3 colour patches span the model. */
export function polishObject(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const rootScale = root.getWorldScale(new THREE.Vector3()).x || 1;
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3()).length() / rootScale || 0.3;
  const ws = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.material) return;
    const meshScale = m.getWorldScale(ws).x / rootScale;
    // Noise coordinates are in the mesh's own units, so convert to "model sizes".
    const ns = Math.round((meshScale / size) * 4.5 * 100) / 100;
    m.material = Array.isArray(m.material) ? m.material.map((x) => polishMaterial(x, ns)) : polishMaterial(m.material, ns);
  });
  return root;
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

let mergedMat: THREE.Material | null = null;
type ToonMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshToonMaterial>;

/** Bakes meshes (instanced ones too) into a single mesh with vertex colours, in `root`'s space. */
function mergeMeshes(root: THREE.Object3D, list: ToonMesh[]) {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const copies = (o: ToonMesh) => ((o as unknown as THREE.InstancedMesh).isInstancedMesh ? (o as unknown as THREE.InstancedMesh).count : 1);
  let verts = 0, corners = 0;
  for (const o of list) {
    const g = o.geometry, n = copies(o);
    verts += g.attributes.position.count * n;
    corners += (g.index?.count ?? g.attributes.position.count) * n;
  }
  // Everything goes straight into one set of arrays: no temporary geometry per plank or grass blade.
  const position = new Float32Array(verts * 3), normal = new Float32Array(verts * 3), color = new Float32Array(verts * 3);
  const index = verts > 65535 ? new Uint32Array(corners) : new Uint16Array(corners);
  const m = new THREE.Matrix4(), one = new THREE.Matrix4(), nm = new THREE.Matrix3(), base = new THREE.Color(), col = new THREE.Color();
  let v = 0, c = 0;
  for (const o of list) {
    const inst = (o as unknown as THREE.InstancedMesh).isInstancedMesh ? (o as unknown as THREE.InstancedMesh) : null;
    const { position: P, normal: N, color: own } = o.geometry.attributes as Record<string, THREE.BufferAttribute | undefined>;
    const p = P!.array, nr = N!.array, ownC = own?.array, idx = o.geometry.index?.array, count = P!.count;
    for (let k = 0; k < copies(o); k++) {
      m.multiplyMatrices(toRoot, o.matrixWorld);
      if (inst) {
        inst.getMatrixAt(k, one);
        m.multiply(one);
      }
      const e = m.elements, f = nm.getNormalMatrix(m).elements;
      base.copy(o.material.color);
      if (inst?.instanceColor) base.multiply(col.fromBufferAttribute(inst.instanceColor, k));
      for (let i = 0, a = 0, b = v * 3; i < count; i++, a += 3, b += 3) {
        const x = p[a], y = p[a + 1], z = p[a + 2], nx = nr[a], ny = nr[a + 1], nz = nr[a + 2];
        position[b] = e[0] * x + e[4] * y + e[8] * z + e[12];
        position[b + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
        position[b + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        const tx = f[0] * nx + f[3] * ny + f[6] * nz, ty = f[1] * nx + f[4] * ny + f[7] * nz, tz = f[2] * nx + f[5] * ny + f[8] * nz;
        const l = 1 / (Math.hypot(tx, ty, tz) || 1);
        normal[b] = tx * l;
        normal[b + 1] = ty * l;
        normal[b + 2] = tz * l;
        color[b] = base.r * (ownC ? ownC[a] : 1);
        color[b + 1] = base.g * (ownC ? ownC[a + 1] : 1);
        color[b + 2] = base.b * (ownC ? ownC[a + 2] : 1);
      }
      const n = idx?.length ?? count;
      for (let i = 0; i < n; i++) index[c++] = v + (idx ? idx[i] : i);
      v += count;
    }
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(position, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(color, 3));
  merged.setIndex(new THREE.BufferAttribute(index, 1));
  if (!mergedMat) {
    mergedMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
    mergedMat.userData.shared = true;
  }
  for (const o of list) {
    o.removeFromParent();
    disposeObject(o);
  }
  root.add(new THREE.Mesh(merged, mergedMat));
}

const canMerge = (o: THREE.Object3D) => (o as THREE.Mesh).isMesh && o.visible && !(o as ToonMesh).material.transparent;

/** Merges a whole group whose parts never move on their own: a fence of 40 planks becomes one draw call. */
export function mergeStatic<T extends THREE.Object3D>(root: T): T {
  const list: ToonMesh[] = [];
  root.traverse((o) => void (canMerge(o) && list.push(o as ToonMesh)));
  if (list.length) mergeMeshes(root, list);
  return root;
}

/** For moving things: merges the plain parts within each group, keeping groups that move separately. */
export function mergeParts<T extends THREE.Object3D>(root: T): T {
  for (const c of [...root.children]) if (c.children.length) mergeParts(c);
  const list = root.children.filter((c) => canMerge(c) && !c.children.length && !(c as THREE.InstancedMesh).isInstancedMesh) as ToonMesh[];
  if (list.length > 1) mergeMeshes(root, list);
  return root;
}
/** Dispose an object tree, skipping shared cached resources. */
export function disposeObject(root: THREE.Object3D) {
  root.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) o.dispose();
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) (o as THREE.SkinnedMesh).skeleton?.dispose();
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
