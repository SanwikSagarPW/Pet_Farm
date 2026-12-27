import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { bakeMeshes, geo, mergeStatic, mesh, pivot, skinParts, toonParts, vivid } from './toon';

const point = (g: THREE.BufferGeometry, name: string, i: number) => new THREE.Vector3().fromBufferAttribute(g.attributes[name] as THREE.BufferAttribute, i);

/** Six times the enclosed volume; every triangle must also face the way its normals say. */
function checkedVolume(g: THREE.BufferGeometry) {
  let sum = 0;
  for (let i = 0; i < g.index!.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => g.index!.getX(i + k));
    const [p, q, r] = [a, b, c].map((v) => point(g, 'position', v));
    const face = q.clone().sub(p).cross(r.clone().sub(p));
    expect(face.dot(point(g, 'normal', a))).toBeGreaterThan(0);
    sum += p.dot(q.clone().cross(r));
  }
  return sum;
}

describe('merged models', () => {
  it('have cylinders that are closed and face outwards', () => {
    for (const [top, seg] of [[1, 48], [0.8, 12], [1, 6]]) {
      const volume = checkedVolume(geo.cylinder(top, seg)) / 6;
      const ideal = (Math.PI / 3) * (1 + top + top * top);
      expect(volume).toBeLessThanOrEqual(ideal);
      expect(volume).toBeGreaterThan(ideal * 0.88);
    }
  });

  it('keep place, direction and colour, also when merged twice', () => {
    const inner = pivot([1, 0, 0], mesh(geo.box(), '#5B4334', [0, 2, 0], [1, 3, 1], [0, 0, Math.PI / 2]));
    mergeStatic(inner);
    const g = bakeMeshes(pivot([5, 5, 5], inner), toonParts(inner));
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    [-0.5, 1.5, -0.5].forEach((v, i) => expect(min.getComponent(i)).toBeCloseTo(v, 4));
    [2.5, 2.5, 0.5].forEach((v, i) => expect(max.getComponent(i)).toBeCloseTo(v, 4));
    const want = vivid('#5B4334'), got = new THREE.Color().fromBufferAttribute(g.attributes.color as THREE.BufferAttribute, 7);
    for (const c of ['r', 'g', 'b'] as const) expect(got[c]).toBeCloseTo(want[c], 4);
    checkedVolume(g.clone().translate(-1, -2, 0));
  });

  it('leave out only faces lying on the ground', () => {
    const plank = mesh(geo.box(), '#FFFFFF', [0, 0.5, 0]), roof = mesh(geo.box(), '#FFFFFF', [0, 3, 0]);
    const g = bakeMeshes(pivot([0, 0, 0], plank, roof), [plank, roof] as never, { onGround: true });
    expect(g.index!.count / 3).toBe(12 + 12 - 2);
    expect(g.attributes.position.count).toBe(24 + 24 - 4);
    expect(Math.max(...g.index!.array)).toBe(g.attributes.position.count - 1);
  });

  it('let every part follow the group it was in', () => {
    const wing = pivot([1, 0, 0], mesh(geo.box(), '#FF0000')), body = pivot([0, 0, 0], mesh(geo.box(), '#00FF00'), wing);
    const root = pivot([0, 0, 0], body);
    const bones: THREE.Object3D[] = [];
    const g = skinParts(root, toonParts(root), bones);
    expect(bones).toEqual([body, wing]);
    expect(toonParts(root)).toHaveLength(0);
    for (let i = 0; i < g.attributes.position.count; i++) expect(bones[g.attributes.skinIndex.getX(i)]).toBe(g.attributes.color.getX(i) > 0.5 ? wing : body);
  });
});
