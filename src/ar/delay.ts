import * as THREE from 'three';
import { onFrame, ORDER } from '../frameLoop';
import { picture } from './camera';
import type { TurnHistory } from './motion';

/**
 * Finds out how old camera pictures are. Every phone's camera takes a different time from sensor
 * to screen, and browsers don't tell. But when the phone turns, the picture shifts the same way the
 * motion sensors say, just later: the delay that makes both match best is the answer. With it, Floor
 * AR draws the pet where the phone pointed when the picture was taken, so it sticks to the floor.
 */

const STEP = 8;
const STEPS = 21; // 0 to 160 ms
const SIZE = 96;
/** Pictures are forgotten slowly, so a hand waving past early on doesn't spoil the answer. */
const KEEP = 0.99;
/** Faster than this between two pictures (long sides) is a sensor glitch, or too blurred to measure. */
const TOO_FAST = 0.08;

const from = new THREE.Quaternion(), to = new THREE.Quaternion(), ahead = new THREE.Vector3();

export class DelayFinder {
  private readonly match = new Float64Array(STEPS);
  private readonly turned = new Float64Array(STEPS);
  private moved = 0;
  private readonly score = new Float64Array(STEPS);
  private readonly px = new Float64Array(STEPS);
  private readonly py = new Float64Array(STEPS);

  /** The picture moved by (mx, my) between two moments (in long sides of the picture, y down). Returns the delay in ms, or NaN while unsure. */
  add(before: number, now: number, mx: number, my: number, turns: TurnHistory) {
    for (let k = 0; k < STEPS; k++) {
      turns.sample(before - k * STEP, from);
      turns.sample(now - k * STEP, to);
      // Where the middle of the old picture is seen from the new direction.
      ahead.set(0, 0, -1).applyQuaternion(from).applyQuaternion(to.invert());
      this.px[k] = ahead.x / -ahead.z;
      this.py[k] = ahead.y / ahead.z;
      if (Math.hypot(this.px[k], this.py[k]) > TOO_FAST) return NaN;
    }
    this.moved = this.moved * KEEP + mx * mx + my * my;
    let best = 0;
    for (let k = 0; k < STEPS; k++) {
      const px = this.px[k], py = this.py[k];
      this.match[k] = this.match[k] * KEEP + px * mx + py * my;
      this.turned[k] = this.turned[k] * KEEP + px * px + py * py;
      this.score[k] = this.match[k] / Math.sqrt(this.turned[k] * this.moved + 1e-12);
      if (this.score[k] > this.score[best]) best = k;
    }
    const s = this.score;
    // Enough turning, a clear match, and a much better one than 40 ms earlier or later (steady turning fits any delay).
    const rival = Math.max(best >= 5 ? s[best - 5] : -1, best + 5 < STEPS ? s[best + 5] : -1);
    if (this.turned[best] < 4e-4 || s[best] < 0.8 || 1 - rival < (1 - s[best]) * 1.2 + 0.0015) return NaN;
    const a = s[Math.max(0, best - 1)], c = s[Math.min(STEPS - 1, best + 1)], bend = a - 2 * s[best] + c;
    return STEP * (best + (best > 0 && best < STEPS - 1 && bend < 0 ? (a - c) / (2 * bend) : 0));
  }
}

/** Brightness along x and along y: enough to see how far a picture shifted, and quick to compare. */
export function outline(px: ArrayLike<number>, size: number) {
  const x = new Float32Array(size), y = new Float32Array(size);
  for (let j = 0, i = 0; j < size; j++)
    for (let k = 0; k < size; k++, i += 4) {
      const light = px[i] + px[i + 1] * 2 + px[i + 2];
      x[k] += light / size;
      y[j] += light / size;
    }
  return { x, y };
}

/** How many entries `b` is shifted against `a` (with fractions), NaN when there is nothing to hold on to. */
export function shiftOf(a: Float32Array, b: Float32Array) {
  const n = a.length, reach = n >> 2;
  const cost = new Float64Array(reach * 2 + 1);
  let best = 0, sum = 0;
  for (let s = -reach; s <= reach; s++) {
    const start = Math.max(0, s), end = Math.min(n, n + s);
    let offset = 0;
    for (let i = start; i < end; i++) offset += b[i] - a[i - s];
    offset /= end - start; // the camera adjusting its brightness is not a movement
    let c = 0;
    for (let i = start; i < end; i++) c += (b[i] - a[i - s] - offset) ** 2;
    cost[s + reach] = c / (end - start);
    sum += cost[s + reach];
    if (cost[s + reach] < cost[best]) best = s + reach;
  }
  if (best === 0 || best === reach * 2 || sum / cost.length < 8 || cost[best] > (sum / cost.length) * 0.5) return NaN;
  const l = cost[best - 1], r = cost[best + 1], bend = l - 2 * cost[best] + r;
  return best - reach + (bend > 0 ? (l - r) / (2 * bend) : 0);
}

let settled = false;

/** Measures the camera delay while the phone turns, then stops by itself. Returns a function that stops it early. */
export function matchCameraToSensors(video: HTMLVideoElement, turns: TurnHistory) {
  const ctx = settled || typeof createImageBitmap !== 'function' ? null : Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE }).getContext('2d', { willReadFrequently: true });
  if (!ctx) return () => undefined;
  const finder = new DelayFinder();
  let last: { at: number; x: Float32Array; y: Float32Array } | null = null;
  /** A movement waits for the next picture: by then the sensor readings around it are complete. */
  let waiting: { from: number; to: number; mx: number; my: number } | null = null;
  let seen = -1, sure = 0, tries = 0, busy = false;
  const stop = onFrame(ORDER.picture, () => {
    if (busy || picture.count === seen || !video.videoWidth) return;
    // Fast cameras: movements between neighbouring pictures are too small to measure well.
    if (last && picture.stamp - last.at < 25) return;
    seen = picture.count;
    const at = picture.stamp;
    if (turns.sample(at - 250, from).angleTo(turns.sample(at, to)) < 0.015) {
      last = waiting = null; // held still: nothing to learn
      return;
    }
    busy = true;
    createImageBitmap(video, { resizeWidth: SIZE, resizeHeight: SIZE, resizeQuality: 'low' })
      .then((bmp) => {
        ctx.drawImage(bmp, 0, 0);
        bmp.close();
        const now = outline(ctx.getImageData(0, 0, SIZE, SIZE).data, SIZE);
        if (waiting) {
          const delay = finder.add(waiting.from, waiting.to, waiting.mx, waiting.my, turns);
          if (!Number.isNaN(delay)) {
            // Done once many answers in a row agree.
            sure = Math.abs(delay - picture.delay) < 8 ? sure + 1 : 0;
            picture.delay += (delay - picture.delay) * 0.15;
          }
          waiting = null;
        }
        if (last) {
          const long = Math.max(video.videoWidth, video.videoHeight) * SIZE;
          const mx = (shiftOf(last.x, now.x) * video.videoWidth) / long, my = (shiftOf(last.y, now.y) * video.videoHeight) / long;
          if (!Number.isNaN(mx + my)) waiting = { from: last.at, to: at, mx, my };
        }
        last = { at, ...now };
        if (sure >= 45) settled = true;
        if (settled || ++tries > 900) stop();
      })
      .catch(stop)
      .finally(() => (busy = false));
  });
  return stop;
}
