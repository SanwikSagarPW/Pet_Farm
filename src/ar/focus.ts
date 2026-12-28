/**
 * Keeps the camera sharp on the child's hand. Left alone, a phone focuses on the middle of the
 * picture, which is usually the floor behind the hand. Here the camera chip's own continuous
 * autofocus is told where the hand is, so nothing is computed on the page and focus never locks.
 */
import { onFrame, ORDER } from '../frameLoop';
import { automatic } from './camera';
import { vision } from './vision';

export interface Point {
  x: number;
  y: number;
}

const CENTRE: Point = { x: 0.5, y: 0.5 };
/** The chip looks at an area 1/8 of the picture wide: smaller moves than this stay inside it. */
const MOVED = 0.1;
/** Refocusing blurs the picture for a moment, which would lose a moving hand: wait until it has stayed this close, this long (ms). */
const RESTING = 0.04;
const REST = 400;
/** Lenses need about this long to settle. Asking more often makes them hunt back and forth. */
const SETTLE = 700;
/** Tracking drops out briefly all the time: only then give focus back to the whole scene. */
const GONE = 2500;

/**
 * From a point in the upright picture to one on the camera sensor (both 0..1 from the top left).
 * Chrome on Android passes the point to the sensor as it is, but the sensor lies sideways in a
 * phone, and a 16:9 picture is only the middle strip of a 4:3 sensor.
 */
export function sensorPoint({ x, y }: Point, width: number, height: number, screenAngle: number): Point {
  const upright = height > width;
  let turn = (450 - screenAngle) % 360;
  // Some tablets have the sensor the other way round.
  if ((turn % 180 === 90) !== upright) turn = (turn + 270) % 360;
  const p = turn === 90 ? { x: y, y: 1 - x } : turn === 180 ? { x: 1 - x, y: 1 - y } : turn === 270 ? { x: 1 - y, y: x } : { x, y };
  const strip = Math.min(1, (4 / 3) / (Math.max(width, height) / Math.min(width, height)));
  return { x: p.x, y: 0.5 + (p.y - 0.5) * strip };
}

/** Decides when the camera should be told about a new place, and when to leave the lens alone. */
export class FocusAim {
  private aimed: Point | null = null;
  private at = -Infinity;
  private seen = -Infinity;
  private rest: Point = CENTRE;
  private restAt = -Infinity;

  /** `hand` is where the hand is now (null = not in view). Returns where to focus, or null for no change. */
  next(hand: Point | null, now: number): Point | null {
    if (hand) {
      this.seen = now;
      if (Math.hypot(hand.x - this.rest.x, hand.y - this.rest.y) > RESTING) {
        this.rest = { x: hand.x, y: hand.y };
        this.restAt = now;
      }
      if (this.aimed && (now - this.restAt < REST || now - this.at < SETTLE || Math.hypot(hand.x - this.aimed.x, hand.y - this.aimed.y) < MOVED)) return null;
      this.at = now;
      return (this.aimed = { x: hand.x, y: hand.y });
    }
    if (!this.aimed || now - this.seen < GONE) return null;
    this.aimed = null;
    return CENTRE;
  }
}

/** The palm in the camera picture: a bigger, steadier thing to focus on than the fingertips. */
function palmInPicture(now: number): Point | null {
  let best = null;
  for (const h of vision.hands) if (now - h.seenAt < 400 && (!best || h.size > best.size)) best = h;
  if (!best) return null;
  let x = 0, y = 0;
  for (const i of [0, 5, 9, 13, 17]) {
    x += best.pts[i].x / 5;
    y += best.pts[i].y / 5;
  }
  const { view, uvScale, uvOffset } = vision;
  const inside = (v: number) => Math.min(1, Math.max(0, v));
  return {
    x: inside(((x - view.left) / view.width) * uvScale[0] + uvOffset[0]),
    y: inside(((y - view.top) / view.height) * uvScale[1] + uvOffset[1]),
  };
}

/** Phones that can't be told where to focus (iPhones, Firefox) keep their own autofocus. */
export function startHandFocus(video: HTMLVideoElement) {
  const known = navigator.mediaDevices.getSupportedConstraints() as Record<string, boolean>;
  if (!known.pointsOfInterest || !/Android/i.test(navigator.userAgent)) return () => undefined;
  let track: MediaStreamTrack | undefined;
  let aim = new FocusAim();
  let usable = false;
  let busy = false;
  return onFrame(ORDER.hands, (now) => {
    const current = (video.srcObject as MediaStream | null)?.getVideoTracks()[0];
    if (current !== track) {
      // The camera was reopened: it has forgotten where to focus.
      track = current;
      aim = new FocusAim();
      usable = track?.getSettings().facingMode !== 'user';
    }
    if (!track || !usable || busy || track.readyState !== 'live' || !video.videoWidth) return;
    const point = aim.next(palmInPicture(now), now);
    if (!point) return;
    const modes = automatic(track);
    if (modes.focusMode !== 'continuous') {
      usable = false; // a lens that can't move
      return;
    }
    const target = track;
    const spot = sensorPoint(point, video.videoWidth, video.videoHeight, screen.orientation?.angle ?? 0);
    busy = true;
    target
      .applyConstraints({ advanced: [{ ...modes, pointsOfInterest: [spot] } as MediaTrackConstraintSet] })
      .catch((e) => {
        console.info('This camera cannot focus on a chosen spot', e);
        if (track === target) usable = false;
      })
      .finally(() => (busy = false));
  });
}
