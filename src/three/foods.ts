import * as THREE from 'three';
import { geo, mesh, pivot, toon } from './toon';

/**
 * Original low-poly food models. Every food is ~0.3 units across, centred on x/z and
 * sitting on y = 0. Small repeated parts (grains, seeds, peas) use InstancedMesh so a
 * pile of 40 seeds is a single draw call.
 */
const S = geo.sphere;

// Deterministic pseudo-random so models look the same every time.
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function pile(count: number, color: string, scale: [number, number, number], radius: number, height: number, seed: number, g = S(8)) {
  const inst = new THREE.InstancedMesh(g, toon(color), count);
  const r = rng(seed);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(...scale);
  for (let i = 0; i < count; i++) {
    const layer = i / count;
    const rad = radius * (1 - layer * 0.75) * Math.sqrt(r());
    const a = r() * Math.PI * 2;
    p.set(Math.cos(a) * rad, scale[1] + layer * height, Math.sin(a) * rad);
    q.setFromEuler(e.set(r() * 3, r() * 3, r() * 3));
    m.compose(p, q, sc);
    inst.setMatrixAt(i, m);
    inst.setColorAt(i, new THREE.Color().setScalar(0.78 + ((i * 7) % 10) * 0.035)); // no two grains are quite the same
  }
  return inst;
}

function leaf(color: string, pos: [number, number, number], rot: [number, number, number], s: [number, number, number]) {
  return mesh(S(10), color, pos, s, rot);
}

export const FOOD_BUILDERS: Record<string, () => THREE.Object3D> = {
  carrot: () => {
    const g = pivot([0, 0.06, 0]);
    g.add(
      mesh(geo.cone(12), '#F2994A', [0, 0, 0], [0.07, 0.32, 0.07], [Math.PI / 2 + 0.1, 0, 0]),
      leaf('#5DAE5B', [0, 0.04, -0.19], [0.6, 0, 0.3], [0.025, 0.1, 0.02]),
      leaf('#5DAE5B', [0.02, 0.05, -0.19], [0.4, 0, -0.4], [0.025, 0.11, 0.02]),
      leaf('#4E9A51', [-0.02, 0.04, -0.18], [0.8, 0, 0.1], [0.025, 0.09, 0.02]),
    );
    g.children[0].position.z = 0.02;
    return g;
  },
  broccoli: () => {
    const g = pivot();
    g.add(mesh(geo.cylinder(0.8), '#8BC34A', [0, 0.08, 0], [0.045, 0.16, 0.045]));
    const r = rng(7);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const rad = i === 0 ? 0 : 0.07;
      g.add(mesh(S(10), i % 2 ? '#3E8E41' : '#4E9A51', [Math.cos(a) * rad, 0.2 + r() * 0.03, Math.sin(a) * rad], 0.07 + r() * 0.02));
    }
    g.add(mesh(S(10), '#4E9A51', [0, 0.25, 0], 0.08));
    return g;
  },
  apple: () =>
    pivot(
      [0, 0, 0],
      mesh(S(), '#E5534B', [0, 0.13, 0], [0.14, 0.13, 0.14]),
      mesh(geo.cylinder(), '#7A5236', [0, 0.28, 0], [0.012, 0.06, 0.012], [0, 0, 0.2]),
      leaf('#5DAE5B', [0.04, 0.29, 0], [0, 0, -1.1], [0.025, 0.05, 0.012]),
      mesh(S(10), '#FFFFFF', [-0.06, 0.19, 0.1], [0.025, 0.035, 0.01]),
    ),
  banana: () => {
    // A curved tube that tapers at both ends, with brown tips.
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.15, 0.16, 0), new THREE.Vector3(0, -0.02, 0), new THREE.Vector3(0.15, 0.16, 0));
    const tube = new THREE.TubeGeometry(curve, 24, 0.045, 10, false);
    const pos = tube.attributes.position;
    const p = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const t = Math.floor(i / 11) / 24;
      const c = curve.getPoint(t);
      p.fromBufferAttribute(pos, i).sub(c).multiplyScalar(0.35 + 0.65 * Math.sin(t * Math.PI));
      pos.setXYZ(i, c.x + p.x, c.y + p.y, c.z + p.z);
    }
    tube.computeVertexNormals();
    const g = pivot([0, 0.025, 0]);
    g.add(new THREE.Mesh(tube, toon('#F5CB69')), mesh(geo.cylinder(), '#7A5236', [0.155, 0.175, 0], [0.012, 0.04, 0.012], [0, 0, -0.5]), mesh(S(8), '#6B4A2F', [-0.15, 0.16, 0], 0.014));
    g.rotation.y = 0.5;
    return g;
  },
  corn: () => {
    const g = pivot([0, 0.07, 0]);
    g.rotation.z = 0.3;
    g.add(mesh(geo.capsule(), '#F2C94C', [0, 0.06, 0], [0.12, 0.17, 0.12]));
    const kernels = new THREE.InstancedMesh(S(6), toon('#F7D86A'), 48);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 48; i++) {
      const a = (i % 8) / 8 * Math.PI * 2 + (Math.floor(i / 8) % 2) * 0.4;
      const y = -0.08 + Math.floor(i / 8) * 0.05;
      m.compose(new THREE.Vector3(Math.cos(a) * 0.058, 0.06 + y, Math.sin(a) * 0.058), new THREE.Quaternion(), new THREE.Vector3(0.022, 0.024, 0.022));
      kernels.setMatrixAt(i, m);
    }
    g.add(kernels);
    g.add(leaf('#7BC86C', [0.05, -0.05, 0], [0, 0, -0.4], [0.03, 0.14, 0.05]), leaf('#6DB55E', [-0.05, -0.05, 0.02], [0, 0, 0.4], [0.03, 0.14, 0.05]));
    return g;
  },
  lettuce: () => {
    const g = pivot();
    const r = rng(3);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      g.add(leaf(i % 2 ? '#8FD16F' : '#A6DE7E', [Math.cos(a) * 0.07, 0.1 + r() * 0.03, Math.sin(a) * 0.07], [Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6], [0.1, 0.12, 0.04]));
    }
    g.add(mesh(S(), '#C8EBA0', [0, 0.11, 0], 0.08));
    return g;
  },
  wheat: () => {
    const g = pivot();
    for (let s = 0; s < 3; s++) {
      const stalk = pivot([(s - 1) * 0.05, 0, 0]);
      stalk.rotation.z = (s - 1) * 0.25;
      stalk.add(mesh(geo.cylinder(), '#C9A15A', [0, 0.12, 0], [0.008, 0.24, 0.008]));
      for (let i = 0; i < 6; i++) stalk.add(mesh(S(8), '#D9A65A', [i % 2 ? 0.015 : -0.015, 0.22 + i * 0.022, 0], [0.014, 0.024, 0.014], [0, 0, i % 2 ? -0.4 : 0.4]));
      g.add(stalk);
    }
    return g;
  },
  hay: () => {
    const g = pivot();
    g.add(mesh(geo.roundBox(), '#E3C16F', [0, 0.09, 0], [0.28, 0.17, 0.2]));
    g.add(mesh(geo.box(), '#B57F45', [0.07, 0.09, 0], [0.012, 0.18, 0.21]), mesh(geo.box(), '#B57F45', [-0.07, 0.09, 0], [0.012, 0.18, 0.21]));
    const straw = new THREE.InstancedMesh(geo.cylinder(), toon('#EBCF86'), 14);
    const r = rng(11);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (let i = 0; i < 14; i++) {
      q.setFromEuler(new THREE.Euler((r() - 0.5) * 2, 0, Math.PI / 2 + (r() - 0.5)));
      m.compose(new THREE.Vector3((r() - 0.5) * 0.3, 0.12 + r() * 0.07, (r() - 0.5) * 0.18), q, new THREE.Vector3(0.006, 0.12, 0.006));
      straw.setMatrixAt(i, m);
    }
    g.add(straw);
    return g;
  },
  milk: () =>
    pivot(
      [0, 0, 0],
      mesh(geo.cylinder(), '#F4F8FB', [0, 0.1, 0], [0.08, 0.2, 0.08]),
      mesh(geo.cylinder(0.5), '#F4F8FB', [0, 0.23, 0], [0.08, 0.06, 0.08]),
      mesh(geo.cylinder(), '#8DC9E8', [0, 0.28, 0], [0.042, 0.04, 0.042]),
      mesh(geo.cylinder(), '#8DC9E8', [0, 0.1, 0], [0.082, 0.07, 0.082]),
    ),
  egg: () => pivot([0, 0, 0], mesh(S(), '#F7E7CE', [0, 0.11, 0], [0.085, 0.115, 0.085]), mesh(S(10), '#FFFFFF', [-0.03, 0.15, 0.06], [0.015, 0.025, 0.01])),
  peas: () => {
    const g = pivot([0, 0.04, 0]);
    g.add(mesh(geo.capsule(), '#6DB55E', [0, 0.02, 0], [0.09, 0.22, 0.06], [0, 0, Math.PI / 2]));
    for (let i = 0; i < 4; i++) g.add(mesh(S(10), '#9BE07D', [-0.09 + i * 0.06, 0.05, 0.015], 0.032));
    return g;
  },
  spinach: () => {
    const g = pivot();
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const l = pivot([0, 0.02, 0], mesh(geo.cylinder(), '#5DAE5B', [0, 0.05, 0], [0.008, 0.1, 0.008]), leaf('#2F7D4A', [0, 0.16, 0], [0, 0, 0], [0.07, 0.1, 0.02]));
      l.rotation.set(Math.cos(a) * 0.5, a, Math.sin(a) * 0.5);
      g.add(l);
    }
    return g;
  },
  oats: () => {
    const g = pivot();
    g.add(mesh(geo.cylinder(1.3), '#D7B98E', [0, 0.04, 0], [0.12, 0.08, 0.12]));
    g.add(pile(40, '#E8D3A9', [0.02, 0.008, 0.016], 0.13, 0.05, 5));
    g.children[1].position.y = 0.07;
    return g;
  },
  sunflower_seeds: () => {
    const g = pile(36, '#6B5B4B', [0.018, 0.011, 0.032], 0.12, 0.06, 9);
    const stripes = pile(36, '#EDE6D6', [0.0185, 0.004, 0.0322], 0.12, 0.06, 9);
    return pivot([0, 0, 0], g, stripes, mesh(S(8), '#F5CB69', [0.1, 0.03, 0.08], [0.05, 0.01, 0.05]));
  },
  chocolate: () => {
    const g = pivot([0, 0.025, 0]);
    g.rotation.y = 0.3;
    g.add(mesh(geo.box(), '#5B3324', [0, 0, 0], [0.26, 0.04, 0.16]));
    for (let x = 0; x < 4; x++) for (let z = 0; z < 2; z++) g.add(mesh(geo.roundBox(), '#6B3E2E', [-0.095 + x * 0.063, 0.028, -0.038 + z * 0.076], [0.055, 0.018, 0.068]));
    g.add(mesh(geo.box(), '#E9DFD1', [0.08, 0.01, 0], [0.12, 0.05, 0.17]));
    return g;
  },
  chick_feed: () => {
    const g = pivot();
    g.add(mesh(geo.cylinder(1.25), '#F18C7B', [0, 0.035, 0], [0.13, 0.07, 0.13]));
    g.add(pile(45, '#C98B4E', [0.016, 0.012, 0.016], 0.13, 0.05, 13, geo.box()));
    g.children[1].position.y = 0.06;
    return g;
  },
  cat_food: () => {
    const g = pivot();
    g.add(mesh(geo.cylinder(1.25), '#C7A6E8', [0, 0.035, 0], [0.13, 0.07, 0.13]));
    g.add(pile(36, '#B5714A', [0.018, 0.012, 0.014], 0.12, 0.05, 17, geo.cone(6)));
    g.children[1].position.y = 0.06;
    // Little fish shape on top: cat food is made with meat and fish.
    const fish = pivot([0, 0.15, 0], mesh(geo.sphere(12), '#F2994A', [0, 0, 0], [0.06, 0.035, 0.02]), mesh(geo.cone(8), '#F2994A', [-0.075, 0, 0], [0.03, 0.04, 0.012], [0, 0, Math.PI / 2]), mesh(geo.sphere(8), '#2E2520', [0.035, 0.01, 0.018], 0.008));
    fish.rotation.y = 0.5;
    g.add(fish);
    return g;
  },
  dog_food: () => {
    const g = pivot();
    g.add(mesh(geo.cylinder(1.25), '#83B98A', [0, 0.035, 0], [0.14, 0.07, 0.14]));
    g.add(pile(30, '#9C5B33', [0.022, 0.016, 0.022], 0.13, 0.05, 19, geo.roundBox()));
    g.children[1].position.y = 0.06;
    const bone = pivot([0, 0.15, 0], mesh(geo.cylinder(), '#FFF1DC', [0, 0, 0], [0.018, 0.13, 0.018], [0, 0, Math.PI / 2]));
    for (const x of [-0.065, 0.065]) for (const z of [-0.018, 0.018]) bone.add(mesh(geo.sphere(8), '#FFF1DC', [x, 0, z], 0.024));
    bone.rotation.set(0.2, 0.4, 0);
    g.add(bone);
    return g;
  },
};

/** Fallback for new foods that have neither a GLB nor a built-in model: a coloured fruit-like shape. */
export function genericFood(color: string) {
  return pivot([0, 0, 0], mesh(S(), color, [0, 0.12, 0], [0.13, 0.12, 0.13]), leaf('#5DAE5B', [0.03, 0.25, 0], [0, 0, -1], [0.025, 0.05, 0.012]));
}

/** What a tin, bag or dish of food looks like once it is poured into the pet's bowl. */
const SERVED: Record<string, () => THREE.Object3D> = {
  oats: () => pile(110, '#E8D3A9', [0.024, 0.01, 0.018], 0.2, 0.12, 5),
  sunflower_seeds: () => pivot([0, 0, 0], pile(80, '#5E4F41', [0.018, 0.011, 0.032], 0.19, 0.11, 9), pile(80, '#EDE6D6', [0.0185, 0.004, 0.0322], 0.19, 0.11, 9)),
  chick_feed: () => pile(130, '#C98B4E', [0.036, 0.026, 0.036], 0.2, 0.12, 13, geo.roundBox()),
  cat_food: () => pile(90, '#B5714A', [0.026, 0.017, 0.022], 0.2, 0.13, 17),
  dog_food: () => pile(80, '#9C5B33', [0.03, 0.02, 0.03], 0.2, 0.13, 19),
};
export const servedFood = (id: string) => SERVED[id]?.();
