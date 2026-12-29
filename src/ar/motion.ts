import * as THREE from 'three';

/**
 * Motion maths for AR (no DOM, easy to test). Camera pictures and vision results are always a
 * little old by the time they are drawn; everything here is about lining them up with "now".
 */

/** One Euro filter: smooth when still, responsive when moving fast. */
export class OneEuro {
  x = NaN;
  private dx = 0;
  constructor(private minCutoff: number, private beta: number) {}
  filter(v: number, dt: number) {
    if (Number.isNaN(this.x)) return (this.x = v);
    const a = (c: number) => 1 / (1 + 1 / (2 * Math.PI * c * dt));
    this.dx += a(1) * ((v - this.x) / dt - this.dx);
    this.x += a(this.minCutoff + this.beta * Math.abs(this.dx)) * (v - this.x);
    return this.x;
  }
}

/** Landmarks that move with the hand as a whole, not with single fingers: wrist and knuckles. */
const PALM = [0, 5, 9, 13, 17];
/** The last joint and tip of thumb and index, and the other tips: they move quickest, and a late one is easy to see. */
const QUICK = [3, 4, 7, 8, 12, 16, 20];
/** Never look further ahead than this (seconds): a guess gets worse quickly. */
const MAX_LEAD = 0.12;
/** Speeds below this (reference px per second) are camera noise, not movement. */
const STILL = 25;

/**
 * Follows the 21 points of one hand. The hand's overall movement is one vector, measured from
 * the steady palm points: it is followed quickly and can be projected ahead to hide the delay of
 * the hand model. The shape (each point relative to the palm) changes slowly, so it is smoothed
 * well without making the hand lag. Units: "reference px" (camera picture scaled to 640 px).
 */
export class HandMotion {
  /** Smoothed points relative to the palm centre: x0, y0, x1, y1… */
  readonly shape = new Float32Array(42);
  /** Smoothed palm centre and its speed per second. */
  cx = NaN;
  cy = NaN;
  vx = 0;
  vy = 0;
  /** 0..1: how well the last step agrees with the speed so far (low while turning around). */
  private trust = 0;
  private rawX = 0;
  private rawY = 0;
  private readonly center = [new OneEuro(1.5, 0.03), new OneEuro(1.5, 0.03)];
  private readonly points = Array.from({ length: 42 }, (_, i) => new OneEuro(1.2, QUICK.includes(i >> 1) ? 0.035 : 0.012));

  /** `p` = 21 points (x, y, z flattened, 0..1), `w`/`h` = picture size in reference px. */
  update(p: ArrayLike<number>, w: number, h: number, dt: number) {
    let mx = 0, my = 0;
    for (const i of PALM) {
      mx += p[i * 3] * w;
      my += p[i * 3 + 1] * h;
    }
    mx /= PALM.length;
    my /= PALM.length;
    if (!Number.isNaN(this.cx)) {
      const k = 1 - Math.exp(-dt * 22);
      const stepX = (mx - this.rawX) / dt, stepY = (my - this.rawY) / dt;
      const pace = Math.max(1, Math.hypot(stepX, stepY), Math.hypot(this.vx, this.vy));
      this.trust = Math.min(1, Math.max(0, (stepX * this.vx + stepY * this.vy) / (pace * pace * 0.6)));
      this.vx += (stepX - this.vx) * k;
      this.vy += (stepY - this.vy) * k;
    }
    this.rawX = mx;
    this.rawY = my;
    this.cx = this.center[0].filter(mx, dt);
    this.cy = this.center[1].filter(my, dt);
    for (let i = 0; i < 21; i++) {
      this.shape[i * 2] = this.points[i * 2].filter(p[i * 3] * w - mx, dt);
      this.shape[i * 2 + 1] = this.points[i * 2 + 1].filter(p[i * 3 + 1] * h - my, dt);
    }
  }

  /** The phone turned since the last sample: carry the hand along, so only its own movement counts as speed. */
  carry(x: number, y: number) {
    const dx = x - this.cx, dy = y - this.cy;
    this.cx = this.center[0].x = x;
    this.cy = this.center[1].x = y;
    this.rawX += dx;
    this.rawY += dy;
  }

  /** How far the whole hand has probably moved `seconds` after its last sample. */
  lead(seconds: number, out: { x: number; y: number }) {
    const speed = Math.hypot(this.vx, this.vy);
    const t = Math.min(MAX_LEAD, Math.max(0, seconds)) * this.trust * Math.min(1, Math.max(0, (speed - STILL) / STILL));
    out.x = this.vx * t;
    out.y = this.vy * t;
    return out;
  }
}

/** Remembers which way the phone was pointing over the last moments, so a delayed picture gets its own angle. */
export class TurnHistory {
  private readonly q = Array.from({ length: 48 }, () => new THREE.Quaternion());
  private readonly t = new Float64Array(48).fill(-Infinity);
  private head = -1;

  get empty() {
    return this.head < 0;
  }

  push(at: number, q: THREE.Quaternion) {
    if (this.head >= 0 && at <= this.t[this.head]) return;
    this.head = (this.head + 1) % 48;
    this.t[this.head] = at;
    this.q[this.head].copy(q);
  }

  /** The orientation at a moment, blended between the two nearest samples. */
  sample(at: number, out: THREE.Quaternion) {
    let newer = this.head;
    for (let k = 0; k < 48; k++) {
      const i = (this.head - k + 48) % 48;
      if (this.t[i] === -Infinity) break;
      if (this.t[i] <= at) {
        const span = this.t[newer] - this.t[i];
        return span > 0 ? out.slerpQuaternions(this.q[i], this.q[newer], Math.min(1, (at - this.t[i]) / span)) : out.copy(this.q[i]);
      }
      newer = i;
    }
    return out.copy(this.q[newer]);
  }
}

/**
 * Turns `q` towards `target`: tiny differences (sensor noise; browsers round angles to 0.1°) are
 * calmed, real turns are followed almost at once.
 */
export function steadyTurn(q: THREE.Quaternion, target: THREE.Quaternion, dt: number) {
  const degrees = THREE.MathUtils.radToDeg(q.angleTo(target));
  return q.slerp(target, 1 - Math.exp(-dt * (6 + degrees * 150)));
}

const K = new THREE.Matrix3(), Kinv = new THREE.Matrix3(), R = new THREE.Matrix3();
const turn = new THREE.Quaternion(), turnM = new THREE.Matrix4();
const TO_NDC = new THREE.Matrix3().set(2, 0, -1, 0, -2, 1, 0, 0, 1);
const TO_UV = new THREE.Matrix3().set(0.5, 0, 0.5, 0, -0.5, 0.5, 0, 0, 1);

/**
 * Where a screen point (0..1 from the top-left) was when the phone pointed `then` instead of
 * `now`: a matrix for (x, y, 1), divide by z. Exact for turning, at any distance; walking is not covered.
 */
export function turnWarp(out: THREE.Matrix3, projection: THREE.Matrix4, now: THREE.Quaternion, then: THREE.Quaternion) {
  const p = projection.elements;
  K.set(p[0], 0, p[8], 0, p[5], p[9], 0, 0, -1);
  R.setFromMatrix4(turnM.makeRotationFromQuaternion(turn.copy(then).invert().multiply(now)));
  return out.copy(TO_UV).multiply(K).multiply(R).multiply(Kinv.copy(K).invert()).multiply(TO_NDC);
}

/** Angle a typical phone's main camera sees along the long side of its video. */
const LONG_SIDE_FOV = THREE.MathUtils.degToRad(62);

/** Vertical angle (degrees) of the part of the camera picture on screen, when it fills the view (object-fit: cover). */
export function coverFov(viewW: number, viewH: number, videoW: number, videoH: number) {
  const visibleH = viewH / Math.max(viewW / videoW, viewH / videoH);
  return THREE.MathUtils.radToDeg(2 * Math.atan((Math.tan(LONG_SIDE_FOV / 2) * visibleH) / Math.max(videoW, videoH)));
}

/** Picture size to analyse: the same number of pixels as a 16:9 picture `size` long, whatever the shape. */
export function fitFrame(w: number, h: number, size: number): [number, number] {
  const s = Math.min(1, (size * 0.75) / Math.sqrt(w * h));
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
}
