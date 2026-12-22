/** Pure hand-shape recognition from the 21 hand landmarks (no DOM, easy to test). */
export type HandShape = 'none' | 'open' | 'point' | 'fist' | 'thumbsUp' | 'peace' | 'pinch';

export type P = { x: number; y: number };
export const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);

/** Recognise a static hand shape. Distances are measured from the wrist, so it works at any hand angle. */
export function classifyHand(pts: P[], size: number): Exclude<HandShape, 'pinch' | 'none'> {
  const w = pts[0];
  // A finger is straight when its tip is clearly further from the wrist than its middle joint.
  const ext = (tip: number, pip: number) => dist(pts[tip], w) > dist(pts[pip], w) * 1.12;
  const index = ext(8, 6), middle = ext(12, 10), ring = ext(16, 14), pinky = ext(20, 18);
  const fingers = +index + +middle + +ring + +pinky;
  const thumbOut = dist(pts[4], pts[9]) > size * 0.8 && dist(pts[4], pts[5]) > size * 0.45;
  if (fingers >= 4 || (fingers === 3 && thumbOut)) return 'open';
  if (index && middle && !ring && !pinky) return 'peace';
  if (index && !middle && !ring && !pinky) return 'point';
  if (fingers === 0 && thumbOut && pts[4].y < pts[5].y - size * 0.25) return 'thumbsUp';
  return 'fist';
}
