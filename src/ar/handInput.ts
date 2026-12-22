/**
 * Turns the child's real hand (seen by the camera) into game input:
 *  - Pinch (thumb + index together) = press. It is sent as normal pointer events at the
 *    fingertips, so grabbing food, dragging it to the bowl, tapping props, the tray and
 *    buttons all work exactly like touch.
 *  - Waving an open hand over the pet = petting (an 'ar-hand' event the 3D scene listens to).
 */
import { vision, type TrackedHand } from './vision';

/** Pointer id used for real-hand input, so UI can tell a pinch from a finger touch. */
export const HAND_POINTER_ID = 7001;
const POINTER_ID = HAND_POINTER_ID;
const PINCH_ON = 0.3;
const PINCH_OFF = 0.46;

/** Live cursor state for the on-screen hand marker (read every frame, no React re-renders). */
export const handCursor = { visible: false, x: 0, y: 0, pinching: false, closeness: 0, tips: [] as { x: number; y: number }[] };

export interface HandHoverDetail {
  x: number;
  y: number;
  /** Hand speed in CSS px per second. */
  speed: number;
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
  let raf = 0;
  let pinching = false;
  let downEl: Element | null = null;
  let downAt = { x: 0, y: 0, t: 0 };
  let moved = 0;
  let last = { x: 0, y: 0, t: performance.now() };
  let cx = NaN, cy = NaN;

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

  const loop = () => {
    raf = requestAnimationFrame(loop);
    const h = primaryHand(vision.hands);
    const now = performance.now();
    if (!h) {
      if (pinching) release(cx, cy);
      handCursor.visible = false;
      cx = cy = NaN;
      return;
    }
    // Cursor sits between the thumb tip and the index tip, where things are "held".
    const tx = (h.pts[4].x + h.pts[8].x) / 2, ty = (h.pts[4].y + h.pts[8].y) / 2;
    cx = Number.isNaN(cx) ? tx : cx + (tx - cx) * 0.6;
    cy = Number.isNaN(cy) ? ty : cy + (ty - cy) * 0.6;
    handCursor.visible = true;
    handCursor.x = cx;
    handCursor.y = cy;
    handCursor.tips = [h.pts[4], h.pts[8]];
    handCursor.closeness = Math.max(0, Math.min(1, (PINCH_OFF + 0.1 - h.pinch) / (PINCH_OFF + 0.1 - PINCH_ON)));

    // Hysteresis: easy to start a pinch, and it doesn't flicker off while dragging.
    if (!pinching && h.pinch < PINCH_ON) {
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

    if (!pinching) {
      const dt = Math.max(1e-3, (now - last.t) / 1000);
      const speed = Math.hypot(cx - last.x, cy - last.y) / dt;
      window.dispatchEvent(new CustomEvent<HandHoverDetail>('ar-hand', { detail: { x: h.pts[9].x, y: h.pts[9].y, speed } }));
    }
    last = { x: cx, y: cy, t: now };
  };
  loop();

  return () => {
    cancelAnimationFrame(raf);
    if (pinching) release(cx, cy);
    handCursor.visible = false;
  };
}
