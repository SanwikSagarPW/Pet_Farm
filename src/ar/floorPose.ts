import * as THREE from 'three';
import { onFrame, ORDER } from '../frameLoop';
import { perf, quality } from '../quality';
import { Beat, wholePictures } from './beat';
import { picture } from './camera';
import type { FloorFrame, FloorResult } from './floor.worker';
import type { Hole } from './floorTracker';
import type { TurnHistory } from './motion';
import { vision } from './vision';

/** Never guess further ahead than this (seconds). */
const MAX_LEAD = 0.12;
/** Slower than this (m/s) is measuring noise, not walking. */
const STILL = 0.05;
/** An answer takes a few ms. After this long (ms) the worker is stuck: start a new one, but not forever. */
const STUCK = 4000;
const MAX_RESTARTS = 3;

/** Where the phone is above the floor, from the last floor check: moved on to the picture on screen, and calmed. */
export class FloorPose {
  private last: Omit<FloorResult, 'id' | 'spots'> = { at: 0, x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, agreed: 0 };
  private readonly goal = new THREE.Vector3();

  restart(height: number) {
    this.last = { ...this.last, y: height, vx: 0, vy: 0, vz: 0, agreed: 0 };
  }

  set(r: Omit<FloorResult, 'id' | 'spots'>) {
    this.last = r;
  }

  /** Glides `position` to where the phone was at `at`. */
  move(position: THREE.Vector3, at: number, dt: number) {
    const { x, y, z, vx, vy, vz } = this.last;
    const sure = Math.min(1, Math.max(0, Math.hypot(vx, vy, vz) / STILL - 1));
    const lead = Math.min(MAX_LEAD, Math.max(0, (at - this.last.at) / 1000)) * sure;
    this.goal.set(x + vx * lead, y + vy * lead, z + vz * lead);
    // Millimetres of noise are smoothed away, real steps are followed at once.
    return position.lerp(this.goal, 1 - Math.exp(-dt * (5 + position.distanceTo(this.goal) * 1500)));
  }
}

export interface FloorTracking {
  pose: FloorPose;
  /** Spots on the floor being followed (x, z pairs), and whether they agree. */
  spots: Float32Array;
  steady: boolean;
  restart: (height: number) => void;
  stop: () => void;
}

/** The parts of the picture covered by hands: they move by themselves. */
function handHoles(): Hole[] {
  const { view, uvScale, uvOffset } = vision;
  return vision.hands.map(({ pts, size }) => {
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const p of pts) {
      l = Math.min(l, p.x);
      t = Math.min(t, p.y);
      r = Math.max(r, p.x);
      b = Math.max(b, p.y);
    }
    const pad = size * 0.3;
    const u = (x: number) => ((x - view.left) / view.width) * uvScale[0] + uvOffset[0];
    const v = (y: number) => ((y - view.top) / view.height) * uvScale[1] + uvOffset[1];
    return [u(l - pad), v(t - pad), u(r + pad), v(b + pad)];
  });
}

/**
 * Follows the floor in the camera picture at a steady rate, in its own worker. Without workers or on a
 * floor with nothing to see, the pose simply stays put and the motion sensors do what they can.
 */
export function trackFloor(video: HTMLVideoElement, turns: TurnHistory, height: number): FloorTracking {
  const beat = new Beat();
  const turn = new THREE.Quaternion();
  // Older Safari can't read pictures inside a worker.
  const reader = typeof OffscreenCanvas === 'function' ? null : document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  let worker: Worker | null = null;
  let restart: number | null = height;
  let last: FloorResult | null = null;
  let id = 0, valid = 0, seen = -1;
  let busy = false;
  /** ms the worker has had a picture, counted only while the game runs (NaN = it has none). */
  let waited = NaN;
  let restarts = 0;

  const tracking: FloorTracking = {
    pose: new FloorPose(),
    spots: new Float32Array(0),
    steady: false,
    restart: (h) => {
      restart = height = h;
      if (last) last = { ...last, y: h };
      valid = id + 1; // answers still on their way are about the old surface
      tracking.pose.restart(h);
      tracking.steady = false;
    },
    stop: () => {
      stopLoop();
      worker?.terminate();
      worker = null;
    },
  };

  const look = async () => {
    const W = video.videoWidth, H = video.videoHeight;
    const s = Math.min(1, quality.vision.floorSize / Math.max(W, H));
    const width = Math.round(W * s), rows = Math.round(H * s);
    const frame: Omit<FloorFrame, 'picture'> = { id: ++id, turn: turns.sample(picture.at, turn).toArray(), at: picture.at, holes: handHoles(), restart, place: last && [last.x, last.z] };
    restart = null;
    try {
      const bmp = await createImageBitmap(video, { resizeWidth: width, resizeHeight: rows, resizeQuality: 'medium' });
      if (!worker) return bmp.close();
      if (!reader) {
        waited = 0;
        return worker.postMessage({ ...frame, picture: bmp }, [bmp]);
      }
      const { canvas } = reader;
      if (canvas.width !== width || canvas.height !== rows) Object.assign(canvas, { width, height: rows });
      reader.drawImage(bmp, 0, 0);
      bmp.close();
      const data = reader.getImageData(0, 0, width, rows);
      waited = 0;
      worker.postMessage({ ...frame, picture: data }, [data.data.buffer]);
    } catch {
      // The camera is changing: try the next picture, without forgetting a restart.
      restart ??= frame.restart;
      busy = false;
    }
  };

  const stopLoop = onFrame(ORDER.floor, (now, dt) => {
    waited += dt * 1000;
    if (waited > STUCK) replace('no answer');
    if (busy || !worker || picture.count === seen || turns.empty || video.readyState < 2 || !video.videoWidth) return;
    const every = wholePictures(quality.vision.floorMs * perf.visionSlowdown);
    const due = beat.due(now, every);
    // Take turns with the hand and people models, so no single picture gets all the work.
    if (due < 1 || (vision.usedPicture === picture.count && !vision.everyPicture && due < 1.4)) return;
    seen = picture.count;
    beat.take(now, every);
    busy = true;
    void look();
  });

  const open = () => {
    worker = new Worker(new URL('./floor.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<FloorResult>) => {
      busy = false;
      waited = NaN;
      if (data.id < valid) return;
      last = data;
      tracking.pose.set(data);
      tracking.spots = data.spots;
      tracking.steady = data.agreed > 0;
    };
    worker.onerror = (e) => replace(e.message);
  };
  /** A new worker goes on from the last known place. */
  const replace = (why: string) => {
    worker?.terminate();
    worker = null;
    tracking.steady = busy = false;
    waited = NaN;
    if (++restarts > MAX_RESTARTS) {
      console.info('Floor tracking unavailable, using motion sensors only', why);
      return tracking.stop();
    }
    restart ??= last?.y ?? height;
    valid = id + 1;
    open();
  };

  tracking.pose.restart(height);
  try {
    open();
  } catch (e) {
    console.info('Floor tracking unavailable, using motion sensors only', e);
    stopLoop();
  }
  return tracking;
}
