/**
 * Multi-point floor tracking for phones without WebXR (pure maths, runs in floor.worker.ts).
 *
 * The motion sensors say where the phone points, but not where it is. Here up to 40 small patches of
 * floor are followed through the camera picture. Each one is a fixed spot on the floor, so together
 * they tell where the phone must be. Points that disagree (hands, feet, furniture) are ignored.
 *
 * World: the floor is y = 0, the camera looks down its own -z. Distances are in metres, scaled by the
 * phone height the tracker starts with.
 */

/** Follows this many points at most, spread over a grid so they don't all sit in one corner. */
export const MAX_FLOOR_POINTS = 40;
const LEVELS = 3;
/** Patches are 7 x 7 pixels; slopes need one more pixel all around. */
const R = 3;
const SIDE = 2 * R + 1;
const AREA = SIDE * SIDE;
const RIM = SIDE + 2;
const MARGIN = R + 2;
/** Floor further away than this (in phone heights) is too flat in the picture to measure. */
const REACH = 2.6;
/** Points further off than this (pixels) don't move with the floor. */
const OFF = 2;
const MIN_AGREE = 6;
/** Pictures without an answer before starting again with new points. */
const MAX_MISSES = 6;
/** Least brightness slope in every direction for a patch worth following. */
const MIN_TEXTURE = 2.5;
/** Compare with the same older picture until the view has moved this far (pixels): standing still can't drift. */
const RENEW = 8;
/** Angle a typical phone's main camera sees along the long side of its video (as in motion.ts). */
const TAN_HALF = Math.tan((31 * Math.PI) / 180);

/** Views of the floor remembered, to find the way back after tracking was lost. */
const MAX_VIEWS = 6;
/** Patches only look alike when the phone is turned about the same way (cosine of half of 20 degrees). */
const ALIKE = Math.cos((10 * Math.PI) / 180);

type Quat = ArrayLike<number>;
/** left, top, right, bottom in 0..1: parts of the picture that are not floor. */
export type Hole = [number, number, number, number];

interface Layer {
  w: number;
  h: number;
  d: Float32Array;
}

/** A picture of the floor from a known place, with the points in it. */
interface View {
  picture: Layer[];
  from: Float32Array;
  spots: Float32Array;
  count: number;
  q: number[];
  x: number;
  y: number;
  z: number;
}

const pyramid = (w: number, h: number): Layer[] =>
  Array.from({ length: LEVELS }, (_, l) => ({ w: w >> l, h: h >> l, d: new Float32Array((w >> l) * (h >> l)) }));

function sample({ w, h, d }: Layer, x: number, y: number) {
  x = x < 0 ? 0 : x > w - 1.001 ? w - 1.001 : x;
  y = y < 0 ? 0 : y > h - 1.001 ? h - 1.001 : y;
  const i = x | 0, j = y | 0, a = x - i, b = y - j, k = j * w + i;
  return (d[k] * (1 - a) + d[k + 1] * a) * (1 - b) + (d[k + w] * (1 - a) + d[k + w + 1] * a) * b;
}

/** 1 = both point the same way, less the more they differ. */
const likeness = (a: Quat, b: Quat) => Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);

export class FloorTracker {
  /** Where the phone is. */
  x = 0;
  z = 0;
  /** Speed in metres per second. */
  vx = 0;
  vy = 0;
  vz = 0;
  /** How many points agreed on the last picture (0 = lost, the position is held). */
  agreed = 0;
  count = 0;
  /** The spots on the floor being followed: x0, z0, x1, z1… (the first `count` pairs are valid). */
  readonly spots = new Float32Array(MAX_FLOOR_POINTS * 2);

  private readonly f: number;
  private readonly cx: number;
  private readonly cy: number;
  private ref: Layer[];
  private cur: Layer[];
  /** Each point in the reference picture, and in the newest one. */
  private readonly from = new Float32Array(MAX_FLOOR_POINTS * 2);
  private readonly to = new Float32Array(MAX_FLOOR_POINTS * 2);
  private readonly strikes = new Uint8Array(MAX_FLOOR_POINTS);
  /** The points as they were before this picture, in case it can't be used. */
  private readonly saved = { from: new Float32Array(MAX_FLOOR_POINTS * 2), spots: new Float32Array(MAX_FLOOR_POINTS * 2), to: new Float32Array(MAX_FLOOR_POINTS * 2), strikes: new Uint8Array(MAX_FLOOR_POINTS) };
  private readonly ex = new Float32Array(MAX_FLOOR_POINTS);
  private readonly ez = new Float32Array(MAX_FLOOR_POINTS);
  private readonly weight = new Float32Array(MAX_FLOOR_POINTS);
  private readonly off = new Float32Array(MAX_FLOOR_POINTS);
  private at = NaN;
  private misses = 0;
  /** Tracking started again after a gap: the place is a guess until a remembered view is recognised. */
  private unsure = false;
  private readonly views: View[] = [];
  private nextView = 0;
  private sinceSeed = 0;

  private readonly rim = new Float32Array(RIM * RIM);
  private readonly t = new Float32Array(AREA);
  private readonly gx = new Float32Array(AREA);
  private readonly gy = new Float32Array(AREA);
  private readonly hit = { x: 0, y: 0 };
  private readonly ray = { x: 0, y: 0, z: 0 };

  /** `w`, `h` = picture size in pixels, `y` = phone height above the floor. */
  constructor(readonly w: number, readonly h: number, public y: number) {
    this.f = Math.max(w, h) / 2 / TAN_HALF;
    this.cx = (w - 1) / 2;
    this.cy = (h - 1) / 2;
    this.ref = pyramid(w, h);
    this.cur = pyramid(w, h);
  }

  /** `rgba` = the picture, `q` = where the phone pointed when it was taken (x, y, z, w), `at` = when (ms). */
  track(rgba: ArrayLike<number>, q: Quat, at: number, holes: readonly Hole[] = []) {
    this.load(rgba);
    if (Number.isNaN(this.at)) {
      this.at = at;
      return this.renew(q, holes);
    }
    // Since the last picture that worked, so a short blur or stall is bridged.
    const dt = Math.min(0.5, Math.max(0.005, (at - this.at) / 1000));
    const known = this.count;
    this.saved.from.set(this.from);
    this.saved.spots.set(this.spots);
    this.saved.strikes.set(this.strikes);
    this.follow(q, dt, holes);
    let ok = this.solve(q, dt);
    if (!ok && known >= MIN_AGREE) {
      // A jump: see how far the whole picture shifted, and look for the points there.
      this.restore(known);
      this.shift();
      this.follow(q, dt, holes, this.hit.x, this.hit.y);
      ok = this.solve(q, dt);
    }
    if (ok) {
      this.misses = 0;
      this.at = at;
    } else {
      // Hold still rather than guess. After a moment, start again from the floor in view now.
      this.agreed = 0;
      this.vx = this.vy = this.vz = 0;
      if (known >= MIN_AGREE && ++this.misses < MAX_MISSES) return this.restore(known);
      this.count = this.misses = 0;
      this.at = at;
      this.unsure = true;
    }
    if (this.unsure) this.recall(q);
    this.sinceSeed++;
    let moved = 0;
    for (let i = 0; i < this.count * 2; i += 2) moved += Math.hypot(this.to[i] - this.from[i], this.to[i + 1] - this.from[i + 1]);
    if (!this.count || moved / this.count > RENEW || (this.count < MAX_FLOOR_POINTS / 2 && this.sinceSeed >= 5)) this.renew(q, holes);
  }

  /** Grey picture plus two half-size copies, so big movements are found in the small ones first. */
  private load(rgba: ArrayLike<number>) {
    const g = this.cur[0].d;
    for (let i = 0, k = 0; i < g.length; i++, k += 4) g[i] = (rgba[k] + 2 * rgba[k + 1] + rgba[k + 2]) / 4;
    for (let l = 1; l < LEVELS; l++) {
      const a = this.cur[l - 1], b = this.cur[l];
      for (let y = 0, i = 0; y < b.h; y++)
        for (let x = 0, k = y * 2 * a.w; x < b.w; x++, i++, k += 2) b.d[i] = (a.d[k] + a.d[k + 1] + a.d[k + a.w] + a.d[k + a.w + 1]) / 4;
    }
  }

  private restore(count: number) {
    this.from.set(this.saved.from);
    this.spots.set(this.saved.spots);
    this.strikes.set(this.saved.strikes);
    this.count = count;
  }

  /** Tries to recognise one of the remembered views (one per picture, to stay light), and goes back to its exact place. */
  private recall(q: Quat) {
    const { views } = this;
    let view: View | undefined;
    for (let i = 0; i < views.length && !view; i++) {
      const v = views[this.nextView++ % views.length];
      if (likeness(v.q, q) > ALIKE) view = v;
    }
    if (!view) return;
    const { x, y, z, count, ref } = this;
    this.saved.from.set(this.from);
    this.saved.spots.set(this.spots);
    this.saved.strikes.set(this.strikes);
    this.saved.to.set(this.to);
    this.ref = view.picture;
    this.from.set(view.from);
    this.spots.set(view.spots);
    this.strikes.fill(0);
    this.count = view.count;
    ({ x: this.x, y: this.y, z: this.z } = view);
    this.shift();
    this.follow(q, 0, [], this.hit.x, this.hit.y);
    // Stricter than following: a wrong match would move the pet.
    const found = this.solve(q, 0.2, Math.max(10, view.count * 0.5));
    this.ref = ref;
    if (found) {
      view.picture.forEach((l, i) => ref[i].d.set(l.d));
      this.vx = this.vy = this.vz = 0;
      this.unsure = false;
      return;
    }
    this.x = x;
    this.y = y;
    this.z = z;
    this.restore(count);
    this.to.set(this.saved.to);
  }

  /** Remembers the reference picture, when it shows something new. */
  private remember(q: Quat) {
    const { views, x, y, z, count } = this;
    if (this.unsure || count < 15) return;
    if (views.some((v) => Math.hypot(v.x - x, v.y - y, v.z - z) < 0.2 * y && likeness(v.q, q) > ALIKE)) return;
    // The first view is where the game started, which is where a child comes back to: that one stays.
    const old = views.length >= MAX_VIEWS ? views.splice(1, 1)[0] : null;
    const picture = old?.picture ?? pyramid(this.w, this.h);
    picture.forEach((l, i) => l.d.set(this.ref[i].d));
    views.push({ picture, from: this.from.slice(), spots: this.spots.slice(), count, q: Array.from(q), x, y, z });
  }

  /** How far the smallest picture shifted against the reference as a whole, in full-size pixels (in `hit`). */
  private shift() {
    const { w, h, d: a } = this.ref[LEVELS - 1], b = this.cur[LEVELS - 1].d;
    const reach = Math.min(w, h) >> 1;
    let best = Infinity;
    for (let sy = -reach; sy <= reach; sy++)
      for (let sx = -reach; sx <= reach; sx++) {
        let n = 0, sum = 0, sq = 0;
        for (let y = Math.max(0, -sy); y < Math.min(h, h - sy); y += 2)
          for (let x = Math.max(0, -sx); x < Math.min(w, w - sx); x += 2) {
            const e = b[(y + sy) * w + x + sx] - a[y * w + x];
            sum += e;
            sq += e * e;
            n++;
          }
        const cost = sq / n - (sum / n) ** 2;
        if (cost >= best) continue;
        best = cost;
        this.hit.x = sx << (LEVELS - 1);
        this.hit.y = sy << (LEVELS - 1);
      }
  }

  /** Direction of a pixel, scaled to go down by exactly 1. False when it doesn't meet the floor nearby. */
  private look(u: number, v: number, q: Quat) {
    this.turn((u - this.cx) / this.f, (this.cy - v) / this.f, -1, q[0], q[1], q[2], q[3]);
    const r = this.ray;
    if (r.y > -0.05) return false;
    r.x /= -r.y;
    r.z /= -r.y;
    return r.x * r.x + r.z * r.z < REACH * REACH;
  }

  private turn(x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number) {
    const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
    this.ray.x = x + qw * tx + qy * tz - qz * ty;
    this.ray.y = y + qw * ty + qz * tx - qx * tz;
    this.ray.z = z + qw * tz + qx * ty - qy * tx;
  }

  /** Finds every known point in the new picture, starting from where the sensors and its speed put it. */
  private follow(q: Quat, dt: number, holes: readonly Hole[], shiftX = NaN, shiftY = NaN) {
    const { from, to, spots, strikes, hit } = this;
    const px = this.x + this.vx * dt, py = this.y + this.vy * dt, pz = this.z + this.vz * dt;
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      this.turn(spots[i * 2] - px, -py, spots[i * 2 + 1] - pz, -q[0], -q[1], -q[2], q[3]);
      const r = this.ray;
      if (r.z > -0.05) continue;
      const jumped = !Number.isNaN(shiftX);
      const u = jumped ? from[i * 2] + shiftX : this.cx + (this.f * r.x) / -r.z;
      const v = jumped ? from[i * 2 + 1] + shiftY : this.cy - (this.f * r.y) / -r.z;
      if (!this.inside(u, v) || !this.match(from[i * 2], from[i * 2 + 1], u, v)) continue;
      if (!this.inside(hit.x, hit.y) || this.inHole(hit.x, hit.y, holes)) continue;
      from[n * 2] = from[i * 2];
      from[n * 2 + 1] = from[i * 2 + 1];
      spots[n * 2] = spots[i * 2];
      spots[n * 2 + 1] = spots[i * 2 + 1];
      to[n * 2] = hit.x;
      to[n * 2 + 1] = hit.y;
      strikes[n++] = strikes[i];
    }
    this.count = n;
  }

  private inside(u: number, v: number) {
    return u >= MARGIN && v >= MARGIN && u < this.w - MARGIN && v < this.h - MARGIN;
  }

  private inHole(u: number, v: number, holes: readonly Hole[]) {
    const x = u / this.w, y = v / this.h;
    return holes.some((b) => x > b[0] && y > b[1] && x < b[2] && y < b[3]);
  }

  /** Lucas-Kanade: slides the patch from the reference picture until it fits the new one. */
  private match(fu: number, fv: number, u: number, v: number) {
    const { rim, t, gx, gy, hit } = this;
    const su = u, sv = v;
    for (let l = LEVELS - 1; l >= 0; l--) {
      const s = 1 << l, A = this.ref[l], B = this.cur[l];
      const ax = (fu + 0.5) / s - 0.5, ay = (fv + 0.5) / s - 0.5;
      for (let j = 0, k = 0; j < RIM; j++) for (let i = 0; i < RIM; i++, k++) rim[k] = sample(A, ax + i - R - 1, ay + j - R - 1);
      let mx = 0, my = 0, mt = 0;
      for (let j = 0, k = 0; j < SIDE; j++)
        for (let i = 0; i < SIDE; i++, k++) {
          const c = (j + 1) * RIM + i + 1;
          mt += t[k] = rim[c];
          mx += gx[k] = (rim[c + 1] - rim[c - 1]) / 2;
          my += gy[k] = (rim[c + RIM] - rim[c - RIM]) / 2;
        }
      mx /= AREA;
      my /= AREA;
      mt /= AREA;
      // Without the averages, the camera adjusting its brightness doesn't look like a movement.
      let xx = 0, xy = 0, yy = 0, tt = 0;
      for (let k = 0; k < AREA; k++) {
        gx[k] -= mx;
        gy[k] -= my;
        t[k] -= mt;
        xx += gx[k] * gx[k];
        xy += gx[k] * gy[k];
        yy += gy[k] * gy[k];
        tt += t[k] * t[k];
      }
      const det = xx * yy - xy * xy;
      if (det < 1e-3 * (xx + yy) * (xx + yy) || xx + yy < AREA) {
        if (l) continue;
        return false;
      }
      let bx = (u + 0.5) / s - 0.5, by = (v + 0.5) / s - 0.5;
      for (let step = 0; step < 8; step++) {
        let ex = 0, ey = 0;
        for (let j = -R, k = 0; j <= R; j++)
          for (let i = -R; i <= R; i++, k++) {
            const e = t[k] - sample(B, bx + i, by + j);
            ex += e * gx[k];
            ey += e * gy[k];
          }
        const dx = (yy * ex - xy * ey) / det, dy = (xx * ey - xy * ex) / det;
        bx += dx;
        by += dy;
        if (dx * dx + dy * dy < 4e-4) break;
      }
      u = (bx + 0.5) * s - 0.5;
      v = (by + 0.5) * s - 0.5;
      if (!(Math.abs(u - su) < 24 && Math.abs(v - sv) < 24)) return false;
      if (l) continue;
      // Does it really look the same there?
      let sum = 0, sq = 0, both = 0;
      for (let j = -R, k = 0; j <= R; j++)
        for (let i = -R; i <= R; i++, k++) {
          const c = sample(B, bx + i, by + j);
          sum += c;
          sq += c * c;
          both += c * t[k];
        }
      if (both < 0.75 * Math.sqrt(tt * Math.max(1e-6, sq - (sum * sum) / AREA))) return false;
    }
    hit.x = u;
    hit.y = v;
    return true;
  }

  /**
   * A spot P seen in direction e (which goes down by 1) means P = position + height * e. With many
   * spots that is a straight-line fit for the position and height, repeated with less say for the
   * points that don't fit.
   */
  private solve(q: Quat, dt: number, least = MIN_AGREE) {
    const { spots, to, ex, ez, weight, off, strikes } = this;
    const n = this.count;
    if (n < MIN_AGREE) return false;
    for (let i = 0; i < n; i++) {
      const ok = this.look(to[i * 2], to[i * 2 + 1], q);
      ex[i] = this.ray.x;
      ez[i] = this.ray.z;
      // A pixel covers more floor the further away it is.
      weight[i] = ok ? 1 / (1 + ex[i] * ex[i] + ez[i] * ez[i]) : 0;
    }
    // The middle value is right even when almost half of the points are not on the floor.
    let y = this.y;
    let x = this.middle((i) => spots[i * 2] - y * ex[i]), z = this.middle((i) => spots[i * 2 + 1] - y * ez[i]);
    let good = 0;
    for (let round = 0; round < 5; round++) {
      let sw = 0, mx = 0, mz = 0, X = 0, Z = 0;
      good = 0;
      for (let i = 0; i < n; i++) {
        off[i] = weight[i] ? (Math.hypot(spots[i * 2] - x - y * ex[i], spots[i * 2 + 1] - z - y * ez[i]) * this.f * weight[i]) / y : Infinity;
        if (off[i] < OFF) good++;
        const w = this.say(i);
        sw += w;
        mx += w * ex[i];
        mz += w * ez[i];
        X += w * spots[i * 2];
        Z += w * spots[i * 2 + 1];
      }
      if (!(sw > 0)) return false;
      mx /= sw;
      mz /= sw;
      X /= sw;
      Z /= sw;
      let same = 0, spread = 0;
      for (let i = 0; i < n; i++) {
        const w = this.say(i) / sw, a = ex[i] - mx, b = ez[i] - mz;
        same += w * (a * (spots[i * 2] - X) + b * (spots[i * 2 + 1] - Z));
        spread += w * (a * a + b * b);
      }
      // Points close together say little about the height: then it stays as it was.
      y = (same + 0.004 * this.y) / (spread + 0.004);
      x = X - y * mx;
      z = Z - y * mz;
    }
    const jump = Math.hypot(x - this.x, y - this.y, z - this.z);
    if (good < least || good < n * 0.4 || !(y > 0.1 && y < 3) || jump > 0.08 + 3 * dt) return false;

    const k = 1 - Math.exp(-dt * 12);
    this.vx += ((x - this.x) / dt - this.vx) * k;
    this.vy += ((y - this.y) / dt - this.vy) * k;
    this.vz += ((z - this.z) / dt - this.vz) * k;
    this.x = x;
    this.y = y;
    this.z = z;
    this.agreed = good;
    let m = 0;
    for (let i = 0; i < n; i++) {
      strikes[i] = off[i] < OFF ? 0 : strikes[i] + 1;
      if (strikes[i] >= 3) continue;
      for (const a of [spots, to, this.from]) {
        a[m * 2] = a[i * 2];
        a[m * 2 + 1] = a[i * 2 + 1];
      }
      strikes[m++] = strikes[i];
    }
    this.count = m;
    return true;
  }

  private say(i: number) {
    const w = this.weight[i], o = this.off[i];
    return o < OFF * 3 ? (w * w) / (1 + o * o) ** 2 : 0;
  }

  private readonly list: number[] = [];
  private middle(value: (i: number) => number) {
    const { list } = this;
    list.length = 0;
    for (let i = 0; i < this.count; i++) if (this.weight[i]) list.push(value(i));
    list.sort((a, b) => a - b);
    return list[list.length >> 1] ?? NaN;
  }

  /** Makes the newest picture the reference, and looks for new points where there are none. */
  private renew(q: Quat, holes: readonly Hole[]) {
    this.from.set(this.to);
    [this.ref, this.cur] = [this.cur, this.ref];
    this.sinceSeed = 0;
    const { w, h, from, to, spots } = this;
    const { d } = this.ref[0];
    const cell = Math.max(w, h) / 8;
    const taken = new Set<number>();
    for (let i = 0; i < this.count; i++) taken.add(((to[i * 2 + 1] / cell) | 0) * 16 + ((to[i * 2] / cell) | 0));
    for (let j = 0; j * cell < h; j++)
      for (let i = 0; i * cell < w && this.count < MAX_FLOOR_POINTS; i++) {
        if (taken.has(j * 16 + i)) continue;
        let best = MIN_TEXTURE, bu = -1, bv = -1;
        const right = Math.min(w - MARGIN - 1, (i + 1) * cell), bottom = Math.min(h - MARGIN - 1, (j + 1) * cell);
        for (let v = Math.max(MARGIN, Math.ceil(j * cell)); v < bottom; v += 3)
          for (let u = Math.max(MARGIN, Math.ceil(i * cell)); u < right; u += 3) {
            let xx = 0, xy = 0, yy = 0;
            for (let b = -2; b <= 2; b++)
              for (let a = -2, k = (v + b) * w + u - 2; a <= 2; a++, k++) {
                const gx = d[k + 1] - d[k - 1], gy = d[k + w] - d[k - w];
                xx += gx * gx;
                xy += gx * gy;
                yy += gy * gy;
              }
            const texture = (xx + yy - Math.sqrt((xx - yy) ** 2 + 4 * xy * xy)) / 200;
            if (texture > best) {
              best = texture;
              bu = u;
              bv = v;
            }
          }
        if (bu < 0 || this.inHole(bu, bv, holes) || !this.look(bu, bv, q)) continue;
        const n = this.count++;
        from[n * 2] = to[n * 2] = bu;
        from[n * 2 + 1] = to[n * 2 + 1] = bv;
        spots[n * 2] = this.x + this.y * this.ray.x;
        spots[n * 2 + 1] = this.z + this.y * this.ray.z;
        this.strikes[n] = 0;
      }
    this.remember(q);
  }
}
