import { describe, expect, it } from 'vitest';
import { fitGrid } from './fitGrid';

describe('food grid', () => {
  it.each([[288, 330], [358, 640], [540, 190], [812, 270], [1100, 600]])('keeps all 18 foods inside %i x %i', (w, h) => {
    const g = fitGrid(18, w, h, 6);
    const rows = Math.ceil(18 / g.cols);
    expect(rows * g.height + (rows - 1) * 6).toBeLessThanOrEqual(h);
    expect(g.cols * g.thumb + (g.cols - 1) * 6).toBeLessThanOrEqual(w);
    expect(g.thumb).toBeGreaterThanOrEqual(34);
  });

  it('uses more columns on wide screens than on tall ones', () => {
    expect(fitGrid(18, 800, 300, 6).cols).toBeGreaterThan(fitGrid(18, 300, 800, 6).cols);
  });
});
