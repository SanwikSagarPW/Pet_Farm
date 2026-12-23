/**
 * Pure hand-shape recognition from the 21 hand landmarks (no DOM, easy to test).
 * With 3D world landmarks (metres) it measures how much each finger bends at its joints,
 * which works at any hand angle or tilt. Without them it falls back to 2D distances.
 */
export type HandShape = 'none' | 'open' | 'point' | 'fist' | 'thumbsUp' | 'peace' | 'pinch';

export type P = { x: number; y: number };
export type P3 = { x: number; y: number; z: number };
export const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
export const dist3 = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// Landmark chains (knuckle → tip) for index, middle, ring and pinky.
const FINGERS = [
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
];

function angle(a: P3, b: P3, c: P3) {
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
  const vx = c.x - b.x, vy = c.y - b.y, vz = c.z - b.z;
  const d = Math.hypot(ux, uy, uz) * Math.hypot(vx, vy, vz);
  return d > 0 ? Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy + uz * vz) / d))) : 0;
}

/** Total bend of a finger in radians (0 = dead straight, ~3 = fully curled). */
export function fingerBend(w: P3[], f: number) {
  const [m, p, d, t] = FINGERS[f];
  return angle(w[m], w[p], w[d]) + angle(w[p], w[d], w[t]);
}

/** Thumb–index tip gap relative to the palm length (small = pinching). 3D, so it doesn't change when the hand tilts. */
export function pinchRatio(w: P3[]) {
  return dist3(w[4], w[8]) / Math.max(1e-4, dist3(w[0], w[9]));
}

// Require two different camera samples, not two renders of a single detection.
export class PinchLatch {
  closed = false;
  pending = false;
  private waitForOpen = false;

  cancel() {
    if (this.closed) this.waitForOpen = true;
    this.closed = this.pending = false;
  }

  sample(ratio: number, curled: boolean) {
    const open = ratio > 0.46 && !curled;
    if (open) this.waitForOpen = false;
    const change = this.closed ? open : ratio < 0.28 && !curled && !this.waitForOpen;
    if (change && this.pending) {
      this.closed = !this.closed;
      this.pending = false;
    } else this.pending = change;
    return this.closed;
  }
}

/** Leave room for the rest of the hand inside the camera, especially below the basket. */
export function reachEdge(value: number, length: number, margin: number) {
  const inset = Math.min(length * 0.2, margin);
  return Math.max(1, Math.min(length - 2, (value - inset) * length / (length - 2 * inset)));
}

/** Recognise a static hand shape. `pts` are screen points (for "up"), `world` optional 3D landmarks. */
export function classifyHand(pts: P[], size: number, world?: P3[] | null): Exclude<HandShape, 'pinch'> {
  let ext: boolean[];
  let thumbOut: boolean;
  if (world && world.length === 21) {
    // Straight under ~55° of total bend; anything else counts as folded.
    ext = [0, 1, 2, 3].map((f) => fingerBend(world, f) < 0.95);
    const palm = dist3(world[0], world[9]);
    thumbOut = dist3(world[4], world[5]) > palm * 0.55 && angle(world[2], world[3], world[4]) < 0.7;
  } else {
    const w = pts[0];
    // A finger is straight when its tip is clearly further from the wrist than its middle joint.
    ext = [[8, 6], [12, 10], [16, 14], [20, 18]].map(([tip, pip]) => dist(pts[tip], w) > dist(pts[pip], w) * 1.12);
    thumbOut = dist(pts[4], pts[9]) > size * 0.8 && dist(pts[4], pts[5]) > size * 0.45;
  }
  const [index, middle, ring, pinky] = ext;
  const fingers = ext.filter(Boolean).length;
  if (fingers >= 4 || (fingers === 3 && thumbOut)) return 'open';
  if (index && middle && !ring && !pinky && dist(pts[8], pts[12]) > size * 0.16) return 'peace';
  if (index && !middle && !ring && !pinky) return 'point';
  if (fingers === 0 && thumbOut && pts[4].y < pts[5].y - size * 0.25) return 'thumbsUp';
  return fingers === 0 ? 'fist' : 'none';
}