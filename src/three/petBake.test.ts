import { describe, expect, it } from 'vitest';
import { BALD, bakeMesh, COLOR_RANGE, packMesh, type BakeBlob } from './petBake';

const ball = (o: Partial<BakeBlob>): BakeBlob => ({
  ell: true, bone: 0, inv: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], a: [0, 0, 0], b: [0, 0, 0], r: [0.3, 0.2, 0.3], center: [0, 0, 0],
  rad: 0.3, r1: 0, r2: 0, k: 0.05, fur: 1, feather: 0, color: [1, 0.9, 0.8], ...o,
});
const bake = (...blobs: BakeBlob[]) => bakeMesh({ cell: 0.04, bones: 2, blobs, paints: [], clears: [] });
/** A long thin shape next to it, on its own bone: the case where skipping far-away grid points could go wrong. */
const ear = ball({ bone: 1, inv: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -0.35, 0, 1], center: [0, 0.35, 0], r: [0.06, 0.3, 0.05] });

describe('pet meshes', () => {
  it('are closed surfaces, also where shapes blend together', () => {
    const { index } = bake(ball({}), ear);
    const edges = new Map<string, number>();
    for (let i = 0; i < index.length; i += 3)
      for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
        const key = [index[i + a], index[i + b]].sort((x, y) => x - y).join('-');
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    expect(edges.size).toBeGreaterThan(100);
    expect([...edges.values()].every((n) => n === 2)).toBe(true);
  });

  it('keep bone weights adding up to 1 and colours intact when packed', () => {
    const mesh = bake(ball({}), ear);
    const packed = packMesh(mesh);
    for (let v = 0; v < mesh.furLen.length; v++) {
      expect(packed.skinWeight.subarray(v * 4, v * 4 + 4).reduce((a, b) => a + b, 0)).toBe(255);
      for (let c = 0; c < 3; c++) expect((packed.color[v * 4 + c] / 65535) * COLOR_RANGE).toBeCloseTo(mesh.color[v * 3 + c], 4);
    }
  });

  it('list the triangles that grow fur first, and lose none', () => {
    const mesh = bake(ball({}), ball({ ...ear, fur: 0 }));
    const { index, furry } = packMesh(mesh);
    const hairy = (i: number) => [0, 1, 2].some((k) => mesh.furLen[index[i + k]] >= BALD);
    expect(furry).toBeGreaterThan(0);
    expect(furry).toBeLessThan(index.length);
    for (let i = 0; i < index.length; i += 3) expect(hairy(i)).toBe(i < furry);
    const list = (a: ArrayLike<number>) => Array.from({ length: a.length / 3 }, (_, t) => `${a[t * 3]},${a[t * 3 + 1]},${a[t * 3 + 2]}`).sort();
    expect(list(index)).toEqual(list(mesh.index));
  });

  it('carry feather data only for feathered pets', () => {
    expect(packMesh(bake(ball({}))).fCenter).toBeNull();
    expect(packMesh(bake(ball({ feather: 1, fur: 0 }))).fCenter).not.toBeNull();
  });
});
