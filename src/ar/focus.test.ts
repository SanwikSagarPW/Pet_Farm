import { describe, expect, it, vi } from 'vitest';

vi.mock('./vision', () => ({ vision: { hands: [] } }));
vi.mock('./camera', () => ({ automatic: () => ({}) }));

import { FocusAim, sensorPoint } from './focus';

describe('sensorPoint', () => {
  const close = (p: { x: number; y: number }, x: number, y: number) => {
    expect(p.x).toBeCloseTo(x);
    expect(p.y).toBeCloseTo(y);
  };
  const hand = { x: 0.2, y: 0.9 };

  it('turns the point with the phone, because the sensor lies sideways in it', () => {
    close(sensorPoint(hand, 480, 640, 0), 0.9, 0.8);
    close(sensorPoint(hand, 640, 480, 90), 0.2, 0.9);
    close(sensorPoint(hand, 640, 480, 270), 0.8, 0.1);
    close(sensorPoint(hand, 480, 640, 180), 0.1, 0.2);
  });

  it('handles tablets whose sensor is upright in landscape', () => {
    close(sensorPoint(hand, 640, 480, 0), 0.2, 0.9);
  });

  it('allows for a 16:9 picture being the middle of a 4:3 sensor', () => {
    close(sensorPoint({ x: 0, y: 0.5 }, 720, 1280, 0), 0.5, 0.875);
  });
});

describe('FocusAim', () => {
  it('focuses at once on a new hand, then only after a real move, once the hand rests and the lens is settled', () => {
    const aim = new FocusAim();
    expect(aim.next(null, 0)).toBeNull();
    expect(aim.next({ x: 0.3, y: 0.7 }, 10)).toEqual({ x: 0.3, y: 0.7 });
    expect(aim.next({ x: 0.6, y: 0.7 }, 200)).toBeNull();
    expect(aim.next({ x: 0.33, y: 0.7 }, 2000)).toBeNull();
    expect(aim.next({ x: 0.5, y: 0.7 }, 2100)).toBeNull();
    expect(aim.next({ x: 0.6, y: 0.7 }, 2300)).toBeNull();
    expect(aim.next({ x: 0.61, y: 0.7 }, 2750)).toEqual({ x: 0.61, y: 0.7 });
  });

  it('keeps focus through a short tracking drop, then goes back to the middle once', () => {
    const aim = new FocusAim();
    aim.next({ x: 0.3, y: 0.7 }, 0);
    expect(aim.next(null, 1000)).toBeNull();
    expect(aim.next(null, 3000)).toEqual({ x: 0.5, y: 0.5 });
    expect(aim.next(null, 9000)).toBeNull();
    expect(aim.next({ x: 0.3, y: 0.7 }, 9100)).toEqual({ x: 0.3, y: 0.7 });
  });
});
