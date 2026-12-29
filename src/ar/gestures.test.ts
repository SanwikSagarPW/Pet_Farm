import { describe, expect, it } from 'vitest';
import { classifyHand, fingerRadius, HandCheck, PINCH, pinchGap, PinchLatch, reachEdge, ShapeVote, type P3 } from './gestures';

/** Synthetic upright hand (wrist at the bottom), in px. */
function hand(fingers: [boolean, boolean, boolean, boolean], thumb: 'tucked' | 'out' | 'up') {
  const pts = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }));
  pts[0] = { x: 0, y: 100 };
  pts[1] = { x: -20, y: 90 };
  pts[2] = { x: -30, y: 75 };
  pts[3] = { x: -38, y: 65 };
  pts[4] = thumb === 'tucked' ? { x: -5, y: 65 } : thumb === 'out' ? { x: -55, y: 55 } : { x: -22, y: 5 };
  [-15, -5, 5, 15].forEach((x, f) => {
    const base = 5 + f * 4;
    pts[base] = { x, y: 50 };
    const ext = fingers[f];
    pts[base + 1] = { x, y: ext ? 30 : 35 };
    pts[base + 2] = { x, y: ext ? 20 : 45 };
    pts[base + 3] = { x, y: ext ? 10 : 60 };
  });
  const size = Math.hypot(pts[9].x - pts[0].x, pts[9].y - pts[0].y);
  return classifyHand(pts, size);
}

describe('classifyHand', () => {
  it('recognises the hand shapes used for pet tricks', () => {
    expect(hand([true, true, true, true], 'out')).toBe('open');
    expect(hand([true, false, false, false], 'tucked')).toBe('point');
    expect(hand([true, true, false, false], 'tucked')).toBe('peace');
    expect(hand([false, false, false, false], 'up')).toBe('thumbsUp');
    expect(hand([false, false, false, false], 'tucked')).toBe('fist');
  });

  it('does not mistake a sideways thumb on a closed hand for a thumbs up', () => {
    expect(hand([false, false, false, false], 'out')).toBe('fist');
  });

  it('does not turn an ambiguous pose into a nap command', () => {
    expect(hand([false, true, true, false], 'tucked')).toBe('none');
    expect(hand([true, true, true, false], 'tucked')).toBe('none');
  });
});

describe('HandCheck', () => {
  it('skips one impossible reading, but believes it when it stays', () => {
    const c = new HandCheck();
    expect(c.accept(50, 100)).toBe(true);
    expect(c.accept(120, 240)).toBe(false);
    expect(c.accept(52, 104)).toBe(true);
    expect([c.accept(120, 240), c.accept(120, 240)]).toEqual([false, true]);
  });

  it('accepts hands in any pose and at any normal speed', () => {
    const c = new HandCheck();
    for (let size = 40; size < 200; size *= 1.3) expect(c.accept(size, size * 1.2)).toBe(true);
  });
});

describe('ShapeVote', () => {
  it('keeps a shape through wrong readings, and changes after a few that agree, at any rate', () => {
    for (const dt of [1 / 10, 1 / 15, 1 / 30]) {
      const v = new ShapeVote();
      for (let i = 0; i < 12; i++) v.add('open', dt);
      expect(v.shape).toBe('open');
      for (let i = 0; i < 12; i++) v.add(i % 3 ? 'open' : 'fist', dt);
      expect(v.shape).toBe('open');
      let n = 0;
      while (v.shape !== 'fist' && ++n < 20) v.add('fist', dt);
      expect(n * dt).toBeLessThan(0.3);
      expect(n).toBeGreaterThan(1);
    }
  });
});

describe('mobile hand controls', () => {
  it('grabs on the first touching picture when it saw the fingers close, and drops fast when they spread wide', () => {
    const latch = new PinchLatch();
    const sample = (gap: number) => latch.sample(gap, false, 1 / 30);
    expect([0.7, 0.7, 0.45, 0.18].map(sample)).toEqual([false, false, false, true]);
    expect([0.8, 0.85].map(sample)).toEqual([true, false]);
  });

  it('ignores the same short blur at any rate, and a longer one while the hand moves fast', () => {
    for (const [dt, speed, blur] of [[1 / 15, 0, 0.13], [1 / 40, 0, 0.13], [1 / 40, 8, 0.2]]) {
      const latch = new PinchLatch();
      const sample = (gap: number) => latch.sample(gap, false, dt, speed);
      [0.7, 0.7, 0.1, 0.1].forEach(sample);
      for (let t = dt; t <= blur; t += dt) expect(sample(0.55)).toBe(true);
      expect(sample(0.15)).toBe(true);
      let t = 0;
      while (latch.closed && t < 1) sample(0.55), (t += dt);
      expect(t).toBeLessThan(0.3);
    }
  });

  it('lets go equally fast on phones that look less often', () => {
    const latch = new PinchLatch();
    [0.7, 0.7, 0.1, 0.1].forEach((g) => latch.sample(g, false, 0.1));
    expect([0.7, 0.7].map((g) => latch.sample(g, false, 0.1))).toEqual([true, false]);
  });

  it('ignores curled fingers and single glitches on both sides of a pinch', () => {
    const latch = new PinchLatch();
    const sample = (gap: number) => latch.sample(gap, false);
    expect([latch.sample(0.1, true), latch.sample(0.1, true)]).toEqual([false, false]);
    expect([0.7, 0.7, 0.1, 0.7, 0.2, 0.18].map(sample)).toEqual([false, false, false, false, false, true]);
    // Two blurred samples during a fast move don't drop the food.
    expect([0.5, 0.64, 0.4, 0.5, 0.6, 0.6].map(sample)).toEqual([true, true, true, true, true, false]);
  });

  it('does not let a relaxed hand grab, but still lets it pinch', () => {
    const latch = new PinchLatch();
    const sample = (gap: number) => latch.sample(gap, false);
    expect([0.28, 0.32, 0.27, 0.29, 0.26, 0.28].some(sample)).toBe(false);
    expect([0.13, 0.13].map(sample)).toEqual([false, true]);
  });

  it('still grabs when an open hand is lost for a moment while closing, but not after a long time', () => {
    for (const long of [false, true]) {
      const latch = new PinchLatch();
      [0.7, 0.7].forEach((g) => latch.sample(g, false));
      latch.cancel();
      if (long) latch.forget();
      latch.sample(0.1, false);
      expect(latch.sample(0.1, false)).toBe(!long);
    }
  });

  it('accepts a hand first seen pinching once it clearly keeps holding', () => {
    const latch = new PinchLatch();
    const seen = Array.from({ length: 15 }, (_, i) => latch.sample(i === 4 ? 0.3 : 0.17, false));
    expect(seen.slice(0, 8)).not.toContain(true);
    expect(seen.at(-1)).toBe(true);
  });

  it('lets go when the hand opens flat or folds away with the thumb out', () => {
    for (const [gap, curled] of [[0.6, false], [0.8, true]] as const) {
      const latch = new PinchLatch();
      [0.6, 0.6, 0.1, 0.1].forEach((g) => latch.sample(g, false));
      expect(latch.closed).toBe(true);
      latch.sample(gap, curled);
      latch.sample(gap, curled);
      expect(latch.sample(gap, curled)).toBe(false);
    }
  });

  it('keeps the middle aligned and reaches the basket before fingertips leave the frame', () => {
    for (const height of [320, 844]) {
      expect(reachEdge(height / 2, height, 88)).toBeCloseTo(height / 2);
      expect(reachEdge(height - 90, height, 88)).toBeGreaterThan(height - 50);
      expect(reachEdge(-5, height, 88)).toBeGreaterThan(0);
      expect(reachEdge(height + 5, height, 88)).toBeLessThan(height);
    }
  });

  it('does not grab again after losing tracking until fingers open', () => {
    const latch = new PinchLatch();
    const sample = (gap: number) => latch.sample(gap, false);
    expect([0.8, 0.8, 0.1, 0.1].map(sample)).toEqual([false, false, false, true]);
    latch.cancel();
    expect([0.1, 0.1, 0.8, 0.8, 0.1, 0.1].map(sample)).toEqual([false, false, false, false, false, true]);
  });
});

/** Synthetic 3D hand in metres: fingers point +y, palm faces +z; curled fingers fold towards the palm. */
function hand3d(fingers: [boolean, boolean, boolean, boolean], thumb: 'tucked' | 'out', tilt = 0) {
  const w: P3[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  w[1] = { x: -0.025, y: 0.02, z: 0.01 };
  w[2] = { x: -0.04, y: 0.04, z: 0.015 };
  w[3] = { x: -0.055, y: 0.06, z: 0.02 };
  w[4] = thumb === 'out' ? { x: -0.07, y: 0.08, z: 0.025 } : { x: -0.01, y: 0.075, z: 0.04 };
  [-0.025, -0.008, 0.008, 0.024].forEach((x, f) => {
    const b = 5 + f * 4;
    w[b] = { x, y: 0.09, z: 0 };
    if (fingers[f]) [1, 2, 3].forEach((k) => (w[b + k] = { x, y: 0.09 + k * 0.025, z: 0 }));
    else {
      w[b + 1] = { x, y: 0.11, z: 0.02 };
      w[b + 2] = { x, y: 0.095, z: 0.04 };
      w[b + 3] = { x, y: 0.075, z: 0.035 };
    }
  });
  // Tilt the whole hand towards the camera (rotate around x).
  const c = Math.cos(tilt), s = Math.sin(tilt);
  return w.map((p) => ({ x: p.x, y: p.y * c - p.z * s, z: p.y * s + p.z * c }));
}
const flat = (w: P3[]) => w.map((p) => ({ x: p.x * 1000, y: 100 - p.y * 1000 }));

describe('classifyHand with 3D landmarks', () => {
  it('reads finger shapes from joint angles, even when the hand is tilted', () => {
    for (const tilt of [0, 1.1]) {
      const shape = (f: [boolean, boolean, boolean, boolean], t: 'tucked' | 'out') => {
        const w = hand3d(f, t, tilt);
        return classifyHand(flat(w), 90, w);
      };
      expect(shape([true, true, true, true], 'out')).toBe('open');
      expect(shape([true, false, false, false], 'tucked')).toBe('point');
      expect(shape([true, true, false, false], 'tucked')).toBe('peace');
      expect(shape([false, false, false, false], 'tucked')).toBe('fist');
    }
  });

  it('keeps a shape when one finger wavers around the limit', () => {
    const w = hand3d([true, true, false, false], 'tucked');
    const reach = (r: number) => {
      const k = w[9], l = Math.hypot(k.x, k.y);
      w[12] = { x: (k.x / l) * l * r, y: (k.y / l) * l * r, z: 0 };
      return classifyHand(flat(w).map((p, i) => (i === 12 ? { ...p, x: p.x + 30 } : p)), 90, w, 'peace');
    };
    expect([1.44, 1.36, 1.42, 1.35].map(reach)).toEqual(['peace', 'peace', 'peace', 'peace']);
    expect(reach(1.2)).not.toBe('peace');
  });

  it('keeps fingers as thick when the hand turns sideways', () => {
    const w = hand3d([true, true, true, true], 'out');
    const side = w.map((p) => ({ x: p.x * 0.17 + p.z * 0.98, y: p.y, z: p.z * 0.17 - p.x * 0.98 }));
    const front = fingerRadius(flat(w), w);
    expect(Math.abs(fingerRadius(flat(side), side) / front - 1)).toBeLessThan(0.05);
    expect(fingerRadius(flat(side), null) / front).toBeLessThan(1.01);
  });

  it('does not call a relaxed, half-closed hand a fist', () => {
    const w = hand3d([false, false, false, false], 'tucked');
    for (const tip of [8, 12, 16, 20]) w[tip] = { ...w[tip], y: 0.1, z: 0.05 };
    expect(classifyHand(flat(w), 90, w)).toBe('none');
  });

  it('measures the same pinch at any tilt, even when the model guesses the depth wrong', () => {
    const w = hand3d([true, true, true, true], 'out');
    w[4] = { ...w[8], z: w[8].z + 0.03 };
    const tilted = hand3d([true, true, true, true], 'out', 1.1);
    tilted[4] = { ...tilted[8], z: tilted[8].z + 0.03 };
    expect(pinchGap(flat(w), w)).toBeLessThan(0.1);
    expect(pinchGap(flat(tilted), tilted)).toBeLessThan(0.1);
    for (const tilt of [0, 1.1]) {
      const open = hand3d([true, true, true, true], 'out', tilt);
      expect(pinchGap(flat(open), open)).toBeGreaterThan(PINCH.open);
    }
  });

  it('sees a pinch with the finger pads, when the two tips cross', () => {
    const w = hand3d([true, true, true, true], 'out');
    w[4] = { x: w[8].x + 0.004, y: w[8].y - 0.022, z: 0 };
    w[3] = { x: w[4].x - 0.02, y: w[4].y - 0.015, z: 0 };
    expect(pinchGap(flat(w), w)).toBeLessThan(0.2);
  });

  it('is not fooled by fingers that are open towards the camera', () => {
    const w = hand3d([true, true, true, true], 'out');
    w[4] = { ...w[8], z: w[8].z + 0.07 };
    expect(pinchGap(flat(w), w)).toBeGreaterThan(PINCH.close);
  });
});