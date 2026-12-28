import * as THREE from 'three';

/** Building blocks of the sets: many small real things (blades, leaves, planks), like the pets' fur. */

let seed = 1;
export const setSeed = (s) => (seed = s);
export const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
export const rand = (a, b) => a + rnd() * (b - a);
export const pick = (list) => list[Math.floor(rnd() * list.length)];
export const V = (x, y, z) => new THREE.Vector3(x, y, z);
const { sin, cos, PI } = Math;

export const mat = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });

/** Thin things keep the light of the surface they grow on, whichever side is seen. */
export function softMat(extra) {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors: true, ...extra });
  m.onBeforeCompile = (s) => (s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;'));
  return m;
}

export function put(parent, geometry, material, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
  const m = new THREE.Mesh(geometry, typeof material === 'string' ? mat(material) : material);
  m.position.set(...pos);
  m.rotation.set(...rot);
  m.scale.set(...scale);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}

/** Box with rounded edges. */
export function box(w, h, d, r = 0.05) {
  r = Math.min(r, w / 2.01, h / 2.01, d / 2.01);
  const s = new THREE.Shape(), b = r * 0.7;
  const x = w / 2 - r, y = h / 2 - r;
  s.absarc(x, y, r - b, 0, PI / 2);
  s.absarc(-x, y, r - b, PI / 2, PI);
  s.absarc(-x, -y, r - b, PI, PI * 1.5);
  s.absarc(x, -y, r - b, PI * 1.5, PI * 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - 2 * b), bevelThickness: b, bevelSize: b, bevelSegments: 4, curveSegments: 5 });
  g.translate(0, 0, -(d - 2 * b) / 2);
  return g;
}
export const cyl = (a, b, h, n = 24) => new THREE.CylinderGeometry(a, b, h, n);
export const ball = (r, n = 24) => new THREE.SphereGeometry(r, n, Math.round(n * 0.7));

export function group(parent, pos, turn = 0) {
  const g = new THREE.Group();
  g.position.copy(pos);
  g.rotation.y = turn;
  parent.add(g);
  return g;
}

/** Many copies. `place(i, object, color)` sets each one; return false to skip it. */
export function many(parent, geometry, material, count, place) {
  const m = new THREE.InstancedMesh(geometry, material, Math.max(1, count));
  const o = new THREE.Object3D(), c = new THREE.Color();
  let n = 0;
  for (let i = 0; i < count; i++) {
    o.position.set(0, 0, 0);
    o.rotation.set(0, 0, 0);
    o.scale.set(1, 1, 1);
    if (place(i, o, c) === false) continue;
    o.updateMatrix();
    m.setMatrixAt(n, o.matrix);
    m.setColorAt(n++, c);
  }
  m.count = n;
  m.castShadow = m.receiveShadow = true;
  m.frustumCulled = false;
  parent.add(m);
  return m;
}

/** A blade or leaf that bends over, darker at the root. One unit long. */
export function blade(width = 0.5, bend = 0.45) {
  const p = [], n = [], c = [], ix = [], rows = 4;
  for (let r = 0; r <= rows; r++) {
    const t = r / rows, w = width * (1 - t ** 1.6) * 0.5;
    for (const s of [-1, 1]) {
      p.push(s * w, t, bend * t * t);
      n.push(s * 0.25, 1, 0.1);
      const v = 0.5 + 0.5 * t;
      c.push(v, v, v);
    }
    if (r) ix.push(r * 2 - 2, r * 2 - 1, r * 2, r * 2 - 1, r * 2 + 1, r * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.setIndex(ix);
  return g;
}

export const wave = (x, z) => sin(x * 0.7 + 1.3) * cos(z * 0.55) * 0.5 + sin(x * 0.23 - z * 0.31) * 0.5;

/** Soil with grass on top, thinner where `path(x, z)` is near 1. */
export function lawn({ scene, at, wide }, colors, { soil, height = 0.17, path = () => 0, far = 34, near = 1.8 }) {
  put(scene, new THREE.PlaneGeometry(160, 60), soil, [0, 0, -28], [-PI / 2, 0, 0]);
  const cs = colors.map((c) => new THREE.Color(c));
  many(scene, blade(0.34), softMat(), wide ? 260000 : 130000, (i, o, c) => {
    const d = near * (far / near) ** (rnd() ** 0.8);
    o.position.copy(at(rand(-1.25, 1.25), d));
    const { x, z } = o.position, k = path(x, z);
    if (rnd() < k * 1.15) return false;
    const h = height * rand(0.6, 1.25) * (1 + wave(x * 2, z * 2) * 0.25) * (1 - k * 0.6);
    o.scale.set(h * (1 + d * 0.04), h, h);
    o.rotation.set(rand(-0.2, 0.2), rand(0, PI * 2), 0);
    c.copy(cs[0]).lerp(cs[1], (wave(x, z) + 1) / 2).lerp(cs[2], rnd() * 0.55);
  });
}

/** A winding, trodden path. */
export const trail = (cx, w) => (x, z) => THREE.MathUtils.smoothstep(w - Math.abs(x - cx - sin(z * 0.35) * 0.9) + wave(x * 5, z * 5) * 0.12, 0, w * 0.5);

export const pebbles = ({ scene, at }, path, colors) =>
  many(scene, new THREE.IcosahedronGeometry(1, 1), mat('#ffffff'), 1500, (i, o, c) => {
    o.position.copy(at(rand(-1.1, 1.1), 1.9 * 14 ** rnd()));
    if (rnd() > path(o.position.x, o.position.z)) return false;
    const s = rand(0.015, 0.05);
    o.scale.set(s, s * 0.6, s * rand(0.7, 1.2));
    o.rotation.y = rand(0, 6);
    c.set(pick(colors));
  });

/** Leaves all over a bunch of balls [x, y, z, radius]. */
export function foliage(parent, blobs, colors, { size = 0.16, flowers } = {}) {
  const area = blobs.reduce((s, b) => s + b[3] * b[3], 0);
  const cs = colors.map((c) => new THREE.Color(c));
  for (const b of blobs) put(parent, ball(b[3] * 0.86), colors[0], b.slice(0, 3));
  many(parent, blade(0.85, 0.35), softMat(), Math.round((area / (size * size)) * 26), (i, o, c) => {
    let t = rnd() * area, b;
    for (b of blobs) if ((t -= b[3] * b[3]) <= 0) break;
    const dir = V(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize();
    o.position.set(b[0], b[1], b[2]).addScaledVector(dir, b[3] * rand(0.84, 1.06));
    o.quaternion.setFromUnitVectors(V(0, 1, 0), dir.clone().add(V(rand(-0.8, 0.8), rand(-1.1, 0.4), rand(-0.8, 0.8))).normalize());
    o.scale.setScalar(size * rand(0.7, 1.25));
    c.copy(cs[0]).lerp(cs[1], THREE.MathUtils.clamp(dir.y * 0.5 + 0.5 + rand(-0.2, 0.2), 0, 1)).lerp(cs[2], rnd() * 0.45);
    if (flowers && rnd() < 0.035 && dir.z > -0.2) c.set(pick(flowers));
  });
}

export function tree(scene, pos, s, colors) {
  const g = group(scene, pos, rand(0, 6)), bark = mat('#8a6146');
  g.scale.setScalar(s);
  put(g, cyl(0.17, 0.3, 2.4, 14), bark, [0, 1.2, 0], [0, 0, 0.03]);
  put(g, cyl(0.07, 0.13, 1.2, 10), bark, [0.4, 2.2, 0], [0, 0, -0.8]);
  put(g, cyl(0.07, 0.13, 1.2, 10), bark, [-0.4, 2.1, 0.1], [0, 0, 0.85]);
  foliage(g, [[0, 3.5, 0, 1.15], [0.95, 2.95, 0.2, 0.8], [-0.95, 2.9, 0.1, 0.85], [0.2, 2.75, 0.75, 0.75], [-0.35, 4.2, -0.1, 0.75], [0.6, 3.9, -0.2, 0.75]], colors, { size: 0.24 / Math.sqrt(s) });
}

export function bush(scene, pos, s, colors, flowers) {
  const g = group(scene, pos, rand(0, 6));
  g.scale.setScalar(s);
  foliage(g, [[0, 0.35, 0, 0.5], [0.45, 0.25, 0.05, 0.36], [-0.45, 0.27, 0.1, 0.38], [0.1, 0.3, 0.35, 0.35]], colors, { size: 0.13, flowers });
}

/** Flowers with stems and petals. `spot()` returns a place, or null to skip. */
export function flowers({ scene }, count, colors, spot, size = 1) {
  const spots = Array.from({ length: count }, spot).filter(Boolean).map((p) => ({ x: p.x, z: p.z, h: rand(0.14, 0.26) * size, c: pick(colors) }));
  const dot = ball(1, 10), plain = softMat({ vertexColors: false });
  many(scene, cyl(0.008, 0.01, 1, 5), mat('#5d9a4a'), spots.length, (i, o, c) => {
    const s = spots[i];
    o.position.set(s.x, s.h / 2, s.z);
    o.scale.y = s.h;
    c.set('#ffffff');
  });
  many(scene, dot, plain, spots.length * 6, (i, o, c) => {
    const s = spots[Math.floor(i / 6)], a = ((i % 6) / 6) * PI * 2;
    o.position.set(s.x + cos(a) * 0.045 * size, s.h, s.z + sin(a) * 0.045 * size);
    o.scale.set(0.036 * size, 0.014 * size, 0.036 * size);
    c.set(s.c);
  });
  many(scene, dot, plain, spots.length, (i, o, c) => {
    o.position.set(spots[i].x, spots[i].h + 0.012, spots[i].z);
    o.scale.set(0.028 * size, 0.02 * size, 0.028 * size);
    c.set('#f7b733');
  });
}

export function sky(scene, top, low, haze) {
  scene.fog = new THREE.Fog(haze, 26, 120);
  scene.add(new THREE.Mesh(ball(300, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { a: { value: new THREE.Color(top) }, b: { value: new THREE.Color(low) } },
    vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying float h; uniform vec3 a, b; void main(){ gl_FragColor = vec4(mix(b, a, smoothstep(-0.02, 0.42, h)), 1.0); }',
  })));
}

/** Puffy clouds: [x, y, size]. */
export function clouds(scene, list) {
  const m = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#c3d6ea', emissiveIntensity: 0.6, fog: false });
  for (const [x, y, s] of list)
    for (let i = 0; i < 16; i++) {
      // A flat bottom with a few big heaps on it.
      const t = rand(-1, 1), r = s * (0.24 + 0.3 * (1 - t * t)) * rand(0.7, 1.1);
      const p = put(scene, ball(r, 28), m, [x + t * s * 1.25, y + r * 0.5 + (i % 3 ? 0 : s * 0.22 * (1 - t * t)), -110 + rand(-3, 3)]);
      p.castShadow = p.receiveShadow = false;
    }
}

/** Rolling hills: [x, z, width, height, color]. */
export function hills(scene, list) {
  for (const [x, z, w, h, color] of list) put(scene, ball(1, 48), color, [x, -h * 0.25, z], [0, 0, 0], [w, h, w * 0.5]).castShadow = false;
}

/** A wall of hand-cut planks: every one a little different. */
export function planks(parent, n, w, h, d, colors, gap = 0.02) {
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) put(g, box(w - gap, h * rand(0.985, 1.01), d, 0.025), pick(colors), [(i - (n - 1) / 2) * w, 0, rand(-0.008, 0.008)], [0, 0, rand(-0.006, 0.006)]);
  parent.add(g);
  return g;
}

function arch(r, h) {
  const a = new THREE.Shape();
  a.moveTo(-r, 0);
  a.lineTo(-r, h);
  a.absarc(0, h, r, PI, 0, true);
  a.lineTo(r, 0);
  return a;
}

/** A little wooden pet house with plank walls and rows of shingles. */
export function cottage(scene, pos, turn, s, { wall, roof, trim, legs = 0, name }) {
  const g = group(scene, pos, turn);
  g.scale.setScalar(s);
  const w = 1.9, h = 1.2, d = 1.5, peak = 0.85;
  if (legs) for (const x of [-1, 1]) for (const z of [-1, 1]) put(g, cyl(0.07, 0.07, legs, 10), trim, [x * w * 0.42, legs / 2, z * d * 0.4]);
  put(g, box(w + 0.12, 0.1, d + 0.12), trim, [0, legs + 0.05, 0]);
  planks(g, 10, w / 10, h, 0.07, wall).position.set(0, legs + h / 2 + 0.08, d / 2);
  for (const x of [-1, 1]) {
    const side = planks(g, 8, d / 8, h, 0.07, wall);
    side.position.set((x * w) / 2, legs + h / 2 + 0.08, 0);
    side.rotation.y = PI / 2;
  }
  const gable = new THREE.Shape([[-w / 2, 0], [w / 2, 0], [0, peak]].map((p) => new THREE.Vector2(...p)));
  put(g, new THREE.ExtrudeGeometry(gable, { depth: d, bevelEnabled: false }), wall[0], [0, legs + h + 0.07, -d / 2]);

  const slope = Math.atan2(peak, w / 2), len = Math.hypot(peak, w / 2) + 0.32, rows = 7, cols = 9, cw = (d + 0.4) / cols;
  for (const x of [-1, 1]) {
    const side = group(g, V(0, legs + h + peak + 0.13, 0));
    side.rotation.z = -x * slope;
    put(side, box(len, 0.05, d + 0.36, 0.02), trim, [(x * len) / 2, 0, 0]);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) put(side, box(len / rows + 0.07, 0.045, cw - 0.012, 0.02), pick(roof), [x * (r + 0.55) * (len / rows), 0.055, (c - (cols - 1) / 2) * cw + (r % 2 ? 0.02 : -0.02)], [0, 0, x * 0.09]);
  }
  put(g, cyl(0.075, 0.075, d + 0.44, 12), trim, [0, legs + h + peak + 0.17, 0], [PI / 2, 0, 0]);
  put(g, new THREE.ExtrudeGeometry(arch(0.42, 0.5), { depth: 0.06, bevelSize: 0.02, bevelThickness: 0.02 }), trim, [0, legs + 0.1, d / 2 + 0.02]);
  put(g, new THREE.ExtrudeGeometry(arch(0.33, 0.5), { depth: 0.02, bevelEnabled: false }), mat('#5b3a2a', { roughness: 1 }), [0, legs + 0.1, d / 2 + 0.1]);
  if (name) put(g, box(0.7, 0.2, 0.06), trim, [0, legs + h + 0.22, d / 2 + 0.04]);
  else put(g, new THREE.TorusGeometry(0.16, 0.035, 10, 28), trim, [0, legs + h + 0.32, d / 2 + 0.02]);
}

export function fence(scene, a, b, { h = 0.95, colors = ['#fff6e6', '#f7ead3', '#fdf1de'], step = 0.34, pointed = true } = {}) {
  const len = a.distanceTo(b), n = Math.max(2, Math.round(len / step)), g = group(scene, a, -Math.atan2(b.z - a.z, b.x - a.x));
  const outline = [[-0.095, 0], [0.095, 0], [0.095, h - 0.12], [0, pointed ? h : h - 0.12], [-0.095, h - 0.12]];
  const picket = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map((p) => new THREE.Vector2(...p))), { depth: 0.04, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 });
  for (let i = 0; i <= n; i++) put(g, picket, pick(colors), [(i / n) * len, rand(-0.02, 0.02), 0], [0, 0, rand(-0.02, 0.02)]);
  for (const y of [0.28, 0.66]) put(g, box(len + 0.1, 0.09, 0.05), colors[1], [len / 2, h * y, -0.04]);
}
