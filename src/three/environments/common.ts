import * as THREE from 'three';
import { geo, mergeStatic, mesh, toon } from '../toon';

/** A thing in the pet's world that reacts when tapped. */
export interface Prop {
  object: THREE.Object3D;
  /** Plays the prop's own animation and sound. Returns a point (stage units) for sparkles, or null if nothing happened. */
  tap: () => THREE.Vector3 | null;
  /** Pet reaction after the tap: look at it, or do a little happy dance. */
  reaction: 'look' | 'cheer';
}

export interface Environment {
  group: THREE.Group;
  props: Prop[];
  update: (dt: number) => void;
  /** Ways the world reacts to the child's real hands (added by the shared ambient layer). */
  react?: {
    /** A gust of wind (wave): grass and flowers sway, critters flutter. */
    gust(strength?: number): void;
    /** Everything joins in (clap): every prop plays its animation. */
    celebrate(): void;
    /** A pointing fingertip in stage units (or null): the friendly critter flies to it. */
    point(p: THREE.Vector3 | null): void;
  };
}

export interface EnvOptions {
  radius: number;
  accent: string;
}

export type Builder = (o: EnvOptions) => Environment;

export const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Round ground disc whose top face sits exactly on y = 0, with a darker rim. */
export function ground(radius: number, top: string, rim: string) {
  return [
    mesh(geo.cylinder(1, 48), top, [0, -0.03, 0], [radius, 0.06, radius]),
    mesh(geo.cylinder(1, 48), rim, [0, -0.045, 0], [radius + 0.04, 0.07, radius + 0.04]),
  ];
}

/** A short timer-driven animation. `step` returns progress 0..1 while running, or null when idle. */
export function oneShot(duration: number) {
  let t = 0;
  return {
    start() {
      t = duration;
    },
    step(dt: number) {
      if (t <= 0) return null;
      t = Math.max(0, t - dt);
      return 1 - t / duration;
    },
  };
}

type HouseStyle = 'hutch' | 'barn' | 'coop' | 'cathouse' | 'kennel';

export function house(opts: { wall: string; roof: string; trim: string; size: number; style: HouseStyle }) {
  const { wall, roof, trim, size: s, style } = opts;
  const g = new THREE.Group();
  const w = s, h = s * 0.62, d = s * 0.7;
  g.add(mesh(geo.roundBox(), wall, [0, h / 2 + 0.04, 0], [w, h, d]));
  for (const side of [-1, 1]) g.add(mesh(geo.roundBox(), roof, [side * w * 0.27, h + 0.04 + s * 0.17, 0], [w * 0.62, 0.05, d * 1.18], [0, 0, -side * 0.62]));
  g.add(mesh(geo.box(), wall, [0, h + 0.04 + s * 0.08, 0], [w * 0.7, s * 0.16, d * 0.98]));
  g.add(mesh(geo.cylinder(1, 20), '#5B4334', [0, h * 0.45 + 0.04, d / 2 + 0.005], [s * 0.15, 0.02, s * 0.15], [Math.PI / 2, 0, 0]));
  g.add(mesh(geo.box(), '#5B4334', [0, h * 0.25 + 0.04, d / 2 + 0.005], [s * 0.3, h * 0.42, 0.02]));
  if (style === 'barn') {
    g.add(mesh(geo.box(), trim, [0, h * 0.25 + 0.04, d / 2 + 0.02], [s * 0.36, 0.02, 0.01], [0, 0, 0.9]));
    g.add(mesh(geo.box(), trim, [0, h * 0.25 + 0.04, d / 2 + 0.02], [s * 0.36, 0.02, 0.01], [0, 0, -0.9]));
  }
  if (style === 'hutch') g.add(mesh(geo.box(), trim, [w * 0.3, h * 0.6, d / 2 + 0.01], [s * 0.16, s * 0.16, 0.02]));
  if (style === 'coop') g.add(mesh(geo.box(), '#C9A27A', [0, 0.05, d / 2 + s * 0.22], [s * 0.22, 0.02, s * 0.45], [-0.35, 0, 0]));
  if (style === 'kennel') g.add(mesh(geo.roundBox(), '#FFFFFF', [0, h + 0.04 + s * 0.08, d / 2 + 0.01], [s * 0.36, s * 0.09, 0.02]));
  if (style === 'cathouse') g.add(mesh(geo.cylinder(1, 20), '#F18C7B', [0, 0.05, d / 2 + 0.1], [s * 0.24, 0.04, s * 0.2]));
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(mesh(geo.box(), '#A47551', [x * w * 0.4, 0.02, z * d * 0.38], [0.04, 0.04, 0.04]));
  return mergeStatic(g);
}

export function fence(radius: number, from: number, to: number, posts: number, color = '#FFF1DA', rail = '#F3E3C3') {
  const g = new THREE.Group();
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < posts; i++) {
    const a = from + ((to - from) * i) / (posts - 1);
    const p = new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius);
    pts.push(p);
    g.add(mesh(geo.roundBox(), color, [p.x, 0.13, p.z], [0.06, 0.26, 0.05], [0, -a, 0]));
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z) + Math.PI / 2;
    for (const y of [0.09, 0.19]) g.add(mesh(geo.box(), rail, [mid.x, y, mid.z], [a.distanceTo(b), 0.03, 0.025], [0, yaw, 0]));
  }
  return mergeStatic(g);
}

/** Invisible, generously sized tap target so small hands can hit small props. */
export function hitArea(radius: number, y = radius * 0.6) {
  const m = mesh(geo.sphere(6), '#FFFFFF', [0, y, 0], radius);
  m.visible = false;
  return m;
}

/** Many small shapes in one draw call (flowers, pebbles, bushes). */
export function scatter(count: number, colors: string[], place: (i: number) => { p: THREE.Vector3; s: THREE.Vector3 }, shape: THREE.BufferGeometry = geo.sphere(8)) {
  const inst = new THREE.InstancedMesh(shape, toon('#FFFFFF'), count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion();
  for (let i = 0; i < count; i++) {
    const { p, s } = place(i);
    inst.setMatrixAt(i, m.compose(p, q, s));
    inst.setColorAt(i, new THREE.Color(colors[i % colors.length]));
  }
  return inst;
}

/** A tiny flying critter (butterfly, bee, leaf) looping around the area. */
export function flyer(color: string, radius: number, height: number, speed: number, phase = 0) {
  const g = new THREE.Group();
  const wings = [-1, 1].map((side) => {
    const w = mesh(geo.sphere(6), color, [side * 0.025, 0, 0], [0.03, 0.004, 0.022]);
    g.add(w);
    return w;
  });
  let t = phase;
  return {
    object: g,
    update(dt: number) {
      t += dt * speed;
      g.position.set(Math.cos(t) * radius, height + Math.sin(t * 2.3) * 0.07, Math.sin(t * 0.8) * radius * 0.8 - radius * 0.15);
      g.rotation.y = -t;
      const flap = Math.sin(t * 40) * 0.8;
      wings[0].rotation.z = flap;
      wings[1].rotation.z = -flap;
    },
  };
}
