/** Where a mouth takes its bites out of a food. Pure maths, so it can be tested without a GPU. */
export const MAX_BITES = 12;

interface Bounds {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

/** From the top down, taking turns left and right: sideways place (-1..1) and height (0..1). */
const PLACES: [number, number][] = [[0.62, 0.92], [-0.6, 0.78], [0.35, 0.5], [-0.3, 0.3]];

/**
 * Round holes for the first `count` of `total` bites. Every bite is three overlapping balls, which
 * leaves the wavy edge of teeth. Fewer bites in total are bigger ones.
 */
export function biteShapes({ min, max }: Bounds, count: number, total: number, grains = false) {
  const cx = (min.x + max.x) / 2, cz = (min.z + max.z) / 2;
  const hx = (max.x - min.x) / 2, h = max.y - min.y, hz = (max.z - min.z) / 2;
  const r = Math.max(hx, h / 2) * (grains ? 0.62 : 0.52) * (total <= 2 ? 1.35 : 1);
  const out: { x: number; y: number; z: number; r: number }[] = [];
  for (const [px, py] of PLACES.slice(0, Math.min(count, PLACES.length)))
    for (const k of [-1, 0, 1]) {
      const side = Math.sign(px);
      out.push({ x: cx + px * hx + k * r * 0.5 * side, y: min.y + py * h - k * r * 0.5 + (k === 0 ? -r * 0.12 : 0), z: cz + hz * 0.35, r: r * (k === 0 ? 0.86 : 0.72) });
    }
  return out;
}
