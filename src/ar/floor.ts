/**
 * Finds a steady floor (or table) from the points several AR rays hit. Pure maths, easy to test.
 * Everything is timed in seconds, so it behaves the same on 30 and 60 fps phones.
 */
export interface FloorPoint {
  x: number;
  y: number;
  z: number;
}

/** Points further than this from the middle height (m) belong to something else. */
const TOLERANCE = 0.04;
/** A height change bigger than this (m) is another surface: go there at once instead of sliding. */
const STEP = 0.1;

/**
 * The place most of several measurements agree on: `out` gets the average of those near the middle one.
 * `fits[i]` tells which ones counted. Returns how many did.
 */
export function agree(points: readonly FloorPoint[], n: number, out: FloorPoint, fits: boolean[]) {
  const middle = (k: 'x' | 'y' | 'z') => points.slice(0, n).map((p) => p[k]).sort((a, b) => a - b)[(n - 1) >> 1];
  const x = middle('x'), y = middle('y'), z = middle('z');
  const far = points.slice(0, n).map((p) => Math.hypot(p.x - x, p.y - y, p.z - z));
  const limit = Math.max(TOLERANCE, Math.min(...far) + 1e-6);
  let count = 0, sx = 0, sy = 0, sz = 0;
  for (let i = 0; i < n; i++) {
    if (!(fits[i] = far[i] <= limit)) continue;
    count++;
    sx += points[i].x;
    sy += points[i].y;
    sz += points[i].z;
  }
  if (count) Object.assign(out, { x: sx / count, y: sy / count, z: sz / count });
  return count;
}

export class FloorFinder {
  /** Where the pet would go. */
  readonly spot: FloorPoint = { x: 0, y: 0, z: 0 };
  hasSpot = false;
  /** Enough rays have agreed for long enough. */
  found = false;
  /** Indexes of the points that agree with each other (the first `count` are valid). */
  readonly inliers: number[] = [];
  count = 0;
  /** Height the rays see right now, NaN when they don't agree. */
  seenY = NaN;
  private agreed = 0;
  private readonly heights: number[] = [];

  /** `center` = index of the point under the middle of the screen (-1 = that ray hit nothing); `rays` = how many rays there are. */
  update(points: readonly FloorPoint[], n: number, center: number, rays: number, dt: number) {
    this.count = 0;
    this.seenY = NaN;
    let x = 0, y = 0, z = 0, centerOk = false;
    if (n) {
      this.heights.length = 0;
      for (let i = 0; i < n; i++) this.heights.push(points[i].y);
      this.heights.sort((a, b) => a - b);
      const middle = this.heights[n >> 1];
      for (let i = 0; i < n; i++) {
        const p = points[i];
        if (Math.abs(p.y - middle) > TOLERANCE) continue;
        x += p.x;
        y += p.y;
        z += p.z;
        centerOk ||= i === center;
        this.inliers[this.count++] = i;
      }
      x /= this.count;
      y /= this.count;
      z /= this.count;
    }
    const good = this.count >= Math.min(3, Math.max(1, rays));
    this.agreed = good ? Math.min(0.5, this.agreed + dt) : Math.max(0, this.agreed - dt * 2);
    this.found = this.agreed >= 0.1;
    if (!good) return;
    this.seenY = y;
    const tx = centerOk ? points[center].x : x, tz = centerOk ? points[center].z : z;
    const s = this.spot;
    if (!this.hasSpot || Math.abs(y - s.y) > STEP) {
      s.x = tx;
      s.y = y;
      s.z = tz;
      this.hasSpot = true;
      return;
    }
    const k = 1 - Math.exp(-dt * 12);
    s.x += (tx - s.x) * k;
    s.z += (tz - s.z) * k;
    s.y += (y - s.y) * (1 - Math.exp(-dt * 6));
  }

  /** Keeps a placed pet on its floor without an anchor. Other surfaces (a table in view) are ignored. */
  settle(height: number, dt: number) {
    return Math.abs(this.seenY - height) < STEP ? height + (this.seenY - height) * (1 - Math.exp(-dt * 1.8)) : height;
  }

  reset() {
    this.hasSpot = this.found = false;
    this.agreed = this.count = 0;
    this.seenY = NaN;
  }
}
