import * as THREE from 'three';
import { makeBowl } from './sprites';
import { geo, mesh, toon } from './toon';

/**
 * The pet's little home area, built on whatever surface the pet stands on (real table or
 * floor in AR, or the grassy island in 3D). Stage units: pet ≈ 1 tall, ground at y = 0.
 * Pet walks along x ≈ 0; bowl at (0, 0.42); food appears at (0.52, 0.78).
 */
export type HomeStyle = 'hutch' | 'barn' | 'coop' | 'cathouse' | 'kennel';
type Extra = 'hay' | 'feeder' | 'ball' | 'scratch';

const HOMES: Record<HomeStyle, { wall: string; roof: string; trim: string; size: number; extra: Extra }> = {
  hutch: { wall: '#E9C79B', roof: '#F18C7B', trim: '#FFF5E6', size: 0.55, extra: 'hay' },
  barn: { wall: '#D9695B', roof: '#8B4A3C', trim: '#FFF5E6', size: 0.8, extra: 'hay' },
  coop: { wall: '#8DC9E8', roof: '#F5CB69', trim: '#FFFFFF', size: 0.5, extra: 'feeder' },
  cathouse: { wall: '#C7A6E8', roof: '#8DC9E8', trim: '#FFF5E6', size: 0.5, extra: 'scratch' },
  kennel: { wall: '#F5CB69', roof: '#F18C7B', trim: '#FFFFFF', size: 0.6, extra: 'ball' },
};

function house(style: HomeStyle) {
  const c = HOMES[style];
  const s = c.size;
  const g = new THREE.Group();
  const w = s, h = s * 0.62, d = s * 0.7;
  g.add(mesh(geo.roundBox(), c.wall, [0, h / 2 + 0.04, 0], [w, h, d]));
  // Gabled roof: two tilted slabs.
  for (const side of [-1, 1]) g.add(mesh(geo.roundBox(), c.roof, [side * w * 0.27, h + 0.04 + s * 0.17, 0], [w * 0.62, 0.05, d * 1.18], [0, 0, -side * 0.62]));
  g.add(mesh(geo.box(), c.wall, [0, h + 0.04 + s * 0.08, 0], [w * 0.7, s * 0.16, d * 0.98]));
  // Arched door + trim
  g.add(mesh(geo.cylinder(1, 20), '#5B4334', [0, h * 0.45 + 0.04, d / 2 + 0.005], [s * 0.15, 0.02, s * 0.15], [Math.PI / 2, 0, 0]));
  g.add(mesh(geo.box(), '#5B4334', [0, h * 0.25 + 0.04, d / 2 + 0.005], [s * 0.3, h * 0.42, 0.02]));
  if (style === 'barn') {
    g.add(mesh(geo.box(), c.trim, [0, h * 0.25 + 0.04, d / 2 + 0.02], [s * 0.36, 0.02, 0.01], [0, 0, 0.9]));
    g.add(mesh(geo.box(), c.trim, [0, h * 0.25 + 0.04, d / 2 + 0.02], [s * 0.36, 0.02, 0.01], [0, 0, -0.9]));
  }
  if (style === 'hutch') g.add(mesh(geo.box(), c.trim, [w * 0.3, h * 0.6, d / 2 + 0.01], [s * 0.16, s * 0.16, 0.02]));
  if (style === 'coop') g.add(mesh(geo.box(), '#C9A27A', [0, 0.05, d / 2 + s * 0.22], [s * 0.22, 0.02, s * 0.45], [-0.35, 0, 0]));
  if (style === 'kennel') g.add(mesh(geo.roundBox(), '#FFFFFF', [0, h + 0.04 + s * 0.08, d / 2 + 0.01], [s * 0.36, s * 0.09, 0.02]));
  if (style === 'cathouse') g.add(mesh(geo.cylinder(1, 20), '#F18C7B', [0, 0.05, d / 2 + 0.1], [s * 0.24, 0.04, s * 0.2]));
  // little feet so it sits on the ground
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(mesh(geo.box(), '#A47551', [x * w * 0.4, 0.02, z * d * 0.38], [0.04, 0.04, 0.04]));
  return g;
}

function fence(radius: number, from: number, to: number, posts: number) {
  const g = new THREE.Group();
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < posts; i++) {
    const a = from + ((to - from) * i) / (posts - 1);
    const p = new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius);
    pts.push(p);
    g.add(mesh(geo.roundBox(), '#FFF1DA', [p.x, 0.13, p.z], [0.06, 0.26, 0.05], [0, -a, 0]));
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const len = a.distanceTo(b);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z) + Math.PI / 2;
    for (const y of [0.09, 0.19]) g.add(mesh(geo.box(), '#F3E3C3', [mid.x, y, mid.z], [len, 0.03, 0.025], [0, yaw, 0]));
  }
  return g;
}

export function buildPetArea(home: HomeStyle, radius: number, accent: string) {
  const g = new THREE.Group();
  g.name = 'pet-area';

  // Grass base (its top is exactly y = 0) with a soft rim so it reads well on any real surface.
  g.add(mesh(geo.cylinder(1, 48), '#9ED08E', [0, -0.03, 0], [radius, 0.06, radius]));
  g.add(mesh(geo.cylinder(1, 48), '#7DB86E', [0, -0.045, 0], [radius + 0.04, 0.07, radius + 0.04]));
  // Dirt path from the pet to its bowl and the food spot
  const path = mesh(geo.cylinder(1, 32), '#E8CFA6', [0.12, -0.028, 0.35], [0.42, 0.06, 0.7], [0, -0.35, 0]);
  g.add(path);

  // Fence around the back half
  g.add(fence(radius * 0.96, Math.PI * 1.08, Math.PI * 1.92, 9));

  // Home, back-left, angled towards the centre
  const h = house(home);
  h.position.set(-radius * 0.6, 0, -radius * 0.42);
  h.rotation.y = 0.55;
  g.add(h);

  // Fresh water dish – an important part of every pet's day
  const water = makeBowl(0.13, accent);
  water.position.set(-radius * 0.58, 0, radius * 0.38);
  const surface = new THREE.Mesh(geo.circle(), toon('#BFE6F7'));
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = 0.32;
  surface.scale.setScalar(0.85);
  water.add(surface);
  g.add(water);

  // A non-food item for each pet (deliberately unlike the draggable foods)
  const extra = HOMES[home].extra;
  if (extra === 'hay') {
    const pile = new THREE.Group();
    pile.add(mesh(geo.sphere(14), '#E8CC7E', [0, 0, 0], [0.24, 0.14, 0.2]));
    const straw = new THREE.InstancedMesh(geo.cylinder(), toon('#D9B45E'), 16);
    const sm = new THREE.Matrix4();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      sm.compose(new THREE.Vector3(Math.cos(a) * 0.15, 0.05 + (i % 3) * 0.025, Math.sin(a) * 0.12), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4 * Math.sin(a * 3), a, Math.PI / 2 - 0.3)), new THREE.Vector3(0.006, 0.16, 0.006));
      straw.setMatrixAt(i, sm);
    }
    pile.add(straw);
    pile.position.set(radius * 0.55, 0, -radius * 0.5);
    g.add(pile);
  } else if (extra === 'feeder') {
    const feeder = new THREE.Group();
    feeder.add(
      mesh(geo.cylinder(1, 20), '#B9C6CF', [0, 0.025, 0], [0.16, 0.05, 0.16]),
      mesh(geo.cylinder(1, 16), '#D5DEE4', [0, 0.17, 0], [0.08, 0.26, 0.08]),
      mesh(geo.cone(16), '#9FB0BB', [0, 0.34, 0], [0.095, 0.08, 0.095]),
    );
    feeder.position.set(radius * 0.55, 0, -radius * 0.45);
    g.add(feeder);
  } else if (extra === 'ball') {
    // A toy ball and a chew bone
    const ball = new THREE.Group();
    ball.add(mesh(geo.sphere(16), '#F18C7B', [0, 0.1, 0], 0.1), mesh(geo.torus(), '#FFFFFF', [0, 0.1, 0], [0.1, 0.1, 0.03], [0.3, 0.4, 0]));
    ball.position.set(radius * 0.55, 0, -radius * 0.45);
    const bone = new THREE.Group();
    bone.add(mesh(geo.cylinder(), '#FFF1DC', [0, 0.03, 0], [0.025, 0.18, 0.025], [0, 0, Math.PI / 2]));
    for (const x of [-0.09, 0.09]) for (const z of [-0.025, 0.025]) bone.add(mesh(geo.sphere(10), '#FFF1DC', [x, 0.03, z], 0.032));
    bone.position.set(radius * 0.25, 0, -radius * 0.72);
    bone.rotation.y = 0.6;
    g.add(ball, bone);
  } else {
    // Scratching post with a ball of yarn
    const post = new THREE.Group();
    post.add(
      mesh(geo.roundBox(), '#C7A6E8', [0, 0.025, 0], [0.24, 0.05, 0.24]),
      mesh(geo.cylinder(1, 14), '#D9B98A', [0, 0.22, 0], [0.05, 0.36, 0.05]),
      mesh(geo.roundBox(), '#C7A6E8', [0, 0.42, 0], [0.18, 0.05, 0.18]),
    );
    post.position.set(radius * 0.55, 0, -radius * 0.48);
    const yarn = new THREE.Group();
    yarn.add(mesh(geo.sphere(14), '#F18C7B', [0, 0.06, 0], 0.06), mesh(geo.torus(), '#F7A99B', [0, 0.06, 0], [0.06, 0.06, 0.02], [0.5, 0.2, 0]), mesh(geo.torus(), '#F7A99B', [0, 0.06, 0], [0.06, 0.06, 0.02], [-0.6, 1.2, 0]));
    yarn.position.set(radius * 0.3, 0, -radius * 0.25);
    g.add(post, yarn);
  }

  // Bushes behind the fence, flowers along the front edge (instanced: 2 draw calls)
  const bushes = new THREE.InstancedMesh(geo.sphere(10), toon('#7DBB72'), 7);
  const flowers = new THREE.InstancedMesh(geo.sphere(8), toon('#FFFFFF'), 18);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion();
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * 1.15 + (i / 6) * Math.PI * 0.7;
    const r = 0.1 + (i % 3) * 0.03;
    m.compose(new THREE.Vector3(Math.cos(a) * (radius + 0.05), r * 0.7, Math.sin(a) * (radius + 0.05)), q, new THREE.Vector3(r * 1.3, r, r * 1.2));
    bushes.setMatrixAt(i, m);
  }
  const colors = ['#F18C7B', '#F5CB69', '#FFFFFF', '#C7A6E8'];
  for (let i = 0; i < 18; i++) {
    const a = Math.PI * 0.05 + (i / 17) * Math.PI * 0.9;
    const r = radius * (0.86 + (i % 2) * 0.06);
    m.compose(new THREE.Vector3(Math.cos(a) * r, 0.03, Math.sin(a) * r), q, new THREE.Vector3(0.04, 0.03, 0.04));
    flowers.setMatrixAt(i, m);
    flowers.setColorAt(i, new THREE.Color(colors[i % colors.length]));
  }
  g.add(bushes, flowers);

  // Stepping stones to the house
  for (let i = 0; i < 3; i++) g.add(mesh(geo.cylinder(1, 10), '#D9D2C5', [-0.22 - i * 0.14, -0.022, 0.05 - i * 0.16], [0.06, 0.05, 0.05]));

  return g;
}

/** Pick a home style for an animal (data first, sensible default otherwise). */
export function homeFor(style: string | undefined): HomeStyle {
  return style && style in HOMES ? (style as HomeStyle) : 'hutch';
}
