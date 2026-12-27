import * as THREE from 'three';
import { quality } from '../quality';
import { bakeMesh, packMesh, type PackedMesh, type BakeRegion, type BakeSpec } from './petBake';
import { vivid } from './toon';

/**
 * Builds each pet as ONE continuous mesh instead of a pile of separate primitives.
 *
 * The pet is described as soft shapes (ellipsoids and rounded cones) attached to the rig's
 * pivots. They are blended into one smooth signed-distance field and polygonised with
 * Surface Nets, which gives a clean quad mesh (each quad split into two triangles).
 * Every vertex gets a colour, fur/feather amounts and skin weights for the pivots,
 * so the single mesh bends with the existing animation rig.
 */

type V3 = [number, number, number];

export interface ShapeOpts {
  /** How softly this shape melts into the ones before it (metres). */
  k?: number;
  /** 0 = bare skin, 1 = full fur. */
  fur?: number;
  /** Fur length multiplier. */
  furLen?: number;
  /** 0 = smooth, 1 = covered in feathers. */
  feather?: number;
  rot?: V3;
}

interface Def extends Required<Omit<ShapeOpts, 'rot'>> {
  type: 'ell' | 'cone';
  bone: THREE.Object3D;
  color: THREE.Color;
  c: V3;
  r: V3;
  rot: V3;
  a: V3;
  b: V3;
  r1: number;
  r2: number;
}

interface Region {
  bone: THREE.Object3D;
  c: V3;
  r: V3;
  rot: V3;
  color?: THREE.Color;
  soft: number;
}

export class Sculpt {
  defs: Def[] = [];
  paints: Region[] = [];
  clears: Region[] = [];

  private base(o: ShapeOpts) {
    return { k: o.k ?? 0.05, fur: o.fur ?? 1, furLen: o.furLen ?? 1, feather: o.feather ?? 0, rot: o.rot ?? ([0, 0, 0] as V3) };
  }

  /** Ellipsoid centred at `c` (in the bone's space) with radii `r`. */
  ell(bone: THREE.Object3D, c: V3, r: V3 | number, color: string, o: ShapeOpts = {}) {
    const rr: V3 = typeof r === 'number' ? [r, r, r] : r;
    this.defs.push({ type: 'ell', bone, color: vivid(color), c, r: rr, a: c, b: c, r1: 0, r2: 0, ...this.base(o) });
    return this;
  }

  /** Rounded cone from `a` (radius r1) to `b` (radius r2): limbs, tails, ears, beaks. */
  cone(bone: THREE.Object3D, a: V3, b: V3, r1: number, r2: number, color: string, o: ShapeOpts = {}) {
    this.defs.push({ type: 'cone', bone, color: vivid(color), c: a, r: [r1, r1, r1], a, b, r1, r2, ...this.base(o) });
    return this;
  }

  /** Paints a soft colour patch (markings, belly, inner ears) without changing the shape. */
  paint(bone: THREE.Object3D, c: V3, r: V3, color: string, soft = 0.5, rot: V3 = [0, 0, 0]) {
    this.paints.push({ bone, c, r, rot, color: vivid(color), soft });
    return this;
  }

  /** Keeps an area free of fur (around the eyes, nose, mouth, inner ears). */
  clear(bone: THREE.Object3D, c: V3, r: V3 | number, rot: V3 = [0, 0, 0]) {
    this.clears.push({ bone, c, r: typeof r === 'number' ? [r, r, r] : r, rot, soft: 0.35 });
    return this;
  }

  bones() {
    const list: THREE.Object3D[] = [];
    for (const d of this.defs) if (!list.includes(d.bone)) list.push(d.bone);
    return list;
  }
}

// ---------------------------------------------------------------------------------------

const ONE = new THREE.Vector3(1, 1, 1);
const place = (bone: THREE.Object3D, c: V3, rot: V3) =>
  bone.matrixWorld.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(...c), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), ONE));

/** Flattens the sculpt (in the rig's rest pose) into plain numbers for the worker. */
function toSpec(root: THREE.Object3D, s: Sculpt, cell: number): BakeSpec {
  root.updateMatrixWorld(true);
  const bones = s.bones();
  const region = (g: Region): BakeRegion => ({ inv: place(g.bone, g.c, g.rot).invert().toArray(), r: g.r, soft: g.soft, color: g.color?.toArray() ?? [0, 0, 0] });
  return {
    cell,
    bones: bones.length,
    paints: s.paints.map(region),
    clears: s.clears.map(region),
    blobs: s.defs.map((d) => {
      const world = place(d.bone, d.c, d.rot);
      const a = new THREE.Vector3(...d.a).applyMatrix4(d.bone.matrixWorld), b = new THREE.Vector3(...d.b).applyMatrix4(d.bone.matrixWorld);
      const ell = d.type === 'ell';
      const center = ell ? new THREE.Vector3().setFromMatrixPosition(world) : a.clone().add(b).multiplyScalar(0.5);
      return {
        ell, bone: bones.indexOf(d.bone), inv: world.invert().toArray(), a: a.toArray(), b: b.toArray(), r: d.r, center: center.toArray(),
        rad: ell ? Math.max(...d.r) : a.distanceTo(b) / 2 + Math.max(d.r1, d.r2),
        r1: d.r1, r2: d.r2, k: d.k, fur: d.fur * d.furLen, feather: d.feather, color: d.color.toArray(),
      };
    }),
  };
}

interface Baker {
  worker: Worker;
  jobs: Map<number, { spec: BakeSpec; done: (m: PackedMesh) => void }>;
}

/** Pets are built side by side on spare cores; one core stays free for the page and one for the GPU driver. */
const MAX_BAKERS = Math.max(1, Math.min(3, (typeof navigator === 'undefined' ? 4 : navigator.hardwareConcurrency || 4) - 2));
let bakers: Baker[] = [];
let nextId = 0;
let idle = 0;

/** Browsers without module workers: do the job here instead. */
function bakerFailed(b: Baker) {
  b.worker.terminate();
  bakers = bakers.filter((x) => x !== b);
  for (const j of b.jobs.values()) j.done(packMesh(bakeMesh(j.spec)));
  b.jobs.clear();
}

function newBaker(): Baker {
  const b: Baker = { worker: new Worker(new URL('./petBake.worker.ts', import.meta.url), { type: 'module' }), jobs: new Map() };
  b.worker.onerror = () => bakerFailed(b);
  b.worker.onmessage = (e: MessageEvent<{ id: number; mesh: PackedMesh }>) => {
    b.jobs.get(e.data.id)?.done(e.data.mesh);
    b.jobs.delete(e.data.id);
    if (bakers.some((x) => x.jobs.size)) return;
    // All pets built: give the memory back.
    clearTimeout(idle);
    idle = window.setTimeout(() => {
      bakers.forEach((x) => x.worker.terminate());
      bakers = [];
    }, 5000);
  };
  bakers.push(b);
  return b;
}

function runBake(spec: BakeSpec) {
  return new Promise<PackedMesh>((done) => {
    clearTimeout(idle);
    try {
      const free = bakers.find((b) => !b.jobs.size);
      const b = free ?? (bakers.length < MAX_BAKERS ? newBaker() : bakers.reduce((x, y) => (y.jobs.size < x.jobs.size ? y : x)));
      const id = nextId++;
      b.jobs.set(id, { spec, done });
      b.worker.postMessage({ id, spec });
    } catch {
      done(packMesh(bakeMesh(spec)));
    }
  });
}

const cache = new Map<string, Promise<THREE.BufferGeometry>>();

/** Builds the pet's mesh in the background. Every pet of the same kind shares one geometry. */
export function bakeSculpt(key: string, root: THREE.Object3D, s: Sculpt): Promise<THREE.BufferGeometry> {
  let hit = cache.get(key);
  if (!hit) {
    hit = runBake(toSpec(root, s, quality.petCell)).then((m) => {
      const g = new THREE.BufferGeometry();
      const set = (name: string, array: THREE.TypedArray, size: number, normalized = false) => g.setAttribute(name, new THREE.BufferAttribute(array, size, normalized));
      set('position', m.position, 3);
      set('normal', m.normal, 4, true);
      set('color', m.color, 4, true);
      set('aFurLen', m.furLen, 1);
      set('skinIndex', m.skinIndex, 4);
      set('skinWeight', m.skinWeight, 4, true);
      if (m.feather && m.fCenter && m.fRad) {
        set('aFeather', m.feather, 1);
        set('aFC', m.fCenter, 3);
        set('aFR', m.fRad, 3);
      }
      g.setIndex(new THREE.BufferAttribute(m.index, 1));
      g.userData.furry = m.furry;
      g.computeBoundingSphere();
      g.computeBoundingBox();
      g.userData.shared = true;
      return g;
    });
    cache.set(key, hit);
  }
  return hit;
}