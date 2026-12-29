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
import { classifyHand, dist, fingerBend, PINCH, PinchLatch, reachEdge, ShapeVote, type HandShape } from './gestures';
import { onFrame, ORDER } from '../frameLoop';
import { viewport } from '../utils/screenRect';
import { vision, type TrackedHand } from './vision';

/** Pointer id used for real-hand input, so UI can tell a pinch from a finger touch. */
export const HAND_POINTER_ID = 7001;

/** Live cursor state for the on-screen hand marker (read every frame, no React re-renders). */
export const handCursor = { visible: false, x: 0, y: 0, pinching: false, closeness: 0, /** Thumb, index, middle, ring and little finger. */ tips: [] as { x: number; y: number }[] };

/** Fingertip landmarks, thumb first. */
const TIPS = [4, 8, 12, 16, 20];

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

function targetAt(x: number, y: number) {
  const el = document.elementFromPoint(x, y);
  const button = el?.closest('button');
  if (button) return button;
  // Include the gaps between cards and a little space above and below the basket.
  for (const [dx, dy] of [[0, 24], [0, -48], [0, -72], [-20, 0], [20, 0]]) {
    const item = document.elementFromPoint(x + dx, y + dy)?.closest('[data-food]:enabled');
    if (item) return item;
  }
  return el;
}

function fire(type: string, x: number, y: number, el: Element | null) {
  if (!el) return null;
  const init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: HAND_POINTER_ID, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1 };
  el.dispatchEvent(type.startsWith('pointer') ? new PointerEvent(type, init) : new MouseEvent(type, init));
  return el;
}

export function startHandInput() {
  const latch = new PinchLatch();
  let active: TrackedHand | undefined;
  let hover: Element | null = null;
  const highlight = (el: Element | null) => {
    if (el === hover) return;
    hover?.removeAttribute('data-hand-hover');
    hover = el;
    hover?.setAttribute('data-hand-hover', '');
  };
  /** The food last pointed at: closing the fingers moves the aim a little, which mustn't miss it. */
  let near = { el: null as Element | null, t: 0, x: 0, y: 0 };
  let downEl: Element | null = null;
  let downAt = { x: 0, y: 0, t: 0 };
  let moved = 0;
  let cx = NaN, cy = NaN;
  const vote = new ShapeVote();
  let lostAt = -Infinity;
  let livelyAt = -Infinity;
  /** Since when the fingers are outside the screen (0 = they aren't). */
  let outside = 0;
  let firedShape: HandShape = 'none';
  const palmPrev = { x: NaN, y: NaN };
  // Wave: count left/right direction changes of an open hand.
  const wave = { dir: 0, anchor: 0, flips: [] as number[], cooldown: 0 };
  // Clap: two hands coming together quickly.
  const clap = { far: -Infinity, cooldown: 0 };

  const emit = (type: GestureType, x: number, y: number) => window.dispatchEvent(new CustomEvent<GestureDetail>('ar-gesture', { detail: { type, x, y } }));

  const cancel = () => {
    if (downEl) fire('pointercancel', cx, cy, downEl);
    if (active) lostAt = performance.now();
    downEl = null;
    active = undefined;
    outside = 0;
    latch.cancel();
    highlight(null);
    near.el = null;
    handCursor.visible = handCursor.pinching = handState.present = false;
    vision.active = false;
    vote.reset();
    handState.shape = firedShape = 'none';
    handState.speed = handState.held = handState.still = 0;
    palmPrev.x = cx = cy = NaN;
    wave.flips.length = wave.dir = 0;
    clap.far = -Infinity;
  };

  const palmOf = (h: TrackedHand) => {
    let x = 0, y = 0;
    for (const i of [0, 5, 9, 13, 17]) {
      x += h.pts[i].x;
      y += h.pts[i].y;
    }
    return { x: x / 5, y: y / 5 };
  };

  /** Where the hand points right now, pulled in from the screen edges. */
  const aim = (h: TrackedHand) => {
    const x = (h.pts[4].x + h.pts[8].x) / 2, y = (h.pts[4].y + h.pts[8].y) / 2;
    return { x, y, tx: reachEdge(x, viewport.width, 36), ty: reachEdge(y, viewport.height, 88) };
  };
  const steer = (tx: number, ty: number) => {
    const gap = Number.isNaN(cx) ? 0 : Math.hypot(tx - cx, ty - cy);
    const k = Math.min(1, 0.55 + gap / 60);
    cx = Number.isNaN(cx) ? tx : cx + (tx - cx) * k;
    cy = Number.isNaN(cy) ? ty : cy + (ty - cy) * k;
    handCursor.x = cx;
    handCursor.y = cy;
  };
  const drag = () => {
    moved = Math.max(moved, Math.hypot(cx - downAt.x, cy - downAt.y));
    fire('pointermove', cx, cy, downEl);
  };

  /** Between two looks of the hand model: keep the cursor and what it carries moving with the hand. */
  const glide = (h: TrackedHand) => {
    handState.palm = palmOf(h);
    if (latch.pending || !handCursor.visible) return; // fingers are opening or closing: hold still
    const { tx, ty } = aim(h);
    if (Math.hypot(tx - cx, ty - cy) < 0.5) return;
    steer(tx, ty);
    if (latch.closed) drag();
  };

  const loop = () => {
    const now = performance.now();
    const hands = vision.hands.filter((h) => now - h.seenAt < 900 && h.size >= 12);
    // Keep ownership through size/order changes. Never let a second hand release a drag.
    let h = hands.find((hand) => hand.id === active?.id);
    if (active && (!h || h.seenAt - active.seenAt >= 900)) cancel();
    h ??= hands.reduce<TrackedHand | undefined>((best, hand) => !best || hand.size > best.size ? hand : best, undefined);
    if (!h) return;
    if (h === active) return glide(h);
    if (!active && now - lostAt > 1500) latch.forget();
    const dt = active ? Math.min(0.3, Math.max(0.001, (h.seenAt - active.seenAt) / 1000)) : 0.033;
    active = h;
    wave.cooldown -= dt;
    clap.cooldown -= dt;

    // Clap: both hands far apart, then palms meet within half a second.
    if (hands.length >= 2 && !latch.closed && !hover) {
      const a = palmOf(hands[0]), b = palmOf(hands[1]);
      const s = (hands[0].size + hands[1].size) / 2;
      const d = dist(a, b) / Math.max(1, s);
      if (d > 1.8) clap.far = now;
      else if (d < 1.0 && now - clap.far < 500 && clap.cooldown <= 0) {
        clap.cooldown = 1;
        clap.far = -Infinity;
        emit('clap', (a.x + b.x) / 2, (a.y + b.y) / 2);
      }
    }

    const { x, y, tx, ty } = aim(h);
    if (x < -20 || y < -20 || x > viewport.width + 20 || y > viewport.height + 20) {
      // A held food waits a moment at the edge: one bad reading, or a hand coming right back, doesn't drop it.
      outside ||= now;
      if (!latch.closed || now - outside > 400) cancel();
      return;
    }
    outside = 0;
    const indexCurled = h.world ? fingerBend(h.world, 0) > 2.1 : dist(h.pts[8], h.pts[0]) < dist(h.pts[6], h.pts[0]) * 0.95;
    const wasClosed = latch.closed;
    // Fingertips outside the picture are guesses: keep holding, or not holding, until they are back.
    const pinching = h.pinchSeen ? latch.sample(h.pinch, indexCurled, dt, handState.speed) : wasClosed;
    // Opening fingers move the midpoint. Drop at the last held position, not the spread fingertips.
    if (!wasClosed || (pinching && !latch.pending)) steer(tx, ty);
    handCursor.visible = true;
    handCursor.tips = TIPS.map((i) => h.pts[i]);
    handCursor.closeness = Math.max(0, Math.min(1, (PINCH.close + 0.3 - h.pinch) / 0.3));

    let target = wasClosed && pinching ? null : targetAt(cx, cy);
    if (target?.matches('[data-food]')) near = { el: target, t: now, x: cx, y: cy };
    else if (!wasClosed && pinching && near.el && now - near.t < 500 && Math.hypot(cx - near.x, cy - near.y) < 80) target = near.el;
    highlight(!pinching && target?.matches('button:enabled') ? target : null);
    if (!wasClosed && pinching) {
      moved = 0;
      downAt = { x: cx, y: cy, t: now };
      downEl = fire('pointerdown', cx, cy, target);
    } else if (wasClosed && !pinching) {
      fire('pointerup', cx, cy, downEl);
      // Children hold on for long and wobble: like a finger, letting go on the same button presses it.
      const press = downEl?.matches('button') || (moved < 36 && now - downAt.t < 1000);
      if (downEl && target === downEl && press && !downEl.hasAttribute('data-food')) fire('click', cx, cy, downEl);
      downEl = null;
    } else if (pinching) drag();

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
    // Quick checks while something happens and shortly after, slower ones for a resting hand to stay cool.
    if (latch.closed || latch.pending || h.pinch < 0.55 || handState.speed > 0.6) livelyAt = now;
    vision.active = now - livelyAt < 1000;
    handState.still = handState.speed < 0.9 ? handState.still + dt : 0;

    let raw: HandShape = pinching ? 'pinch' : latch.pending || !h.tipsSeen ? 'none' : classifyHand(h.pts, size, h.world, handState.shape);
    // Over a card or button a hand is choosing something, unless it clearly shows a trick.
    if (hover && raw !== 'peace' && raw !== 'thumbsUp') raw = 'none';
    // Thumb and index together with the other fingers up is a pinch, not a flat hand to hop on.
    if (raw === 'open' && h.pinch < PINCH.close) raw = 'none';
    if (vote.add(raw, dt, pinching || (!!hover && raw === 'none'))) {
      handState.shape = vote.shape;
      handState.held = 0;
    }
    handState.held += dt;
    // Shapes that mean something on their own fire once, after being held a moment.
    const s = handState.shape;
    if (s === raw && s !== firedShape && handState.held > 0.35 && (s === 'thumbsUp' || s === 'peace' || s === 'fist')) {
      firedShape = s;
      emit(s, palm.x, palm.y);
    }
    if (s !== 'thumbsUp' && s !== 'peace' && s !== 'fist') firedShape = s;

    // Wave: an open hand swinging left-right at least three times. A fast swing blurs the picture, so
    // moments where the shape can't be read don't count against it.
    const waving = (s === 'open' || s === 'none') && (raw === 'open' || raw === 'none');
    if (waving && (s === 'open' || wave.flips.length) && Math.abs(vx) > size * 0.01) {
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
    if (!waving) wave.flips.length = wave.dir = 0;
    if (wave.flips.length >= 3 && wave.cooldown <= 0) {
      wave.flips.length = 0;
      wave.cooldown = 2.5;
      emit('wave', palm.x, palm.y);
    }

    if (s === 'open' && raw === 'open') {
      window.dispatchEvent(new CustomEvent<HandHoverDetail>('ar-hand', { detail: { x: h.pts[9].x, y: h.pts[9].y, speed: speed * size } }));
    }
  };
  const stop = onFrame(ORDER.hands, loop);

  return () => {
    stop();
    cancel();
  };
}