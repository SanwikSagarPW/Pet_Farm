import { describe, expect, it } from 'vitest';
import { classifyHand } from './gestures';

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
});
