import { perf } from './quality';

/**
 * The game's ONE animation loop. Everything that needs to run each frame (vision input, hand
 * gestures, cursor, 3D render, card previews) subscribes here and runs in a fixed order, at
 * the capped frame rate. With no subscribers nothing runs at all.
 */
export const ORDER = { picture: -1, vision: 0, floor: 0.5, hands: 1, cursor: 2, render: 3, cards: 4 } as const;

type FrameFn = (now: number, dt: number) => void;
let subs: Array<{ fn: FrameFn; order: number }> = [];
let raf = 0;
let last = 0;
let due = 0;
let lastXR = -1e9;

function run(now: number) {
  const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
  last = now;
  for (const s of subs) s.fn(now, dt);
}

function tick() {
  raf = subs.length ? requestAnimationFrame(tick) : 0;
  const now = performance.now();
  if (now - lastXR < 200 || now < due - 3) return;
  // Stay on the beat, unless we fell behind.
  due = Math.max(now, due + 1000 / perf.fps);
  run(now);
}

/** Runs `fn` every frame until the returned function is called. */
export function onFrame(order: number, fn: FrameFn) {
  const sub = { fn, order };
  subs = [...subs, sub].sort((a, b) => a.order - b.order);
  if (!raf) {
    last = 0;
    raf = requestAnimationFrame(tick);
  }
  return () => {
    subs = subs.filter((s) => s !== sub);
  };
}

/** WebXR has its own frame clock (the page's may pause), so the XR render drives the loop there. */
export function pumpFromXR() {
  lastXR = performance.now();
  run(lastXR);
}