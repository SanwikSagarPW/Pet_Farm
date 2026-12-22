import { describe, expect, it } from 'vitest';
import { pickTier } from './quality';
import { bakeMesh, type BakeBlob } from './three/petBake';

describe('pickTier', () => {
  it('never gives a phone the desktop workload, however good its specs look', () => {
    expect(pickTier({ mobile: true, cores: 8, memory: 8 })).toBe('mid');
    expect(pickTier({ mobile: true, cores: 6 })).toBe('mid'); // iPhone: memory is not reported
    expect(pickTier({ mobile: true, cores: 8, memory: 3 })).toBe('low');
    expect(pickTier({ mobile: true, cores: 4, memory: 4 })).toBe('low');
  });
  it('spots budget phones by their graphics chip, even with 8 cores and 4 GB', () => {
    const phone = { mobile: true, cores: 8, memory: 4 };
    for (const gpu of ['PowerVR Rogue GE8320', 'Mali-G52 MC2', 'Adreno (TM) 610', 'ANGLE (ARM, Mali-G51, OpenGL ES 3.2)']) expect(pickTier({ ...phone, gpu })).toBe('low');
    for (const gpu of ['Adreno (TM) 740', 'Mali-G710', 'Apple GPU', '']) expect(pickTier({ ...phone, gpu })).toBe('mid');
  });
  it('keeps full quality for real computers only', () => {
    expect(pickTier({ mobile: false, cores: 16, memory: 8 })).toBe('high');
    expect(pickTier({ mobile: false, cores: 4, memory: 8 })).toBe('mid');
    expect(pickTier({ mobile: false, cores: 2 })).toBe('low');
  });
});

describe('bakeMesh', () => {
  const ball = (bone: number, x: number): BakeBlob => ({
    ell: true, bone, inv: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, 0, 0, 1], a: [x, 0, 0], b: [x, 0, 0], r: [0.2, 0.2, 0.2], center: [x, 0, 0],
    rad: 0.2, r1: 0, r2: 0, k: 0.05, fur: 1, feather: 0, color: [1, 1, 1],
  });
  it('makes one closed surface, facing outwards, skinned to the right bones', () => {
    const m = bakeMesh({ cell: 0.03, bones: 2, blobs: [ball(0, -0.15), ball(1, 0.15)], paints: [], clears: [] });
    const edges = new Map<string, number>();
    let volume = 0;
    for (let i = 0; i < m.index.length; i += 3) {
      const [a, b, c] = m.index.slice(i, i + 3);
      for (const [p, q] of [[a, b], [b, c], [c, a]]) edges.set(`${p}-${q}`, (edges.get(`${p}-${q}`) ?? 0) + 1);
      const [A, B, C] = [a, b, c].map((v) => m.position.slice(v * 3, v * 3 + 3));
      volume += (A[0] * (B[1] * C[2] - B[2] * C[1]) + A[1] * (B[2] * C[0] - B[0] * C[2]) + A[2] * (B[0] * C[1] - B[1] * C[0])) / 6;
    }
    // Closed: every edge is matched by its neighbour running the other way.
    for (const e of edges.keys()) expect(edges.has(e.split('-').reverse().join('-'))).toBe(true);
    // Outward-facing triangles enclose a positive volume, about that of the two overlapping balls.
    expect(volume).toBeGreaterThan(0.05);
    expect(volume).toBeLessThan(0.075);
    for (let v = 0; v < m.position.length / 3; v++) if (m.position[v * 3] > 0.2) expect(m.skinIndex[v * 4]).toBe(1);
  });
});