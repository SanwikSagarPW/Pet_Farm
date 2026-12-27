/**
 * Turns a pet described as soft shapes into one smooth quad mesh (Surface Nets).
 * Plain numbers in, typed arrays out and no three.js, so it runs in a small Web Worker
 * (petBake.worker.ts) and never freezes the page.
 */

export interface BakeBlob {
  ell: boolean;
  bone: number;
  /** World → shape matrix, column-major (ellipsoids). */
  inv: number[];
  a: number[];
  b: number[];
  r: number[];
  center: number[];
  /** Bounding radius. */
  rad: number;
  r1: number;
  r2: number;
  k: number;
  fur: number;
  feather: number;
  color: number[];
}

export interface BakeRegion {
  inv: number[];
  r: number[];
  soft: number;
  color: number[];
}

export interface BakeSpec {
  cell: number;
  bones: number;
  blobs: BakeBlob[];
  paints: BakeRegion[];
  clears: BakeRegion[];
}

export interface BakedMesh {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  furLen: Float32Array;
  feather: Float32Array;
  fCenter: Float32Array;
  fRad: Float32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  index: Uint32Array;
}

function blobDist(bl: BakeBlob, x: number, y: number, z: number) {
  if (bl.ell) {
    const m = bl.inv, r = bl.r;
    const lx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / r[0];
    const ly = (m[1] * x + m[5] * y + m[9] * z + m[13]) / r[1];
    const lz = (m[2] * x + m[6] * y + m[10] * z + m[14]) / r[2];
    const k0 = Math.sqrt(lx * lx + ly * ly + lz * lz);
    const ax = lx / r[0], ay = ly / r[1], az = lz / r[2];
    const k1 = Math.sqrt(ax * ax + ay * ay + az * az);
    return k1 < 1e-9 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
  }
  // Inigo Quilez's rounded cone distance.
  const { a, b, r1, r2 } = bl;
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  const pax = x - a[0], pay = y - a[1], paz = z - a[2];
  const yy = pax * bax + pay * bay + paz * baz, zz = yy - l2;
  const xx = pax * l2 - bax * yy, xy = pay * l2 - bay * yy, xz = paz * l2 - baz * yy;
  const x2 = xx * xx + xy * xy + xz * xz, y2 = yy * yy * l2, z2 = zz * zz * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
  if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
  return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
}

function smin(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

const smoothstep = (x: number, lo: number, hi: number) => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/** Distance from a region's centre, in units of its radii (1 = on its edge). */
function regionQ(g: BakeRegion, x: number, y: number, z: number) {
  const m = g.inv;
  return Math.hypot((m[0] * x + m[4] * y + m[8] * z + m[12]) / g.r[0], (m[1] * x + m[5] * y + m[9] * z + m[13]) / g.r[1], (m[2] * x + m[6] * y + m[10] * z + m[14]) / g.r[2]);
}

// ---- Value noise. Baked into the vertices once, instead of ~70 hashes per pixel per fur layer on the GPU. ----
const fract = (v: number) => v - Math.floor(v);
/** One axis of the lattice hash. The 8 corners of a cell share just two of these per axis. */
const axis = (i: number) => fract(i * 0.3183099 + 0.1) * 17;
const corner3 = (a: number, b: number, c: number) => fract(a * b * c * (a + b + c));
const ease = (t: number) => t * t * (3 - 2 * t);
function noise(x: number, y: number, z: number) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = ease(x - ix), fy = ease(y - iy), fz = ease(z - iz);
  const a0 = axis(ix), a1 = axis(ix + 1), b0 = axis(iy), b1 = axis(iy + 1), c0 = axis(iz), c1 = axis(iz + 1);
  let p = corner3(a0, b0, c0), q = corner3(a0, b1, c0);
  p += (corner3(a1, b0, c0) - p) * fx;
  q += (corner3(a1, b1, c0) - q) * fx;
  const near = p + (q - p) * fy;
  p = corner3(a0, b0, c1);
  q = corner3(a0, b1, c1);
  p += (corner3(a1, b0, c1) - p) * fx;
  q += (corner3(a1, b1, c1) - q) * fx;
  return near + (p + (q - p) * fy - near) * fz;
}
function fbm(x: number, y: number, z: number) {
  let a = 0.5, sum = 0;
  for (let i = 0; i < 4; i++) {
    sum += a * noise(x, y, z);
    x = x * 2.03 + 11.3;
    y = y * 2.03 + 11.3;
    z = z * 2.03 + 11.3;
    a *= 0.5;
  }
  return sum;
}

// The 12 edges of a cell, as flat corner pairs.
const EDGES: number[] = [];
for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) EDGES.push(i, i | bit);

export function bakeMesh({ cell: h, bones, blobs, paints, clears }: BakeSpec): BakedMesh {
  // ---- 1. Sample the blended distance field on a grid (each shape only touches its own box) ----
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const bl of blobs)
    for (let c = 0; c < 3; c++) {
      const m = bl.rad + bl.k + 3 * h;
      lo[c] = Math.min(lo[c], bl.center[c] - m);
      hi[c] = Math.max(hi[c], bl.center[c] + m);
    }
  const [nx, ny, nz] = lo.map((l, c) => Math.ceil((hi[c] - l) / h) + 1);
  const sy = nx, sz = nx * ny;
  const field = new Float32Array(nx * ny * nz).fill(1e3);
  for (const bl of blobs) {
    const m = bl.rad + bl.k + 2 * h;
    const from = (c: number) => Math.max(0, Math.floor((bl.center[c] - m - lo[c]) / h));
    const to = (c: number, n: number) => Math.min(n - 1, Math.ceil((bl.center[c] + m - lo[c]) / h));
    const x0 = from(0), x1 = to(0, nx), y0 = from(1), y1 = to(1, ny), z0 = from(2), z1 = to(2, nz);
    for (let z = z0; z <= z1; z++) {
      const pz = lo[2] + z * h, dz = pz - bl.center[2];
      for (let y = y0; y <= y1; y++) {
        const py = lo[1] + y * h, dy = py - bl.center[1];
        // Only the slice of this row near the shape's bounding sphere. The 1.2 leaves room for the
        // approximate ellipsoid distance, so the mesh is exactly the same as sampling the whole box.
        const half2 = 1.44 * m * m - dy * dy - dz * dz;
        if (half2 < 0) continue;
        const half = Math.sqrt(half2) + h;
        const xa = Math.max(x0, Math.ceil((bl.center[0] - half - lo[0]) / h)), xb = Math.min(x1, Math.floor((bl.center[0] + half - lo[0]) / h));
        for (let x = xa, i = xa + y * sy + z * sz; x <= xb; x++, i++) field[i] = smin(field[i], blobDist(bl, lo[0] + x * h, py, pz), bl.k);
      }
    }
  }

  // ---- 2. One vertex per surface cell, one quad per crossed grid edge (in a single sweep) ----
  const cellVert = new Int32Array(nx * ny * nz).fill(-1);
  const corner = [0, 1, sy, sy + 1, sz, sz + 1, sz + sy, sz + sy + 1];
  const pos: number[] = [];
  const index: number[] = [];
  const d2 = (p: number, q: number) => (pos[p * 3] - pos[q * 3]) ** 2 + (pos[p * 3 + 1] - pos[q * 3 + 1]) ** 2 + (pos[p * 3 + 2] - pos[q * 3 + 2]) ** 2;
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) [b, d] = [d, b];
    // Split along the shorter diagonal for nicer shading.
    if (d2(a, c) <= d2(b, d)) index.push(a, b, c, a, c, d);
    else index.push(a, b, d, b, c, d);
  };
  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++) {
      const row = y * sy + z * sz;
      // Neighbouring cells share a face, so half of each cell's corners are already known.
      let mask = (field[row] < 0 ? 2 : 0) | (field[row + sy] < 0 ? 8 : 0) | (field[row + sz] < 0 ? 32 : 0) | (field[row + sz + sy] < 0 ? 128 : 0);
      for (let x = 0; x < nx - 1; x++) {
        const i = row + x, r = i + 1;
        mask = ((mask >> 1) & 0x55) | (field[r] < 0 ? 2 : 0) | (field[r + sy] < 0 ? 8 : 0) | (field[r + sz] < 0 ? 32 : 0) | (field[r + sz + sy] < 0 ? 128 : 0);
        if (mask === 0 || mask === 255) continue;
        let vx = 0, vy = 0, vz = 0, n = 0;
        for (let k = 0; k < 24; k += 2) {
          const p = EDGES[k], q = EDGES[k + 1];
          const a = field[i + corner[p]], b = field[i + corner[q]];
          if (a < 0 === b < 0) continue;
          const t = a / (a - b);
          vx += (p & 1) + ((q & 1) - (p & 1)) * t;
          vy += ((p >> 1) & 1) + (((q >> 1) & 1) - ((p >> 1) & 1)) * t;
          vz += ((p >> 2) & 1) + (((q >> 2) & 1) - ((p >> 2) & 1)) * t;
          n++;
        }
        cellVert[i] = pos.length / 3;
        pos.push(lo[0] + (x + vx / n) * h, lo[1] + (y + vy / n) * h, lo[2] + (z + vz / n) * h);

        // The cells behind / below / left of this one are done, so their quads can be closed now.
        const inside = (mask & 1) === 1;
        if (y > 0 && z > 0 && inside !== ((mask & 2) !== 0)) quad(cellVert[i], cellVert[i - sy], cellVert[i - sy - sz], cellVert[i - sz], !inside);
        if (x > 0 && z > 0 && inside !== ((mask & 4) !== 0)) quad(cellVert[i], cellVert[i - 1], cellVert[i - 1 - sz], cellVert[i - sz], inside);
        if (x > 0 && y > 0 && inside !== ((mask & 16) !== 0)) quad(cellVert[i], cellVert[i - 1], cellVert[i - 1 - sy], cellVert[i - sy], !inside);
      }
    }

  // ---- 3. Per-vertex attributes ----
  const count = pos.length / 3;
  const out: BakedMesh = {
    position: new Float32Array(pos),
    normal: new Float32Array(count * 3),
    color: new Float32Array(count * 3),
    furLen: new Float32Array(count),
    feather: new Float32Array(count),
    fCenter: new Float32Array(count * 3),
    fRad: new Float32Array(count * 3).fill(1),
    skinIndex: new Uint16Array(count * 4),
    skinWeight: new Float32Array(count * 4),
    index: new Uint32Array(index),
  };
  const e = 0.004;
  const reach = Math.max(...blobs.map((b) => b.k)) + 0.02;
  const near: BakeBlob[] = [];
  const dists = new Float32Array(blobs.length);
  const boneW = new Float32Array(bones);
  const sdf = (x: number, y: number, z: number) => {
    let d = 1e3;
    for (let i = 0; i < near.length; i++) d = smin(d, blobDist(near[i], x, y, z), near[i].k);
    return d;
  };

  for (let v = 0; v < count; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    // Only shapes close enough to blend here can affect the surface.
    near.length = 0;
    for (let i = 0; i < blobs.length; i++) if ((dists[i] = blobDist(blobs[i], x, y, z)) < reach) near.push(blobs[i]);
    let gx = sdf(x + e, y, z) - sdf(x - e, y, z), gy = sdf(x, y + e, z) - sdf(x, y - e, z), gz = sdf(x, y, z + e) - sdf(x, y, z - e);
    const gl = Math.hypot(gx, gy, gz) || 1;
    gx /= gl;
    gy /= gl;
    gz /= gl;
    out.normal[v * 3] = gx;
    out.normal[v * 3 + 1] = gy;
    out.normal[v * 3 + 2] = gz;

    // Colour, fur and feathers follow the nearest shape with a soft hand-over; bones blend more widely so joints bend smoothly.
    let wSum = 0, fur = 0, fea = 0, bestFeather = -1, bestW = -1, r = 0, g = 0, b = 0;
    boneW.fill(0);
    for (let i = 0; i < blobs.length; i++) {
      const bl = blobs[i];
      const d = Math.max(0, dists[i]);
      const w = Math.exp(-d / 0.006);
      wSum += w;
      r += bl.color[0] * w;
      g += bl.color[1] * w;
      b += bl.color[2] * w;
      fur += bl.fur * w;
      fea += bl.feather * w;
      if (bl.feather > 0 && w > bestW) {
        bestW = w;
        bestFeather = i;
      }
      boneW[bl.bone] += Math.exp(-d / 0.02);
    }
    r /= wSum;
    g /= wSum;
    b /= wSum;
    fur /= wSum;
    fea /= wSum;

    for (const reg of paints) {
      const f = 1 - smoothstep(regionQ(reg, x, y, z), 1 - reg.soft, 1);
      r += (reg.color[0] - r) * f;
      g += (reg.color[1] - g) * f;
      b += (reg.color[2] - b) * f;
    }
    for (const reg of clears) fur *= smoothstep(regionQ(reg, x, y, z), 1 - reg.soft, 1);
    // No fur growing out of the soles of the feet.
    if (gy < -0.45 && y < 0.08) fur = 0;

    // Coat variation: big soft patches, mid mottling and a slight warm/cool drift.
    const big = fbm(x * 4.5, y * 4.5, z * 4.5), mid = fbm(x * 14 + 3.1, y * 14 + 3.1, z * 14 + 3.1);
    const tone = (0.86 + 0.28 * big) * (0.94 + 0.12 * mid);
    out.color[v * 3] = r * tone * (0.97 + 0.06 * mid);
    out.color[v * 3 + 1] = g * tone;
    out.color[v * 3 + 2] = b * tone * (0.97 + 0.06 * (1 - big));
    out.furLen[v] = fur;

    if (bestFeather >= 0) {
      const bl = blobs[bestFeather];
      out.fCenter.set(bl.center, v * 3);
      out.fRad.set(bl.ell ? bl.r : [bl.rad, bl.rad, bl.rad], v * 3);
      // In some patches the feathers stand out clearly, in others they melt into soft down.
      // (Stays above 0.5, where the shader stops drawing feathers, so patches have no hard outline.)
      fea *= 0.57 + 0.43 * smoothstep(fbm(x * 9 + 4.3, y * 9 + 4.3, z * 9 + 4.3) + 0.25 * noise(x * 26, y * 26, z * 26), 0.5, 0.62);
    }
    out.feather[v] = fea;

    // The four strongest bones
    let total = 0;
    for (let j = 0; j < 4 && j < bones; j++) {
      let top = 0;
      for (let i = 1; i < bones; i++) if (boneW[i] > boneW[top]) top = i;
      out.skinIndex[v * 4 + j] = top;
      out.skinWeight[v * 4 + j] = boneW[top];
      total += boneW[top];
      boneW[top] = -1;
    }
    for (let j = 0; j < 4; j++) out.skinWeight[v * 4 + j] /= total;
  }
  return out;
}

/** A baked mesh in the smallest formats that still look the same: 40 bytes per point instead of 92 (64 with feathers). */
export interface PackedMesh {
  position: Float32Array;
  /** 16-bit, 4 per point (the last is padding, so every point starts on a 4-byte boundary). */
  normal: Int16Array;
  /** 16-bit RGBA, where the highest value means COLOR_RANGE (coat colours can be a little brighter than 1). */
  color: Uint16Array;
  furLen: Float32Array;
  skinIndex: Uint8Array;
  skinWeight: Uint8Array;
  /** Only for feathered pets. */
  feather: Float32Array | null;
  fCenter: Float32Array | null;
  fRad: Float32Array | null;
  /** Triangles that can grow fur come first. */
  index: Uint16Array | Uint32Array;
  /** How many of the numbers in `index` belong to those. */
  furry: number;
}

/** Below this length the fur shader draws nothing. */
export const BALD = 0.06;

/**
 * Sorts the triangles: furry ones first, bare skin (nose, eyes, soles) last. The fur then draws only the
 * first part of the same list, instead of throwing the bare ones away again in every layer.
 */
function furFirst(index: Uint32Array, furLen: Float32Array) {
  const sorted = new Uint32Array(index.length);
  let front = 0, back = index.length;
  for (let i = 0; i < index.length; i += 3) {
    const t = index.subarray(i, i + 3);
    if (t.some((v) => furLen[v] >= BALD)) {
      sorted.set(t, front);
      front += 3;
    } else sorted.set(t, (back -= 3));
  }
  return { sorted, furry: front };
}

/** Brightest coat colour that can be stored. The pet materials multiply by it again. */
export const COLOR_RANGE = 1.25;

export function packMesh(m: BakedMesh): PackedMesh {
  const n = m.furLen.length;
  const normal = new Int16Array(n * 4), color = new Uint16Array(n * 4), skinWeight = new Uint8Array(n * 4);
  for (let v = 0; v < n; v++) {
    for (let c = 0; c < 3; c++) {
      normal[v * 4 + c] = Math.round(m.normal[v * 3 + c] * 32767);
      color[v * 4 + c] = Math.min(65535, Math.round((m.color[v * 3 + c] / COLOR_RANGE) * 65535));
    }
    color[v * 4 + 3] = 65535;
    // The four weights must still add up to exactly 1, so the strongest bone takes the rounding.
    let rest = 255;
    for (let j = 1; j < 4; j++) rest -= skinWeight[v * 4 + j] = Math.round(m.skinWeight[v * 4 + j] * 255);
    skinWeight[v * 4] = rest;
  }
  const feathered = m.feather.some((f) => f > 0);
  const { sorted, furry } = furFirst(m.index, m.furLen);
  return {
    position: m.position,
    normal,
    color,
    furLen: m.furLen,
    skinIndex: new Uint8Array(m.skinIndex),
    skinWeight,
    feather: feathered ? m.feather : null,
    fCenter: feathered ? m.fCenter : null,
    fRad: feathered ? m.fRad : null,
    index: n < 65536 ? new Uint16Array(sorted) : sorted,
    furry,
  };
}
