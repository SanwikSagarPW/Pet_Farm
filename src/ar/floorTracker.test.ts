import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Beat, wholePictures } from './beat';
import { FloorTracker } from './floorTracker';

const W = 90, H = 160;
const F = H / 2 / Math.tan((31 * Math.PI) / 180);
const deg = THREE.MathUtils.degToRad;

const noise = (i: number, j: number) => {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** A soft random pattern, like a rug or wood: `x`, `z` in metres. */
function rug(x: number, z: number) {
  const u = x / 0.06, v = z / 0.06, i = Math.floor(u), j = Math.floor(v);
  const a = (u - i) ** 2 * (3 - 2 * (u - i)), b = (v - j) ** 2 * (3 - 2 * (v - j));
  return 60 + 130 * ((noise(i, j) * (1 - a) + noise(i + 1, j) * a) * (1 - b) + (noise(i, j + 1) * (1 - a) + noise(i + 1, j + 1) * a) * b);
}

const ray = new THREE.Vector3();
/** What the phone sees from `p`. `block` = part of the picture (0..1) covered by something that moves along with the phone. */
function photo(p: THREE.Vector3, q: THREE.Quaternion, floor = rug, block?: number[]) {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let v = 0, k = 0; v < H; v++)
    for (let u = 0; u < W; u++, k += 4) {
      let light = 120;
      if (block && u > block[0] * W && v > block[1] * H && u < block[2] * W && v < block[3] * H) light = rug(u / 100 + 9, v / 100);
      else {
        ray.set((u - (W - 1) / 2) / F, ((H - 1) / 2 - v) / F, -1).applyQuaternion(q);
        if (ray.y < -0.05) light = floor(p.x - (p.y * ray.x) / ray.y, p.z - (p.y * ray.z) / ray.y);
      }
      px[k] = px[k + 1] = px[k + 2] = light + (noise(k, p.x * 1000) - 0.5) * 3;
    }
  return px;
}

/** A child walks around for four seconds, turning and lifting the phone. */
function walk(t: number) {
  const p = new THREE.Vector3(0.45 * Math.sin(t * 1.1), 1.1 + 0.12 * Math.sin(t * 0.9), -0.4 * (1 - Math.cos(t * 0.8)));
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(-55 + 6 * Math.sin(t)), deg(14 * Math.sin(t * 1.3)), deg(4 * Math.sin(t * 0.7)), 'YXZ'));
  return { p, q };
}

describe('FloorTracker', () => {
  it.each([['a clear floor', undefined], ['something in the way', [0, 0.55, 0.5, 1]]])('knows where the phone is while it moves, with %s', (_, block) => {
    const f = new FloorTracker(W, H, 1.1);
    let worst = 0;
    for (let i = 0; i <= 60; i++) {
      const { p, q } = walk(i / 15);
      f.track(photo(p, q, rug, block as number[] | undefined), q.toArray(), 1000 + (i * 1000) / 15);
      worst = Math.max(worst, p.distanceTo(new THREE.Vector3(f.x, f.y, f.z)));
    }
    expect(f.agreed).toBeGreaterThan(8);
    expect(worst).toBeLessThan(0.05);
  });

  it('does not drift while the phone is held still', () => {
    const f = new FloorTracker(W, H, 1.1);
    const { p, q } = walk(0);
    for (let i = 0; i < 90; i++) {
      p.x = 0.001 * (i % 2);
      f.track(photo(p, q), q.toArray(), 1000 + i * 66);
    }
    expect(Math.hypot(f.x, f.y - 1.1, f.z)).toBeLessThan(0.006);
  });

  it('finds the floor again after a blur and a jump, without losing its place', () => {
    const f = new FloorTracker(W, H, 1.1);
    let i = 0;
    const see = (x: number, z: number, floor = rug) => {
      const { p, q } = walk(0);
      p.x = x;
      p.z = z;
      f.track(photo(p, q, floor), q.toArray(), 1000 + i++ * 66);
    };
    for (let k = 0; k < 6; k++) see(0, 0);
    for (let k = 0; k < 3; k++) see(0, 0, () => 128); // nothing to recognise
    expect(f.agreed).toBe(0);
    see(0.18, -0.12);
    expect(f.agreed).toBeGreaterThan(8);
    expect(Math.hypot(f.x - 0.18, f.y - 1.1, f.z + 0.12)).toBeLessThan(0.03);
  });

  it('goes back to the right place when it sees a known piece of floor again', () => {
    const f = new FloorTracker(W, H, 1.1);
    let i = 0;
    const see = (x: number, floor = rug) => {
      const { p, q } = walk(0);
      p.x = x;
      f.track(photo(p, q, floor), q.toArray(), 1000 + i++ * 66);
    };
    for (let k = 0; k < 6; k++) see(0);
    for (let k = 0; k < 12; k++) see(0, () => 128); // covered while the phone moves far away
    for (let k = 0; k < 6; k++) see(2);
    expect(f.agreed).toBeGreaterThan(8);
    expect(Math.abs(f.x - 2)).toBeGreaterThan(1); // it can't know that yet
    for (let k = 0; k < 12; k++) see(0, () => 128);
    for (let k = 0; k < 6; k++) see(0.1);
    expect(Math.hypot(f.x - 0.1, f.y - 1.1, f.z)).toBeLessThan(0.03);
  });

  it('follows a floor with only a faint pattern, but not camera noise', () => {
    const faint = new FloorTracker(W, H, 1.1), blank = new FloorTracker(W, H, 1.1);
    let worst = 0;
    for (let i = 0; i <= 45; i++) {
      const { p, q } = walk(i / 15);
      faint.track(photo(p, q, (x, z) => 110 + rug(x, z) * 0.15), q.toArray(), 1000 + i * 66.7);
      blank.track(photo(p, q, () => 128), q.toArray(), 1000 + i * 66.7);
      worst = Math.max(worst, p.distanceTo(new THREE.Vector3(faint.x, faint.y, faint.z)));
    }
    expect(worst).toBeLessThan(0.08);
    expect(blank.agreed).toBe(0);
  });

  it('stays where it was on a floor with nothing to see, and goes on afterwards', () => {
    const f = new FloorTracker(W, H, 1.1);
    let i = 0;
    const see = (x: number, floor = rug) => {
      const { p, q } = walk(0);
      p.x = x;
      f.track(photo(p, q, floor), q.toArray(), 1000 + i++ * 66);
    };
    for (let k = 0; k <= 10; k++) see(k * 0.02);
    const x = f.x;
    expect(x).toBeCloseTo(0.2, 1);
    for (let k = 0; k < 8; k++) see(0.2, () => 128);
    expect(f.agreed).toBe(0);
    expect(f.x).toBe(x);
    for (let k = 0; k <= 10; k++) see(0.2 + k * 0.02);
    expect(f.x - x).toBeGreaterThan(0.15);
  });
});

describe('Beat', () => {
  it('keeps 20 and 40 checks a second on average, and all pictures of a slower camera', () => {
    for (const [every, camera, want] of [[50, 30, 20], [25, 60, 40], [25, 30, 30]]) {
      const beat = new Beat();
      let n = 0;
      for (let i = 0; i < camera * 10; i++) {
        const now = 5000 + (i * 1000) / camera + ((i * 7) % 5) - 2;
        if (beat.due(now, every) < 1) continue;
        beat.take(now, every);
        n++;
      }
      expect(Math.abs(n / 10 - want)).toBeLessThan(1);
    }
  });

  it('checks every second or third camera picture, evenly, and never in bursts', () => {
    for (const [ms, step] of [[66, 2], [100, 3]]) {
      const beat = new Beat(), every = wholePictures(ms), taken: number[] = [];
      for (let i = 0; i < 60; i++) {
        if (i > 20 && i < 30) continue; // the page was busy
        const now = 5000 + i * 33.4 + ((i * 7) % 5) - 2;
        if (beat.due(now, every) < 1) continue;
        beat.take(now, every);
        taken.push(i);
      }
      const gaps = taken.slice(1).map((v, k) => v - taken[k]);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(step - 1);
      expect(gaps.filter((g) => g !== step).length).toBeLessThanOrEqual(3);
    }
  });
});
