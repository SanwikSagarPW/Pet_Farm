import { describe, expect, it } from 'vitest';
import { biteShapes, MAX_BITES } from './bites';

const apple = { min: { x: -0.15, y: 0, z: -0.15 }, max: { x: 0.15, y: 0.3, z: 0.15 } };
/** Share of the food's box that is still there. */
const left = (count: number, total: number, grains = false) => {
  const bites = biteShapes(apple, count, total, grains);
  let kept = 0;
  const n = 14;
  for (let i = 0; i < n ** 3; i++) {
    const p = [i % n, Math.floor(i / n) % n, Math.floor(i / n / n)].map((v) => ((v + 0.5) / n) * 0.3);
    if (!bites.some((b) => Math.hypot(p[0] - 0.15 - b.x, p[1] - b.y, p[2] - 0.15 - b.z) < b.r)) kept++;
  }
  return kept / n ** 3;
};

describe('bite marks', () => {
  it('takes more away with every bite but leaves something for the last one', () => {
    const sizes = [0, 1, 2, 3].map((n) => left(n, 4));
    expect(sizes[0]).toBe(1);
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeLessThan(sizes[i - 1] - 0.03);
    expect(sizes[3]).toBeGreaterThan(0.2);
  });

  it('takes bigger bites when there are only two', () => {
    expect(left(1, 2)).toBeLessThan(left(1, 4));
  });

  it('never needs more holes than the shader has room for', () => {
    expect(biteShapes(apple, 99, 4).length).toBeLessThanOrEqual(MAX_BITES);
  });
});
