/**
 * Turns the child's real hand (seen by the camera) into game input:
 *  - Pinch (thumb + index together) = press. It is sent as normal pointer events at the
 *    fingertips, so grabbing food, dragging it to the bowl, tapping props, the tray and
 *    buttons all work exactly like touch.
 *  - Waving an open hand over the pet = petting (an 'ar-hand' event the 3D scene listens to).
 *  - Hand shapes and motions (open palm, point, fist, thumbs up, peace, wave, clap) are
 *    recognised from the 21 landmarks and published in `handState` / 'ar-gesture' events,
 *    so the pet can hop onto an open palm, follow a pointing finger, do tricks, nap, etc.
 */
import { classifyHand, dist, fingerBend, type HandShape } from './gestures';
import { onFrame, ORDER } from '../frameLoop';
import { vision, type TrackedHand } from './vision';

/** Pointer id used for real-hand input, so UI can tell a pinch from a finger touch. */
export const HAND_POINTER_ID = 7001;
const POINTER_ID = HAND_POINTER_ID;
// Measured on real hands (3D ratio): pinched ≈ 0.10–0.15, relaxed or moving ≥ 0.34, open 0.5–0.9.
const PINCH_ON = 0.24;
const PINCH_OFF = 0.4;

/** Live cursor state for the on-screen hand marker (read every frame, no React re-renders). */
export const handCursor = { visible: false, x: 0, y: 0, pinching: false, closeness: 0, tips: [] as { x: number; y: number }[] };

export interface HandHoverDetail {
  x: number;
  y: number;
  /** Hand speed in CSS px per second. */
  speed: number;
}

export type { HandShape } from './gestures';
export type GestureType = 'thumbsUp' | 'peace' | 'fist' | 'wave' | 'clap';

/** What the main hand is doing right now (read every frame by the 3D scene). */
export const handState = {
  present: false,
  shape: 'none' as HandShape,
  /** Seconds the current shape has been held. */
  held: 0,
  /** Seconds the hand has been (nearly) still. */
  still: 0,
  /** Palm centre, index fingertip, hand size, all in CSS px. */
  palm: { x: 0, y: 0 },
  tip: { x: 0, y: 0 },
  size: 0,
  /** Palm speed in hand-sizes per second. */
  speed: 0,
};

export interface GestureDetail {
  type: GestureType;
  x: number;
  y: number;
}

function primaryHand(hands: TrackedHand[]) {
  // The biggest hand on screen is the closest one: that's the one playing.
  return hands.reduce<TrackedHand | null>((best, h) => (!best || h.size > best.size ? h : best), null);
}

function fire(type: string, x: number, y: number, target?: Element | null) {
  const el = target ?? document.elementFromPoint(x, y);
  if (!el) return null;
  const init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: POINTER_ID, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 };
  el.dispatchEvent(type.startsWith('pointer') ? new PointerEvent(type, init) : new MouseEvent(type, init));
  return el;
}

export function startHandInput() {
  let pinching = false;
  let downEl: Element | null = null;
  let downAt = { x: 0, y: 0, t: 0 };
  let moved = 0;
  let last = { x: 0, y: 0, t: performance.now() };
  let cx = NaN, cy = NaN;
  let prevT = performance.now();
  // Shape recognition is debounced: a new shape must be seen for a few frames in a row.
  let candidate: HandShape = 'none';
  let candidateFor = 0;
  let firedShape: HandShape = 'none';
  const palmPrev = { x: NaN, y: NaN };
  // Wave: count left/right direction changes of an open hand.
  const wave = { dir: 0, anchor: 0, flips: [] as number[], cooldown: 0 };
  // Clap: two hands coming together quickly.
  const clap = { far: 0, cooldown: 0 };

  const emit = (type: GestureType, x: number, y: number) => window.dispatchEvent(new CustomEvent<GestureDetail>('ar-gesture', { detail: { type, x, y } }));

  const release = (x: number, y: number) => {
    if (!pinching) return;
    pinching = false;
    // Like a real finger, a pinch keeps talking to the element it started on (implicit capture).
    const upEl = fire('pointerup', x, y, downEl);
    const overEl = document.elementFromPoint(x, y);
    // A short pinch without much movement is a tap.
    if (downEl && moved < 28 && performance.now() - downAt.t < 700 && upEl && overEl && (overEl === downEl || downEl.contains(overEl))) fire('click', x, y, downEl);
    downEl = null;
  };

  const palmOf = (h: TrackedHand) => {
    let x = 0, y = 0;
    for (const i of [0, 5, 9, 13, 17]) {
      x += h.pts[i].x;
      y += h.pts[i].y;
    }
    return { x: x / 5, y: y / 5 };
  };

  const loop = () => {
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(1e-3, (now - prevT) / 1000));
    prevT = now;
    wave.cooldown -= dt;
    clap.cooldown -= dt;

    // Clap: both hands far apart, then palms meet within half a second.
    const hands = vision.hands;
    if (hands.length >= 2) {
      const a = palmOf(hands[0]), b = palmOf(hands[1]);
      const s = (hands[0].size + hands[1].size) / 2;
      const d = dist(a, b) / Math.max(1, s);
      if (d > 1.8) clap.far = now;
      else if (d < 1.0 && now - clap.far < 500 && clap.cooldown <= 0) {
        clap.cooldown = 1;
        clap.far = 0;
        emit('clap', (a.x + b.x) / 2, (a.y + b.y) / 2);
      }
    }

    const h = primaryHand(hands);
    if (!h) {
      if (pinching) release(cx, cy);
      handCursor.visible = false;
      handState.present = false;
      handState.shape = 'none';
      handState.held = handState.still = 0;
      candidate = firedShape = 'none';
      palmPrev.x = NaN;
      wave.flips.length = 0;
      cx = cy = NaN;
      return;
    }
    // Cursor sits between the thumb tip and the index tip, where things are "held".
    const tx = (h.pts[4].x + h.pts[8].x) / 2, ty = (h.pts[4].y + h.pts[8].y) / 2;
    // Glide between tracker updates, but catch up at once on fast moves (no rubber-band lag).
    const gap = Number.isNaN(cx) ? 0 : Math.hypot(tx - cx, ty - cy);
    const k = Math.min(1, 0.55 + gap / 60);
    cx = Number.isNaN(cx) ? tx : cx + (tx - cx) * k;
    cy = Number.isNaN(cy) ? ty : cy + (ty - cy) * k;
    handCursor.visible = true;
    handCursor.x = cx;
    handCursor.y = cy;
    handCursor.tips = [h.pts[4], h.pts[8]];
    handCursor.closeness = Math.max(0, Math.min(1, (PINCH_OFF + 0.1 - h.pinch) / (PINCH_OFF + 0.1 - PINCH_ON)));

    // In a fist the thumb can rest on the curled index finger: that is not a pinch.
    const indexCurled = h.world ? fingerBend(h.world, 0) > 2.1 : dist(h.pts[8], h.pts[0]) < dist(h.pts[6], h.pts[0]) * 0.95;
    // Hysteresis: easy to start a pinch, and it doesn't flicker off while dragging.
    if (!pinching && h.pinch < PINCH_ON && !indexCurled) {
      pinching = true;
      moved = 0;
      downAt = { x: cx, y: cy, t: now };
      downEl = fire('pointerdown', cx, cy);
    } else if (pinching && h.pinch > PINCH_OFF) {
      release(cx, cy);
    } else if (pinching) {
      moved = Math.max(moved, Math.hypot(cx - downAt.x, cy - downAt.y));
      fire('pointermove', cx, cy, downEl);
    }
    handCursor.pinching = pinching;

    // ---- Hand shape + motion ----
    const palm = palmOf(h);
    const size = Math.max(1, h.size);
    const speed = Number.isNaN(palmPrev.x) ? 0 : dist(palm, palmPrev) / dt / size;
    const vx = Number.isNaN(palmPrev.x) ? 0 : palm.x - palmPrev.x;
    palmPrev.x = palm.x;
    palmPrev.y = palm.y;
    handState.present = true;
    handState.palm = palm;
    handState.tip = h.pts[8];
    handState.size = size;
    handState.speed += (speed - handState.speed) * 0.35;
    handState.still = handState.speed < 0.9 ? handState.still + dt : 0;

    const raw: HandShape = pinching ? 'pinch' : classifyHand(h.pts, size, h.world);
    if (raw === candidate) candidateFor += dt;
    else {
      candidate = raw;
      candidateFor = 0;
    }
    if (candidateFor > 0.12 && candidate !== handState.shape) {
      handState.shape = candidate;
      handState.held = 0;
    }
    handState.held += dt;
    // Shapes that mean something on their own fire once, after being held a moment.
    const s = handState.shape;
    if (s !== firedShape && handState.held > 0.35 && (s === 'thumbsUp' || s === 'peace' || s === 'fist')) {
      firedShape = s;
      emit(s, palm.x, palm.y);
    }
    if (s !== 'thumbsUp' && s !== 'peace' && s !== 'fist') firedShape = s;

    // Wave: an open hand swinging left-right at least three times.
    if (s === 'open' && Math.abs(vx) > size * 0.01) {
      const dir = Math.sign(vx);
      if (wave.dir === 0) {
        wave.dir = dir;
        wave.anchor = palm.x;
      } else if (dir !== wave.dir && Math.abs(palm.x - wave.anchor) > size * 0.3) {
        wave.dir = dir;
        wave.anchor = palm.x;
        wave.flips.push(now);
      }
    }
    while (wave.flips.length && now - wave.flips[0] > 1600) wave.flips.shift();
    if (s !== 'open') wave.flips.length = 0;
    if (wave.flips.length >= 3 && wave.cooldown <= 0) {
      wave.flips.length = 0;
      wave.cooldown = 2.5;
      emit('wave', palm.x, palm.y);
    }

    if (!pinching) {
      const sp = Math.hypot(cx - last.x, cy - last.y) / Math.max(1e-3, (now - last.t) / 1000);
      window.dispatchEvent(new CustomEvent<HandHoverDetail>('ar-hand', { detail: { x: h.pts[9].x, y: h.pts[9].y, speed: sp } }));
    }
    last = { x: cx, y: cy, t: now };
  };
  const stop = onFrame(ORDER.hands, loop);

  return () => {
    stop();
    if (pinching) release(cx, cy);
    handCursor.visible = false;
    handState.present = false;
    handState.shape = 'none';
  };
}