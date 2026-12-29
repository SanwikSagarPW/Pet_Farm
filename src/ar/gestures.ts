/**
 * Pure hand-shape recognition from the 21 hand landmarks (no DOM, easy to test).
 * With 3D world landmarks (metres) it measures how far each fingertip reaches from the wrist,
 * which works at any hand angle or tilt. Without them it falls back to 2D distances.
 * The limits were measured by running the hand model on about 1000 labelled photos (HaGRID).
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

/** Distance from a point to the line between two others. */
function toSegment(p: P, a: P, b: P) {
  const x = b.x - a.x, y = b.y - a.y;
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * x + (p.y - a.y) * y) / Math.max(1e-9, x * x + y * y)));
  return Math.hypot(p.x - a.x - x * t, p.y - a.y - y * t);
}

/** Small hands pinch with the finger pads or cross the tips: still a pinch, though the two tips are apart. */
const PAD = 0.1;

/** How many picture units one metre of this hand takes up. Uses all 21 points, so it holds at any angle of the hand. */
export function handScale(pts: P[], w: P3[]) {
  let px = 0, py = 0, wx = 0, wy = 0;
  for (let i = 0; i < 21; i++) {
    px += pts[i].x / 21;
    py += pts[i].y / 21;
    wx += w[i].x / 21;
    wy += w[i].y / 21;
  }
  let seen = 0, real = 0;
  for (let i = 0; i < 21; i++) {
    seen += (pts[i].x - px) ** 2 + (pts[i].y - py) ** 2;
    real += (w[i].x - wx) ** 2 + (w[i].y - wy) ** 2;
  }
  return Math.sqrt(seen / Math.max(1e-9, real));
}

/** Half the thickness of a finger in the picture. With 3D points a hand seen from the side keeps its thick fingers. */
export function fingerRadius(pts: P[], w: P3[] | null) {
  return w ? handScale(pts, w) * Math.max(dist3(w[5], w[17]) * 0.135, dist3(w[0], w[9]) * 0.085) : Math.max(dist(pts[5], pts[17]) * 0.135, dist(pts[0], pts[9]) * 0.085);
}

/**
 * Thumb–index gap relative to the palm length: about 0.13 when the tips touch, 0.35 for a relaxed hand, 0.6+ for a flat one.
 * The picture shows touching fingertips far more reliably than the model's guess of their depth, so it is measured
 * there and scaled by the 3D hand (tilting the hand doesn't change it). The 3D gap only steps in when it is clearly
 * wide: fingers opened towards or away from the camera look closed in the picture.
 * The last joints count too (tip against the other finger's pad), so one badly placed tip doesn't hide a pinch.
 */
export function pinchGap(pts: P[], w: P3[]) {
  const palm = Math.max(1e-6, handScale(pts, w) * dist3(w[0], w[9]));
  const pads = Math.min(toSegment(pts[4], pts[7], pts[8]), toSegment(pts[8], pts[3], pts[4]));
  const flat = Math.min(dist(pts[4], pts[8]) / palm, pads / palm + PAD);
  return Math.max(flat, pinchRatio(w) - 0.4);
}

export const PINCH = { close: 0.3, open: 0.45 };

/**
 * Turns the gap into "holding" / "not holding". Grabbing takes two camera samples in a row; letting go
 * takes a moment (see RELEASE), because a fast move blurs the fingers and must not drop the food. The fingers must also really move together: a relaxed hand rests
 * with thumb and index close, and must not grab things by itself. A hand that was first seen already
 * pinching has to keep its fingertips together for about half a second instead.
 */
/** Seconds the fingers must stay open to let go, the same at any rate of looking: opened a little, and opened wide. */
const RELEASE = 0.14, RELEASE_WIDE = 0.045;
/** A hand moving faster than this (hand sizes per second) is blurred: letting go takes longer then. */
const BLURRED = 5;

export class PinchLatch {
  closed = false;
  /** Samples in a row that disagree with `closed`. */
  private votes = 0;
  private openFor = 0;
  /** Widest gap seen (twice in a row) since the last pinch or since the hand appeared. */
  private widest = -Infinity;
  private last = -Infinity;
  private touching = 0;

  /** The fingers may just have closed or opened, but it isn't certain yet. */
  get pending() {
    return this.votes > 0;
  }

  /** The hand is out of sight. If it was open it may come back pinched: closing fingers are easily lost for a moment. */
  cancel() {
    if (this.closed) this.widest = -Infinity;
    this.closed = false;
    this.votes = this.touching = 0;
    this.last = -Infinity;
  }

  /** It was gone for too long: start afresh. */
  forget() {
    this.cancel();
    this.widest = -Infinity;
  }

  /** `dt` = seconds since the sample before, `speed` = hand sizes per second. */
  sample(gap: number, curled: boolean, dt = 1 / 15, speed = 0) {
    if (!this.closed) this.widest = Math.max(this.widest, Math.min(this.last, gap));
    // Seen closing on the way, and now touching: no need to wait for another picture.
    const swift = !this.closed && !curled && gap < 0.22 && this.widest - this.last > 0.12;
    this.last = gap;
    this.touching = gap < 0.25 && !curled ? this.touching + dt : Math.max(0, this.touching - dt * 2);
    const change = this.closed ? gap > (curled ? 0.6 : PINCH.open) : gap < PINCH.close && !curled && (this.widest - gap > 0.1 || this.touching > 0.55);
    this.votes = change ? this.votes + 1 : 0;
    this.openFor = change ? this.openFor + dt : 0;
    const needed = (gap > 0.75 && !curled ? RELEASE_WIDE : RELEASE) + (speed > BLURRED ? 0.08 : 0);
    if (this.closed ? this.votes >= 2 && this.openFor >= needed : this.votes >= (swift ? 1 : 2)) {
      this.closed = !this.closed;
      this.votes = this.openFor = 0;
      this.widest = -Infinity;
    }
    return this.closed;
  }
}

/**
 * Settles on one hand shape from many pictures: every picture is a vote, and old votes fade. A wrong
 * reading now and then neither changes the shape nor starts the count again.
 */
export class ShapeVote {
  shape: HandShape = 'none';
  private readonly votes = new Map<HandShape, number>();

  /** Adds one reading. `sure` = switch at once. Returns true when the shape changed. */
  add(raw: HandShape, dt: number, sure = false) {
    if (sure) this.votes.clear();
    const k = sure ? 1 : 1 - Math.exp(-Math.min(0.1, dt) / 0.15);
    for (const [shape, v] of this.votes) this.votes.set(shape, v * (1 - k));
    const votes = (this.votes.get(raw) ?? 0) + k;
    this.votes.set(raw, votes);
    if (votes < 0.7 || raw === this.shape) return false;
    this.shape = raw;
    return true;
  }

  reset() {
    this.votes.clear();
    this.shape = 'none';
  }
}

/**
 * Spots a reading that can't be true: a hand doesn't double or halve its size, or fold up into a point,
 * between two pictures. Two such readings in a row are believed (the child may have moved fast).
 */
export class HandCheck {
  private size = NaN;
  private doubted = false;

  /** `size` = palm length in the picture, `span` = the longer side of the whole hand. */
  accept(size: number, span: number) {
    const odd = !(size > 0) || span < size * 0.8 || span > size * 4.5 || size > this.size * 1.8 || size < this.size / 1.8;
    if (odd && !this.doubted) {
      this.doubted = true;
      return false;
    }
    this.doubted = false;
    this.size = size;
    return true;
  }
}

/** Leave room for the rest of the hand inside the camera, especially below the basket. */
export function reachEdge(value: number, length: number, margin: number) {
  const inset = Math.min(length * 0.2, margin);
  return Math.max(1, Math.min(length - 2, (value - inset) * length / (length - 2 * inset)));
}

/** Straight fingers (index to little finger) of the shapes that are told apart by them. */
const STRAIGHT: Partial<Record<HandShape, readonly number[]>> = { open: [1, 1, 1, 1], point: [1, 0, 0, 0], peace: [1, 1, 0, 0], fist: [0, 0, 0, 0], thumbsUp: [0, 0, 0, 0] };

/**
 * Recognise a static hand shape. `pts` are screen points (for "up"), `world` optional 3D landmarks. `before` is the
 * shape shown so far: a finger on the limit then stays as it was instead of flickering.
 */
export function classifyHand(pts: P[], size: number, world?: P3[] | null, before: HandShape = 'none'): Exclude<HandShape, 'pinch'> {
  let ext: boolean[];
  let thumbOut: boolean;
  let tight = true;
  if (world && world.length === 21) {
    // Fingertip distance from the wrist, in knuckle distances: 1.45+ when straight, under 1 in a fist.
    const reach = FINGERS.map(([knuckle, , , tip]) => dist3(world[tip], world[0]) / Math.max(1e-4, dist3(world[knuckle], world[0])));
    const was = STRAIGHT[before];
    ext = reach.map((r, i) => r > (was ? (was[i] ? 1.32 : 1.46) : 1.4));
    // A relaxed, half-closed hand is not a fist.
    tight = reach.every((r) => r < (before === 'fist' ? 1.15 : 1.05));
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
  if (fingers === 0 && thumbOut && pts[4].y < pts[5].y - size * 0.25 && pts.every((p, i) => i === 4 || p.y > pts[4].y)) return 'thumbsUp';
  return fingers === 0 && tight ? 'fist' : 'none';
}