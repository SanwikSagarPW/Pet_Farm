import * as THREE from 'three';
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

interface Blob {
  def: Def;
  bone: number;
  inv: THREE.Matrix4;
  a: THREE.Vector3;
  b: THREE.Vector3;
  r: THREE.Vector3;
  center: THREE.Vector3;
  rad: number;
}

const tmpL = new THREE.Vector3();
const tmpQ = new THREE.Vector3();

function ellipsoid(p: THREE.Vector3, r: THREE.Vector3) {
  const k0 = Math.hypot(p.x / r.x, p.y / r.y, p.z / r.z);
  const k1 = Math.hypot(p.x / (r.x * r.x), p.y / (r.y * r.y), p.z / (r.z * r.z));
  return k1 < 1e-9 ? -Math.min(r.x, r.y, r.z) : (k0 * (k0 - 1)) / k1;
}

/** Inigo Quilez's rounded cone distance. */
function roundCone(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, r1: number, r2: number) {
  const bax = b.x - a.x, bay = b.y - a.y, baz = b.z - a.z;
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const pax = p.x - a.x, pay = p.y - a.y, paz = p.z - a.z;
  const y = pax * bax + pay * bay + paz * baz;
  const z = y - l2;
  const xx = pax * l2 - bax * y, xy = pay * l2 - bay * y, xz = paz * l2 - baz * y;
  const x2 = xx * xx + xy * xy + xz * xz;
  const y2 = y * y * l2;
  const z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}

function blobDist(bl: Blob, p: THREE.Vector3) {
  if (bl.def.type === 'ell') return ellipsoid(tmpL.copy(p).applyMatrix4(bl.inv), bl.r);
  return roundCone(p, bl.a, bl.b, bl.def.r1, bl.def.r2);
}

function smin(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function regionQ(reg: Region, inv: THREE.Matrix4, p: THREE.Vector3) {
  tmpQ.copy(p).applyMatrix4(inv);
  return Math.hypot(tmpQ.x / reg.r[0], tmpQ.y / reg.r[1], tmpQ.z / reg.r[2]);
}

function regionInverse(reg: Region) {
  const local = new THREE.Matrix4().compose(new THREE.Vector3(...reg.c), new THREE.Quaternion().setFromEuler(new THREE.Euler(...reg.rot)), new THREE.Vector3(1, 1, 1));
  return reg.bone.matrixWorld.clone().multiply(local).invert();
}

const cache = new Map<string, THREE.BufferGeometry>();

/**
 * Turns a sculpt into a skinned-ready BufferGeometry (positions in the rig's rest pose).
 * Cached per key, because every pet of the same kind has the same shape.
 */
export function bakeSculpt(key: string, root: THREE.Object3D, s: Sculpt, h = 0.0095): THREE.BufferGeometry {
  const hit = cache.get(key);
  if (hit) return hit;

  root.updateMatrixWorld(true);
  const bones = s.bones();
  const blobs: Blob[] = s.defs.map((def) => {
    const m = def.bone.matrixWorld;
    const bone = bones.indexOf(def.bone);
    if (def.type === 'ell') {
      const local = new THREE.Matrix4().compose(new THREE.Vector3(...def.c), new THREE.Quaternion().setFromEuler(new THREE.Euler(...def.rot)), new THREE.Vector3(1, 1, 1));
      const world = m.clone().multiply(local);
      const center = new THREE.Vector3().setFromMatrixPosition(world);
      return { def, bone, inv: world.clone().invert(), a: center, b: center, r: new THREE.Vector3(...def.r), center, rad: Math.max(...def.r) };
    }
    const a = new THREE.Vector3(...def.a).applyMatrix4(m);
    const b = new THREE.Vector3(...def.b).applyMatrix4(m);
    const center = a.clone().add(b).multiplyScalar(0.5);
    return { def, bone, inv: new THREE.Matrix4(), a, b, r: new THREE.Vector3(def.r1, def.r1, def.r1), center, rad: a.distanceTo(b) / 2 + Math.max(def.r1, def.r2) };
  });

  // ---- 1. Sample the blended distance field on a grid (each shape only touches its own box) ----
  const lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (const bl of blobs) {
    const m = bl.rad + bl.def.k + 3 * h;
    lo.min(tmpL.copy(bl.center).subScalar(m));
    hi.max(tmpL.copy(bl.center).addScalar(m));
  }
  const nx = Math.ceil((hi.x - lo.x) / h) + 1, ny = Math.ceil((hi.y - lo.y) / h) + 1, nz = Math.ceil((hi.z - lo.z) / h) + 1;
  const field = new Float32Array(nx * ny * nz).fill(1e3);
  const at = (x: number, y: number, z: number) => x + nx * (y + ny * z);
  const p = new THREE.Vector3();
  for (const bl of blobs) {
    const m = bl.rad + bl.def.k + 2 * h;
    const x0 = Math.max(0, Math.floor((bl.center.x - m - lo.x) / h)), x1 = Math.min(nx - 1, Math.ceil((bl.center.x + m - lo.x) / h));
    const y0 = Math.max(0, Math.floor((bl.center.y - m - lo.y) / h)), y1 = Math.min(ny - 1, Math.ceil((bl.center.y + m - lo.y) / h));
    const z0 = Math.max(0, Math.floor((bl.center.z - m - lo.z) / h)), z1 = Math.min(nz - 1, Math.ceil((bl.center.z + m - lo.z) / h));
    for (let z = z0; z <= z1; z++)
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          p.set(lo.x + x * h, lo.y + y * h, lo.z + z * h);
          const i = at(x, y, z);
          field[i] = smin(field[i], blobDist(bl, p), bl.def.k);
        }
  }

  // ---- 2. Surface Nets: one vertex per surface cell, one quad per crossed grid edge ----
  const cx = nx - 1, cy = ny - 1;
  const cellAt = (x: number, y: number, z: number) => x + cx * (y + cy * z);
  const cellVert = new Int32Array(cx * cy * (nz - 1)).fill(-1);
  const pos: number[] = [];
  const corner = new Float32Array(8);
  const EDGES: Array<[number, number]> = [];
  for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) EDGES.push([i, i | bit]);
  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++) {
        let mask = 0;
        for (let i = 0; i < 8; i++) {
          const v = field[at(x + (i & 1), y + ((i >> 1) & 1), z + ((i >> 2) & 1))];
          corner[i] = v;
          if (v < 0) mask |= 1 << i;
        }
        if (mask === 0 || mask === 255) continue;
        let sx = 0, sy = 0, sz = 0, n = 0;
        for (const [i, j] of EDGES) {
          const a = corner[i], b = corner[j];
          if (a < 0 === b < 0) continue;
          const t = a / (a - b);
          sx += (i & 1) + ((j & 1) - (i & 1)) * t;
          sy += ((i >> 1) & 1) + (((j >> 1) & 1) - ((i >> 1) & 1)) * t;
          sz += ((i >> 2) & 1) + (((j >> 2) & 1) - ((i >> 2) & 1)) * t;
          n++;
        }
        cellVert[cellAt(x, y, z)] = pos.length / 3;
        pos.push(lo.x + (x + sx / n) * h, lo.y + (y + sy / n) * h, lo.z + (z + sz / n) * h);
      }

  const index: number[] = [];
  const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3(), vd = new THREE.Vector3(), nrm = new THREE.Vector3();
  const vtx = (i: number, out: THREE.Vector3) => out.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  const quad = (q: number[], inside: boolean, axis: number) => {
    if (q.some((v) => v < 0)) return;
    vtx(q[0], va);
    vtx(q[1], vb);
    vtx(q[2], vc);
    vtx(q[3], vd);
    nrm.subVectors(vb, va).cross(tmpL.subVectors(vd, va));
    const facing = axis === 0 ? nrm.x : axis === 1 ? nrm.y : nrm.z;
    if (facing > 0 !== inside) q.reverse();
    // Split along the shorter diagonal for nicer shading.
    vtx(q[0], va);
    vtx(q[1], vb);
    vtx(q[2], vc);
    vtx(q[3], vd);
    if (va.distanceToSquared(vc) <= vb.distanceToSquared(vd)) index.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    else index.push(q[0], q[1], q[3], q[1], q[2], q[3]);
  };
  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++) {
        const f0 = field[at(x, y, z)];
        const inside = f0 < 0;
        if (y > 0 && z > 0 && inside !== field[at(x + 1, y, z)] < 0)
          quad([cellVert[cellAt(x, y, z)], cellVert[cellAt(x, y - 1, z)], cellVert[cellAt(x, y - 1, z - 1)], cellVert[cellAt(x, y, z - 1)]], inside, 0);
        if (x > 0 && z > 0 && inside !== field[at(x, y + 1, z)] < 0)
          quad([cellVert[cellAt(x, y, z)], cellVert[cellAt(x - 1, y, z)], cellVert[cellAt(x - 1, y, z - 1)], cellVert[cellAt(x, y, z - 1)]], inside, 1);
        if (x > 0 && y > 0 && inside !== field[at(x, y, z + 1)] < 0)
          quad([cellVert[cellAt(x, y, z)], cellVert[cellAt(x - 1, y, z)], cellVert[cellAt(x - 1, y - 1, z)], cellVert[cellAt(x, y - 1, z)]], inside, 2);
      }

  // ---- 3. Per-vertex attributes ----
  const count = pos.length / 3;
  const sdf = (q: THREE.Vector3) => {
    let d = 1e3;
    for (const bl of blobs) d = smin(d, blobDist(bl, q), bl.def.k);
    return d;
  };
  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const furLen = new Float32Array(count);
  const feather = new Float32Array(count);
  const fCenter = new Float32Array(count * 3);
  const fRad = new Float32Array(count * 3);
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const paintInv = s.paints.map(regionInverse);
  const clearInv = s.clears.map(regionInverse);
  const e = h * 0.5;
  const q = new THREE.Vector3();
  const dists = new Float32Array(blobs.length);
  const boneW = new Float32Array(bones.length);
  const col = new THREE.Color();

  for (let v = 0; v < count; v++) {
    p.set(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
    nrm.set(sdf(q.copy(p).setX(p.x + e)) - sdf(q.copy(p).setX(p.x - e)), sdf(q.copy(p).setY(p.y + e)) - sdf(q.copy(p).setY(p.y - e)), sdf(q.copy(p).setZ(p.z + e)) - sdf(q.copy(p).setZ(p.z - e))).normalize();
    normals.set([nrm.x, nrm.y, nrm.z], v * 3);

    for (let i = 0; i < blobs.length; i++) dists[i] = blobDist(blobs[i], p);

    // Colour, fur and feathers follow the nearest shape with a soft hand-over; bones blend more widely so joints bend smoothly.
    let wSum = 0, fur = 0, fea = 0, bestFeather = -1, bestW = -1;
    col.setRGB(0, 0, 0);
    boneW.fill(0);
    for (let i = 0; i < blobs.length; i++) {
      const d = Math.max(0, dists[i]);
      const w = Math.exp(-d / 0.006);
      wSum += w;
      col.r += blobs[i].def.color.r * w;
      col.g += blobs[i].def.color.g * w;
      col.b += blobs[i].def.color.b * w;
      fur += blobs[i].def.fur * blobs[i].def.furLen * w;
      fea += blobs[i].def.feather * w;
      if (blobs[i].def.feather > 0 && w > bestW) {
        bestW = w;
        bestFeather = i;
      }
      boneW[blobs[i].bone] += Math.exp(-d / 0.02);
    }
    col.multiplyScalar(1 / wSum);
    fur /= wSum;
    fea /= wSum;

    for (let i = 0; i < s.paints.length; i++) {
      const reg = s.paints[i];
      const f = 1 - THREE.MathUtils.smoothstep(regionQ(reg, paintInv[i], p), 1 - reg.soft, 1);
      if (f > 0) col.lerp(reg.color!, f);
    }
    for (let i = 0; i < s.clears.length; i++) fur *= THREE.MathUtils.smoothstep(regionQ(s.clears[i], clearInv[i], p), 1 - s.clears[i].soft, 1);
    // No fur growing out of the soles of the feet.
    if (nrm.y < -0.45 && p.y < 0.08) fur = 0;

    colors.set([col.r, col.g, col.b], v * 3);
    furLen[v] = fur;
    feather[v] = fea;
    if (bestFeather >= 0) {
      const bl = blobs[bestFeather];
      fCenter.set([bl.center.x, bl.center.y, bl.center.z], v * 3);
      fRad.set(bl.def.type === 'ell' ? [bl.r.x, bl.r.y, bl.r.z] : [bl.rad, bl.rad, bl.rad], v * 3);
    } else fRad.set([1, 1, 1], v * 3);

    // Top 4 bones
    const order = Array.from(boneW.keys()).sort((a, b) => boneW[b] - boneW[a]).slice(0, 4);
    const total = order.reduce((acc, i) => acc + boneW[i], 0) || 1;
    order.forEach((bi, j) => {
      skinIndex[v * 4 + j] = bi;
      skinWeight[v * 4 + j] = boneW[bi] / total;
    });
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('aFurLen', new THREE.BufferAttribute(furLen, 1));
  g.setAttribute('aFeather', new THREE.BufferAttribute(feather, 1));
  g.setAttribute('aFC', new THREE.BufferAttribute(fCenter, 3));
  g.setAttribute('aFR', new THREE.BufferAttribute(fRad, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  g.setIndex(index);
  g.computeBoundingSphere();
  g.userData.shared = true;
  cache.set(key, g);
  return g;
}
