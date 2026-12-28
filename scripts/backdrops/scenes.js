import * as THREE from 'three';
import { ball, blade, box, bush, clouds, cottage, cyl, fence, flowers, foliage, group, hills, lawn, many, mat, pebbles, pick, planks, put, rand, rnd, setSeed, sky, softMat, trail, tree, V } from './kit.js';

/**
 * One set per pet. `at(u, d)` places things by where they appear in the picture (u = -1 left … 1 right),
 * so the same set works for tall and wide screens. The middle stays free for the pet.
 */
const { sin, cos, PI } = Math;
const LEAVES = ['#559f4a', '#a2d565', '#d9ec8c'];

function meadow(ctx) {
  const { scene, at, wide } = ctx;
  setSeed(11);
  sky(scene, '#4aa3ea', '#d8f0fb', '#cfe8ee');
  clouds(scene, wide ? [[-62, 24, 15], [20, 34, 12], [70, 18, 17]] : [[-19, 20, 9], [22, 31, 9], [12, 11, 6]]);
  hills(scene, [[-30, -70, 40, 15, '#7dbb72'], [34, -78, 46, 19, '#8cc67c'], [2, -52, 34, 7.5, '#93cc72'], [wide ? 60 : 24, -50, 26, 8, '#83c069']]);
  for (let i = 0; i < 9; i++) tree(scene, at(rand(-1, 1), rand(38, 48)).setY(0.6), rand(1, 1.6), LEAVES);
  const path = trail(0.2, 0.95);
  lawn(ctx, ['#4f9a3f', '#86c552', '#b5dc6a'], { soil: '#c9a878', path });
  pebbles(ctx, path, ['#e9dcc4', '#cdb898', '#f4ecdc']);
  cottage(scene, at(wide ? -0.6 : -0.74, 12.5), 0.5, wide ? 1.35 : 1.15, { wall: ['#eccb9c', '#e2bd8a', '#f2d5aa'], roof: ['#e9806c', '#df7060', '#f0917c'], trim: '#fff3df', legs: 0.3 });
  fence(scene, at(-1.3, 16), at(1.3, 17));
  tree(scene, at(wide ? 0.78 : 0.98, 13), 1.2, LEAVES);

  const bed = group(scene, at(wide ? 0.42 : 0.72, 10.2), -0.25);
  put(bed, box(1.9, 0.26, 1, 0.06), '#b98357', [0, 0.1, 0]);
  put(bed, box(1.72, 0.1, 0.82, 0.05), '#6b4630', [0, 0.22, 0]);
  for (let i = 0; i < 8; i++) {
    const x = -0.64 + (i % 4) * 0.43, z = i < 4 ? -0.18 : 0.2;
    put(bed, new THREE.ConeGeometry(0.085, 0.3, 16), '#f5923e', [x, 0.26, z], [PI, 0, 0]);
    many(bed, blade(0.3, 0.6), softMat(), 16, (k, o, c) => {
      o.position.set(x, 0.38, z);
      o.rotation.set(rand(0, 0.5), rand(0, 6), 0, 'YXZ');
      o.scale.setScalar(rand(0.25, 0.42));
      c.set(pick(LEAVES));
    });
  }
  bush(scene, at(-1.02, 9), 0.95, LEAVES, ['#ffffff', '#ffd1dc']);
  bush(scene, at(1.05, 8.2), 0.8, LEAVES);
  flowers(ctx, wide ? 260 : 130, ['#ffffff', '#ff9d8a', '#ffd75e', '#c9a4f0'], () => {
    const p = at(rand(-1.1, 1.1), rand(2.6, 14));
    return path(p.x, p.z) < 0.05 && Math.abs(p.x) > 0.8 ? p : null;
  });
  return { sky: '#cfe6ff', bounce: '#8fae62', sunColor: '#ffe9c2', sun: 2.7, dome: 1.35, sunFrom: [-0.35, 0.75, 0.75], exposure: 1.32 };
}

function backyard(ctx) {
  const { scene, at, wide } = ctx;
  setSeed(23);
  sky(scene, '#56aef0', '#e2f4fb', '#d6ecf2');
  clouds(scene, wide ? [[-50, 32, 14], [48, 26, 17]] : [[-16, 29, 9], [18, 19, 8]]);
  for (let i = 0; i < 8; i++) tree(scene, at(-1.1 + i * 0.32, rand(22, 28)), rand(1.3, 1.9), ['#5fa757', '#a6d873', '#dcec98']);
  lawn(ctx, ['#57a548', '#8fce5c', '#bfe374'], { soil: '#8e6b45', height: 0.13 });

  const w = at(1.35, 16).x * 2, n = Math.round(w / 0.42);
  planks(scene, n, w / n, 1.75, 0.06, ['#d8a878', '#cf9c6b', '#e0b487', '#c99263'], 0.03).position.set(0, 0.92, -16);
  put(scene, box(w, 0.12, 0.2), '#b98458', [0, 1.84, -16]);
  cottage(scene, at(wide ? -0.58 : -0.72, 11.8), 0.48, wide ? 1.3 : 1.1, { wall: ['#ffd36b', '#f9c757', '#ffdc83'], roof: ['#5fa9d8', '#4f9acb', '#74b8e2'], trim: '#ffffff', name: true });
  tree(scene, at(wide ? 0.74 : 0.95, 12.6), 1.3, LEAVES);

  const swing = at(wide ? 0.6 : 0.6, 12);
  put(scene, cyl(0.018, 0.018, 2.4, 8), '#e8d5ae', [swing.x, 2.3, swing.z]);
  put(scene, cyl(0.07, 0.12, 3, 12), '#8a6146', [swing.x + 1.2, 3.62, swing.z - 0.1], [0, 0, 1.45]);
  put(scene, new THREE.TorusGeometry(0.4, 0.15, 18, 40), mat('#3f4654', { roughness: 0.7 }), [swing.x, 0.95, swing.z], [0, 0.5, 0]);

  const beach = group(scene, at(wide ? 0.36 : 0.74, 8), 0.4);
  ['#ff7a66', '#ffffff', '#ffd257', '#ffffff', '#58b2e8', '#ffffff'].forEach((c, i) => put(beach, new THREE.SphereGeometry(0.36, 16, 24, (i / 6) * PI * 2, PI / 3), mat(c, { roughness: 0.4 }), [0, 0.36, 0], [0.5, 0, 0.3]));

  const bone = group(scene, at(wide ? -0.3 : -0.62, 6.6), 0.5);
  put(bone, cyl(0.06, 0.06, 0.5, 14), '#fff4e2', [0, 0.1, 0], [0, 0, PI / 2]);
  for (const x of [-0.26, 0.26]) for (const z of [-0.065, 0.065]) put(bone, ball(0.09), '#fff4e2', [x, 0.1, z]);

  for (const u of wide ? [-0.95, -0.2, 0.08, 0.32] : [-0.1, 0.28]) {
    const g = group(scene, at(u, 15));
    put(g, cyl(0.3, 0.22, 0.42), '#d9785a', [0, 0.21, 0]);
    put(g, cyl(0.33, 0.33, 0.1), '#e38668', [0, 0.42, 0]);
    foliage(g, [[0, 0.68, 0, 0.36], [0.2, 0.6, 0.05, 0.24], [-0.2, 0.6, 0.05, 0.24]], ['#3f8f46', '#7fc256', '#b8dc70'], { size: 0.13, flowers: ['#ff8fa3', '#ffd75e', '#ffffff'] });
  }
  bush(scene, at(-1.08, 8.6), 0.9, LEAVES, ['#ff9db0', '#ffffff']);
  bush(scene, at(1.08, 7.6), 0.75, LEAVES);
  flowers(ctx, wide ? 150 : 70, ['#ffffff', '#ffe27a'], () => {
    const p = at(rand(-1.1, 1.1), rand(2.6, 14));
    return Math.abs(p.x) > 0.7 ? p : null;
  }, 0.75);
  return { sky: '#d3e9ff', bounce: '#8fae62', sunColor: '#ffecc9', sun: 2.7, dome: 1.35, sunFrom: [0.4, 0.8, 0.75], exposure: 1.3 };
}

function barn(scene, pos, turn, s) {
  const g = group(scene, pos, turn);
  g.scale.setScalar(s);
  const red = ['#d9574a', '#cf4d42', '#e06355'], white = '#fff7ea', W = 4.4, H = 2.5, D = 4.6, z = D / 2 + 0.07;
  planks(g, 14, W / 14, H, 0.08, red).position.set(0, H / 2, D / 2);
  const side = planks(g, 14, D / 14, H, 0.08, red);
  side.position.set(-W / 2, H / 2, 0);
  side.rotation.y = PI / 2;
  const P = [[-W / 2, 0], [W / 2, 0], [W / 2 - 0.75, 1.25], [0, 1.95], [-W / 2 + 0.75, 1.25]].map((p) => new THREE.Vector2(...p));
  put(g, new THREE.ExtrudeGeometry(new THREE.Shape(P), { depth: D, bevelEnabled: false }), red[1], [0, H, -D / 2 + 0.03]);
  for (const x of [-1, 1])
    for (const [a, b] of [[P[1], P[2]], [P[2], P[3]]])
      put(g, box(a.distanceTo(b) + 0.16, 0.12, D + 0.5, 0.04), '#8f8a9a', [(x * (a.x + b.x)) / 2, H + (a.y + b.y) / 2 + 0.07, 0], [0, 0, x * Math.atan((b.y - a.y) / (b.x - a.x))]);
  put(g, box(1.9, 1.9, 0.06), red[0], [0, 0.95, z]);
  const boards = [[0, 1.92, 2.1, 0.13, 0], [-1, 0.95, 0.13, 1.95, 0], [1, 0.95, 0.13, 1.95, 0], [0, 0.95, 0.1, 1.9, 0], [-0.5, 0.95, 0.1, 2.05, 0.46], [0.5, 0.95, 0.1, 2.05, -0.46]];
  for (const [x, y, w, h, r] of boards) put(g, box(w, h, 0.05, 0.02), white, [x, y, z + 0.05], [0, 0, r]);
  put(g, box(0.95, 0.85, 0.06), white, [0, 3.2, z - 0.02]);
  put(g, box(0.75, 0.65, 0.06), '#5b3a2a', [0, 3.2, z + 0.02]);
}

function hayBale(scene, pos, turn) {
  const g = group(scene, pos, turn);
  put(g, box(1.1, 0.62, 0.66, 0.08), '#dbb04c', [0, 0.32, 0]);
  many(g, blade(0.12, 0.2), softMat(), 2600, (i, o, c) => {
    const top = rnd() < 0.4;
    o.position.set(rand(-0.54, 0.54), top ? 0.62 : rand(0.02, 0.6), top ? rand(-0.32, 0.32) : 0.32);
    o.rotation.set(top ? rand(0.9, 1.6) : rand(0, 3), rand(0, 6), rand(-1.5, 1.5));
    o.scale.set(0.25, rand(0.08, 0.2), 0.2);
    c.set(pick(['#f3d27a', '#e6bd58', '#fbe3a0', '#d3a645']));
  });
  for (const x of [-0.28, 0.28]) put(g, box(0.035, 0.66, 0.7, 0.01), '#a8693f', [x, 0.32, 0]);
}

function sunflower(scene, pos, turn, h) {
  const g = group(scene, pos, turn);
  put(g, cyl(0.03, 0.045, h, 10), '#6aa24a', [0, h / 2, 0]);
  many(g, blade(0.75, 0.5), softMat(), 5, (i, o, c) => {
    o.position.y = h * (0.2 + i * 0.14);
    o.rotation.set(1, i * 2.4, 0, 'YXZ');
    o.scale.setScalar(0.42);
    c.set('#6fae4d');
  });
  const head = group(g, V(0, h, 0.06));
  head.rotation.x = 0.15;
  many(head, blade(0.42, 0.25), softMat(), 36, (i, o, c) => {
    const back = i >= 18, a = (i / 18) * PI * 2 + (back ? 0.17 : 0);
    o.rotation.z = a;
    o.position.set(-sin(a) * 0.13, cos(a) * 0.13, back ? -0.02 : 0);
    o.scale.setScalar(0.27);
    c.set(back ? '#f3a62a' : '#ffc93c');
  });
  put(head, ball(0.17), '#6b4229', [0, 0, 0.01], [0, 0, 0], [1, 1, 0.45]);
}

function farmyard(ctx) {
  const { scene, at, wide } = ctx;
  setSeed(37);
  sky(scene, '#6ab4ea', '#ffeccb', '#fbe6c4');
  clouds(scene, wide ? [[-55, 22, 14], [10, 35, 11], [66, 28, 13]] : [[-15, 31, 8], [19, 24, 8]]);
  hills(scene, [[-36, -72, 44, 13, '#a9c46c'], [30, -76, 46, 16, '#b8cc78'], [0, -50, 36, 6, '#d9c86a']]);
  const path = trail(0.1, 1.25);
  lawn(ctx, ['#8fae45', '#c5cc5c', '#e9dc84'], { soil: '#dcb980', path, height: 0.15, far: 26 });
  pebbles(ctx, path, ['#f1e2c2', '#cfae7c', '#fff6e0']);
  many(scene, blade(0.16, 0.25), softMat(), wide ? 60000 : 30000, (i, o, c) => {
    o.position.copy(at(rand(-1.3, 1.3), rand(21, 34)));
    o.scale.set(0.5, rand(1, 1.5), 0.6);
    o.rotation.y = rand(0, 6);
    c.set(pick(['#e8b84a', '#f3cc66', '#d9a43c', '#f8dc8a']));
  });
  barn(scene, at(wide ? 0.6 : 0.8, 18), -0.45, wide ? 1.15 : 1);
  cottage(scene, at(wide ? -0.6 : -0.76, 11.6), 0.5, wide ? 1.2 : 1, { wall: ['#8fcbe6', '#7fbfdd', '#a2d6ee'], roof: ['#f4c95d', '#ecbd4b', '#fad678'], trim: '#ffffff', legs: 0.4 });
  const h = at(wide ? 0.3 : 0.66, 10.2);
  hayBale(scene, h, -0.25);
  hayBale(scene, h.clone().add(V(1.15, 0, -0.35)), 0.1);
  hayBale(scene, h.clone().add(V(0.5, 0.62, -0.15)), -0.1);
  fence(scene, at(-1.3, 19), at(0.3, 20.4), { pointed: false, h: 1.05, step: 0.5, colors: ['#c99a6b', '#bd8c5c', '#d6aa7c'] });
  const suns = wide
    ? [[-0.95, 11, 2.3], [-0.88, 12, 1.9], [-0.28, 14, 1.8], [-0.2, 14.6, 2.1], [0.93, 10, 2.1], [0.86, 11, 1.7]]
    : [[-1, 8.6, 1.75], [-0.84, 9.4, 1.4], [0.98, 8.4, 1.7], [-0.12, 14.5, 1.9], [0.06, 15, 1.7]];
  for (const [u, d, k] of suns) sunflower(scene, at(u, d), -u * 0.5, k);
  bush(scene, at(1.06, 7.2), 0.6, ['#7f9f3f', '#b7c85a', '#e3dd86']);
  flowers(ctx, wide ? 140 : 70, ['#ffffff', '#ff9a4d', '#ffd75e'], () => {
    const p = at(rand(-1.1, 1.1), rand(2.6, 13));
    return path(p.x, p.z) < 0.05 && Math.abs(p.x) > 0.9 ? p : null;
  }, 0.85);
  return { sky: '#d6e4f7', bounce: '#c9a860', sunColor: '#ffdda6', sun: 3, dome: 1.2, sunFrom: [-0.4, 0.65, 0.75], exposure: 1.25 };
}

function sofa(scene, pos, turn) {
  const g = group(scene, pos, turn), blue = '#5f93c4', pale = '#76a7d4';
  put(g, box(3.1, 0.5, 1.2, 0.14), blue, [0, 0.42, 0]);
  put(g, box(3.1, 1.15, 0.4, 0.18), blue, [0, 0.95, -0.5]);
  for (const x of [-1.5, 1.5]) put(g, box(0.42, 0.9, 1.25, 0.18), blue, [x, 0.62, 0]);
  for (const x of [-0.65, 0.65]) put(g, box(1.26, 0.3, 1, 0.12), pale, [x, 0.78, 0.1]);
  put(g, box(0.62, 0.62, 0.22, 0.11), '#ffcf5e', [0.95, 1.18, 0.02], [-0.25, -0.2, 0.15]);
  put(g, box(0.56, 0.56, 0.2, 0.1), '#fff3e0', [0.45, 1.14, 0.12], [-0.25, 0.1, -0.12]);
  for (const x of [-1.35, 1.35]) for (const z of [-0.45, 0.45]) put(g, cyl(0.06, 0.04, 0.2, 10), '#a8693f', [x, 0.1, z]);
}

function catTree(scene, pos, turn) {
  const g = group(scene, pos, turn), felt = '#f3e3cd', rope = mat('#d6ab72');
  put(g, box(1.35, 0.14, 1.1, 0.06), felt, [0, 0.07, 0]);
  for (const [x, z, h] of [[-0.4, 0.15, 1.2], [0.4, -0.2, 2.3]]) {
    put(g, cyl(0.1, 0.1, h, 16), rope, [x, h / 2 + 0.1, z]);
    for (let y = 0.2; y < h; y += 0.055) put(g, new THREE.TorusGeometry(0.105, 0.026, 6, 20), rope, [x, y, z], [PI / 2 + 0.05, 0, 0]);
  }
  put(g, cyl(0.52, 0.52, 0.12, 36), felt, [-0.35, 1.35, 0.1]);
  put(g, cyl(0.5, 0.4, 0.3, 36), '#f29a86', [0.4, 2.45, -0.2]);
  put(g, cyl(0.42, 0.42, 0.06, 36), felt, [0.4, 2.6, -0.2]);
  put(g, cyl(0.008, 0.008, 0.5, 6), '#ffffff', [-0.72, 1.08, 0.25]);
  put(g, ball(0.1), '#ff7a66', [-0.72, 0.8, 0.25]);
}

function yarn(scene, pos, r, color) {
  const g = group(scene, pos.setY(r));
  put(g, ball(r * 0.95), color);
  for (let i = 0; i < 34; i++) put(g, new THREE.TorusGeometry(r * rand(0.9, 0.98), r * 0.07, 6, 40), mat(new THREE.Color(color).multiplyScalar(rand(0.85, 1.12))), [0, 0, 0], [rand(0, 3), rand(0, 3), rand(0, 3)]);
}

function livingRoom(ctx) {
  const { scene, at, wide } = ctx;
  setSeed(41);
  sky(scene, '#6db9f0', '#e4f4fb', '#d9edf2');
  clouds(scene, [[-14, 22, 9], [22, 30, 9]]);
  hills(scene, [[-26, -70, 40, 14, '#8cc67c'], [30, -74, 44, 17, '#7dbb72']]);
  for (let i = 0; i < 7; i++) tree(scene, V(-9 + i * 3.4, -1.2, -26 - rand(0, 4)), rand(0.9, 1.3), LEAVES);

  const Z = -13.5, edge = at(1.25, 13.5).x, wall = mat('#a5d3c3'), cream = '#fff6e6';
  const wx = wide ? 0.6 : 0.35, ww = wide ? 5.4 : 3.5, y0 = 1.75, y1 = 5.4, wy = (y0 + y1) / 2, wh = y1 - y0;
  const piece = (x0, x1, a, b) => put(scene, new THREE.BoxGeometry(x1 - x0, b - a, 0.3), wall, [(x0 + x1) / 2, (a + b) / 2, Z - 0.15]);
  piece(-edge, wx - ww / 2, 0, 9);
  piece(wx + ww / 2, edge, 0, 9);
  piece(wx - ww / 2, wx + ww / 2, 0, y0);
  piece(wx - ww / 2, wx + ww / 2, y1, 9);
  const bars = [[wx, y0, ww + 0.36, 0.2], [wx, y1, ww + 0.36, 0.2], [wx - ww / 2, wy, 0.2, wh], [wx + ww / 2, wy, 0.2, wh], [wx, wy, 0.1, wh], [wx, 3.9, ww, 0.1]];
  for (const [x, y, w, h] of bars) put(scene, box(w, h, 0.3, 0.04), cream, [x, y, Z + 0.06]);
  put(scene, box(ww + 0.7, 0.12, 0.6), cream, [wx, y0 - 0.02, Z + 0.3]);
  // Panelled lower wall
  put(scene, new THREE.BoxGeometry(edge * 2, 1.35, 0.08), cream, [0, 0.68, Z + 0.04]);
  put(scene, box(edge * 2, 0.12, 0.2, 0.04), cream, [0, 1.38, Z + 0.1]);
  put(scene, box(edge * 2, 0.22, 0.18, 0.04), cream, [0, 0.11, Z + 0.1]);
  for (let x = -edge + 0.6; x < edge; x += 1.25) put(scene, box(0.95, 0.75, 0.05, 0.03), '#f6ead6', [x, 0.74, Z + 0.09]);
  // Curtains
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) put(scene, cyl(0.1, 0.13, 4.6, 14), i % 2 ? '#f6b69c' : '#f2a88c', [wx + s * (ww / 2 + 0.05 + i * 0.14), 3.4, Z + 0.42 + (i % 2) * 0.07]);
  put(scene, cyl(0.05, 0.05, ww + 2.6, 14), '#c98f4e', [wx, 5.75, Z + 0.46], [0, 0, PI / 2]);
  // Floorboards (dark underneath, so the gaps look like gaps)
  put(scene, new THREE.PlaneGeometry(edge * 3, 40), '#7a4d2c', [0, -0.09, -10], [-PI / 2, 0, 0]);
  for (let x = -edge - 1; x < edge + 1; x += 0.46)
    for (let z = rand(-1, 0); z > Z; ) {
      const l = rand(2.2, 4.2);
      put(scene, box(0.45, 0.1, l - 0.012, 0.012), mat(pick(['#dba873', '#d49d66', '#e2b483', '#cf965e']), { roughness: 0.6 }), [x, -0.05, z - l / 2]);
      z -= l;
    }
  // Fluffy round rug
  const rugZ = -7.6, R = wide ? 2.9 : 2.3, rings = ['#fff3e0', '#f29a86', '#fff3e0', '#f5b7a5'];
  put(scene, cyl(R, R, 0.05, 72), '#f29a86', [0, 0.02, rugZ]);
  many(scene, blade(0.6, 0.6), softMat(), 80000, (i, o, c) => {
    const r = Math.sqrt(rnd()) * R, a = rand(0, PI * 2);
    o.position.set(cos(a) * r, 0.03, rugZ + sin(a) * r);
    o.rotation.set(rand(-0.4, 0.4), rand(0, 6), rand(-0.4, 0.4));
    o.scale.set(0.05, rand(0.07, 0.12), 0.08);
    c.set(rings[Math.min(3, Math.floor((r / R) * 4))]).multiplyScalar(rand(0.9, 1.06));
  });

  sofa(scene, at(wide ? -0.6 : -0.86, 11.8), 0.35);
  catTree(scene, at(wide ? 0.68 : 0.82, 11), -0.3);
  const plant = group(scene, at(wide ? 0.97 : 1.02, 9.2));
  put(plant, cyl(0.36, 0.27, 0.6, 28), cream, [0, 0.3, 0]);
  put(plant, cyl(0.33, 0.33, 0.04, 28), '#6b4630', [0, 0.6, 0]);
  many(plant, blade(0.5, 0.7), softMat(), 26, (i, o, c) => {
    o.position.y = 0.55;
    o.rotation.set(rand(0.02, 0.75), i * 2.4, 0, 'YXZ');
    o.scale.setScalar(rand(0.9, 1.6));
    c.set(pick(['#3f8a5a', '#5aa86a', '#83c47c']));
  });

  const shelf = group(scene, V(wide ? -5 : -2.35, 4.1, Z + 0.25));
  put(shelf, box(2.3, 0.1, 0.5, 0.03), '#c98f5a');
  for (let i = 0, x = -1; i < 8; i++) {
    const w = rand(0.09, 0.16), h = rand(0.42, 0.62);
    put(shelf, box(w, h, 0.34, 0.015), pick(['#e8756f', '#f0b54e', '#5f93c4', '#7fb38f', '#fff3e0', '#b48ad0']), [(x += w + 0.012), h / 2 + 0.05, 0]);
  }
  put(shelf, cyl(0.17, 0.13, 0.26, 20), '#e38668', [0.72, 0.18, 0]);
  foliage(shelf, [[0.72, 0.42, 0, 0.24], [0.88, 0.15, 0.15, 0.17], [0.92, -0.15, 0.2, 0.13], [0.95, -0.4, 0.2, 0.1]], ['#3f8a5a', '#6bb573', '#a5d58a'], { size: 0.12 });
  yarn(scene, at(wide ? 0.36 : 0.78, 7), 0.26, '#8d7ad6');
  yarn(scene, at(wide ? -0.42 : -0.84, 6.6), 0.2, '#ffb84d');
  return { sky: '#e8eefc', bounce: '#d9b48c', sunColor: '#ffe2b0', sun: 2.3, dome: 1.35, ambient: 0.7, sunFrom: [0.55, 0.75, 0.6], exposure: 1.32 };
}

export const SCENES = { meadow, livingRoom, backyard, farmyard };
