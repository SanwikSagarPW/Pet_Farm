/**
 * On-device computer vision for AR (nothing leaves the device):
 *  - a person segmenter, smoothed over time, so real people stay in front of the pet world;
 *  - a hand tracker (21 points per hand), used both to cut out hands precisely and to let
 *    children play with their real hands (see handInput.ts).
 * Frames come from the camera <video> (camera / floor modes) or from the WebXR camera image.
 * The models run in one Web Worker (vision.worker.ts) on the GPU when possible, so the game never stutters.
 * (A worker per model was measured too: 12-19 MB more memory, and hands were not tracked any faster.)
 *
 * Results describe a picture that is already a little old. Each one remembers when it was taken and
 * where the phone was pointing, so hands and people are moved to where they are in the picture on screen.
 */

import * as THREE from 'three';
import { onFrame, ORDER } from '../frameLoop';
import { perf, quality } from '../quality';
import { screenRect, viewport } from '../utils/screenRect';
import { Beat, wholePictures } from './beat';
import { picture } from './camera';
import { dist, HandCheck, pinchGap, type P3 } from './gestures';
import { fitFrame, HandMotion, turnWarp, type TurnHistory } from './motion';
import { PERSON_SIZE, type Box, type Picture, type RawHand, type VisionInit, type VisionResult } from './visionCore';

// Our own copy first (works offline / behind CDN blocks, cached by the service worker), then the CDN.

const WASM = [`${import.meta.env.BASE_URL}mediapipe`, 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm'];
const SEG_MODEL = `${import.meta.env.BASE_URL}models/selfie_segmenter.tflite`;
const HAND_MODEL = `${import.meta.env.BASE_URL}models/hand_landmarker.task`;

export interface TrackedHand {
  id: number;
  seenAt: number;
  /** 21 landmarks in CSS pixels. They keep moving between camera checks, so read them every frame. */
  pts: { x: number; y: number }[];
  /** Thumb–index distance divided by palm length (small = pinching, see pinchGap). Not smoothed, so it doesn't lag. */
  pinch: number;
  /** Hand size in CSS pixels (wrist to middle knuckle). */
  size: number;
  /** 21 landmarks in metres around the hand's centre (true 3D shape), when available. */
  world: P3[] | null;
  /** 'Left' / 'Right' as reported by the model ('' if unknown). */
  side: string;
  /** Fingertips outside the camera picture are only guessed: thumb and index, and any of the five. */
  pinchSeen: boolean;
  tipsSeen: boolean;
  /** 1 = seen just now, down to 0 when it hasn't been found for a while. */
  strength: number;
}

/** When a camera picture was taken, where the phone pointed, and which part of it is searched for hands. */
class Shot {
  at = 0;
  readonly turn = new THREE.Quaternion();
  /** The phone's direction is known (motion sensors or WebXR). */
  turned = false;
  /** left, top, width, height in 0..1. */
  readonly crop: Box = [0, 0, 1, 1];
  copy(s: Shot) {
    this.at = s.at;
    this.turn.copy(s.turn);
    this.turned = s.turned;
    s.crop.forEach((v, i) => (this.crop[i] = v));
  }
}

interface HandTrack {
  id: number;
  motion: HandMotion;
  check: HandCheck;
  shot: Shot;
  side: string;
  /** How often it was seen. A single sighting may be a mistake (a toy, a pattern on the floor). */
  sightings: number;
  shown: TrackedHand;
}
let nextId = 0;

/** Any device that can run WebAssembly can play with real hands; `quality.vision` sets how hard it works. */
export const visionAllowed = () => typeof WebAssembly === 'object' && typeof createImageBitmap === 'function';

/** Which models to run on a camera frame. */
interface Plan {
  hands: boolean;
  seg: boolean;
}
type Backend = (hand: Picture | null, body: Picture | null) => void;

/** Look for hands a little beyond what is on screen, so they are followed as they come and go. */
const CROP_MARGIN = 0.06;

/** A hand the model didn't report, while it did report another one, is kept this long (ms). */
const KEEP = 300;

const v3 = new THREE.Vector3();
const step = { x: 0, y: 0 };

class Vision {
  /** The latest person mask. `box` is the part of it a person covers; `shot` is the picture it belongs to. */
  readonly person = { seen: false, data: null as Uint8Array<ArrayBuffer> | null, w: 0, h: 0, version: 0, box: [0, 0, 0, 0] as Box, shot: new Shot() };
  /** Called when a picture is taken for the person mask, so the GPU can keep its colours for the edges. */
  onPersonShot: (() => void) | null = null;
  /** imageUv = screenUv * uvScale + uvOffset (screen uv: 0..1 from the top-left of the view, image = whole camera picture). */
  readonly uvScale = [1, 1];
  readonly uvOffset = [0, 0];
  hands: TrackedHand[] = [];
  running = false;
  /** The hand moves or pinches: look at the quicker of the two steady rates. Set by handInput.ts. */
  active = false;
  /** Last frame cost in ms, measured inside the worker – for tuning. */
  readonly timings = { hands: 0, seg: 0 };
  /** Where the picture is on screen (CSS px). */
  view = { left: 0, top: 0, width: 1, height: 1 };

  private backend: Backend | null = null;
  /** True when the models run on the main thread (browsers without module workers). */
  mainThread = false;
  /** Typical cost of each model in ms, so slow devices are never flooded with frames. */
  private readonly cost = { hands: 0, seg: 0 };
  private readonly runs = { hands: 0, seg: 0 };
  private readonly beats = { hands: new Beat(), seg: new Beat() };
  private readonly every = { hands: 100, seg: 100 };
  private segReady = false;
  /** Which processor each model runs on, e.g. 'hands:GPU seg:GPU' (for tuning). */
  delegates = '';
  private video: HTMLVideoElement | null = null;
  private xr = false;
  private stopLoop: (() => void) | null = null;
  private pending: Plan | null = null;
  private seenPicture = -1;
  private analysed = -1;
  /** Camera picture size, scaled so its long side is 640: the unit all smoothing is tuned in. */
  private refW = 640;
  private refH = 480;
  /** The picture on screen now, and the one being analysed (there is never more than one). */
  private readonly now = new Shot();
  private readonly flight = new Shot();
  private turns: TurnHistory | null = null;
  private projection: THREE.Matrix4 | null = null;
  private readonly warp = new THREE.Matrix3();
  private readonly spare: ArrayBuffer[] = [];
  private tracks: HandTrack[] = [];
  private lostAt = 0;
  private busy = false;
  private loading: Promise<void> | null = null;
  private worker: Worker | null = null;
  private idleTimer = 0;

  /**
   * Starts loading ahead of time, when the child is about to play and the connection can take it.
   * Not on the weakest phones: about 100 MB more while the food cards are still loading is too much there.
   */
  prewarm() {
    const net = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (quality.tier === 'low' || !visionAllowed() || net?.saveData || /2g|3g/.test(net?.effectiveType ?? '')) return;
    this.load().catch(() => undefined); // tried again when AR starts
  }

  /**
   * The models and their runtime are by far the biggest thing in memory. They stay loaded between
   * rounds, but go when the game is left in the background or nobody has used AR for a while.
   */
  private unload() {
    if (this.running || !this.worker || !this.backend) return;
    this.worker.terminate();
    this.worker = this.backend = this.loading = null;
    this.busy = this.segReady = false;
  }

  private unloadIn(ms: number) {
    clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => this.unload(), ms);
  }

  constructor() {
    document.addEventListener('visibilitychange', () => this.unloadIn(document.hidden ? 20_000 : 180_000));
  }

  /** Resolves once hands work (the person mask follows a moment later). Rejects if this device can't run them. */
  load() {
    const init: VisionInit = { wasm: WASM.map((u) => new URL(u, location.href).href), segModel: new URL(SEG_MODEL, location.href).href, handModel: new URL(HAND_MODEL, location.href).href, segment: quality.vision.personMs > 0, hands: quality.vision.hands };
    this.loading ??= this.loadWorker(init).catch((e) => {
      console.info('Vision worker unavailable, running on the main thread', e);
      return this.loadMain(init);
    });
    this.loading.catch(() => (this.loading = null));
    return this.loading;
  }

  private loadWorker(init: VisionInit) {
    return new Promise<void>((resolve, reject) => {
      const w = new Worker(new URL('./vision.worker.ts', import.meta.url), { type: 'module' });
      this.worker = w;
      let ready = false;
      const fail = (e: unknown) => {
        if (this.worker !== w) return;
        this.busy = false;
        if (ready) return console.info('Person mask unavailable, hands still work', e);
        w.terminate();
        this.worker = null;
        reject(e);
      };
      w.onerror = fail;
      w.onmessage = (e: MessageEvent) => {
        const m = e.data;
        if (m.type === 'result') {
          for (const b of m.back as ArrayBuffer[]) this.recycle(b);
          this.onResult(m as VisionResult);
        }
        else if (m.type === 'error') fail(new Error(m.message));
        else {
          this.segReady = !!m.seg;
          this.delegates = m.delegates ?? '';
          if (ready) return;
          ready = true;
          this.backend = (hand, body) => {
            const spare = body ? this.memory(PERSON_SIZE * PERSON_SIZE) : undefined;
            const moved: Transferable[] = spare ? [spare] : [];
            for (const p of [hand, body]) if (p) moved.push(p instanceof ImageData ? p.data.buffer : p);
            w.postMessage({ type: 'frame', hand, body, spare }, moved);
          };
          resolve();
          // Hands first, so play can start sooner; the person mask loads while they already work.
          if (init.segment) w.postMessage({ type: 'init', ...init, hands: 0 });
        }
      };
      w.postMessage({ type: 'init', ...init, segment: false });
    });
  }

  /** Fallback for browsers without module workers: same models, gentler frame rate. */
  private async loadMain(init: VisionInit) {
    const { createVisionCore } = await import('./visionCore');
    const core = createVisionCore();
    // Everything shares one thread here, so only a fast computer also gets the person mask.
    await core.init({ ...init, hands: 1, segment: init.segment && quality.tier === 'high' });
    this.mainThread = true;
    this.segReady = core.hasSeg();
    this.delegates = core.delegates();
    this.backend = async (hand, body) => {
      // Let the frame that asked for this finish drawing first.
      await new Promise((r) => setTimeout(r));
      try {
        this.onResult(core.process(hand, body, body ? this.memory(PERSON_SIZE * PERSON_SIZE) : undefined));
      } catch (error) {
        console.warn('Vision frame failed', error);
        this.busy = false;
      } finally {
        for (const p of [hand, body]) {
          if (p && 'close' in p) p.close();
          else if (p) this.recycle(p.data.buffer);
        }
      }
    };
  }

  /** Memory for pictures and masks is used again and again, so nothing piles up for the garbage collector. */
  memory(bytes: number) {
    const i = this.spare.findIndex((b) => b.byteLength === bytes);
    return i < 0 ? new ArrayBuffer(bytes) : this.spare.splice(i, 1)[0];
  }

  private recycle(b: ArrayBuffer) {
    if (b.byteLength && this.spare.push(b) > 6) this.spare.shift();
  }

  /**
   * Decides what is worth analysing right now, or null for nothing. With no hand in view the
   * tracker only glances now and then; with nobody in view the person mask almost stops. On
   * phones the two models never share a frame, which keeps the GPU load even.
   */
  private plan(now: number): Plan | null {
    if (this.busy) return null;
    const v = quality.vision;
    const slow = perf.visionSlowdown * (this.mainThread ? 2 : 1);
    const following = now - this.lostAt < 1200;
    const { every, beats } = this;
    // An active hand keeps its exact average rate, even when that isn't a whole number of pictures.
    every.hands = following && this.active ? Math.max(v.activeMs * slow, this.cost.hands * 1.4) : wholePictures(Math.max((following ? v.handMs : v.idleMs) * slow, this.cost.hands * 1.4));
    every.seg = wholePictures(Math.max((this.person.seen ? v.personMs : 500) * slow, this.cost.seg * 1.4));
    // How overdue each model is (1 = due now).
    const h = beats.hands.due(now, every.hands), s = this.segReady ? beats.seg.due(now, every.seg) : 0;
    if (h < 1 && s < 1) return null;
    if (h >= 1 && s >= 1 && v.together) return { hands: true, seg: true };
    return h >= s ? { hands: true, seg: false } : { hands: false, seg: true };
  }

  private start(plan: Plan, now: number) {
    this.busy = true;
    this.flight.copy(this.now);
    if (plan.hands) this.beats.hands.take(now, this.every.hands);
    if (plan.seg) {
      this.beats.seg.take(now, this.every.seg);
      this.onPersonShot?.();
    }
  }

  /** The last camera picture a model looked at (picture.count), so other work can use the ones in between. */
  get usedPicture() {
    return this.analysed;
  }

  /** Hands are checked on every picture, so there are none in between. */
  get everyPicture() {
    return this.running && this.active && this.every.hands < 40;
  }

  /** The camera <video> in camera / floor modes (used to sharpen the mask edges), else null. */
  get guide() {
    return this.video;
  }

  /** Floor AR: the motion sensors' history and the 3D camera's lens, to follow turns of the phone. */
  setTurns(turns: TurnHistory | null, projection: THREE.Matrix4 | null) {
    this.turns = turns;
    this.projection = projection;
  }

  /** Camera / floor modes: read frames from the camera video. */
  async startVideo(video: HTMLVideoElement) {
    await this.load();
    this.stop();
    this.video = video;
    this.xr = false;
    this.running = true;
    this.stopLoop = onFrame(ORDER.vision, (now) => {
      if (video.readyState < 2 || !video.videoWidth) return;
      if (picture.count !== this.seenPicture) {
        this.seenPicture = picture.count;
        this.now.at = picture.at;
        this.now.turned = !!this.turns && !this.turns.empty;
        if (this.now.turned) this.turns!.sample(picture.at, this.now.turn);
        this.updateVideoMapping(video);
        this.follow();
      }
      // The models may still have been busy when this picture came: it is worth a look until the next one.
      if (picture.count === this.analysed) return;
      const plan = this.plan(now);
      if (!plan) return;
      this.analysed = picture.count;
      this.start(plan, now);
      void this.grab(video, plan);
    });
  }

  private resizeOk = true;
  /**
   * Copies the camera picture, scaled down on the GPU. Hands: only the visible part, so every pixel
   * counts. People: the whole picture (the model is less sure of a cropped one), in exactly the size
   * the model works in.
   */
  private async grab(video: HTMLVideoElement, plan: Plan) {
    const W = video.videoWidth, H = video.videoHeight;
    const [x, y, w, h] = this.flight.crop;
    let images: (ImageBitmap | null)[] = [];
    try {
      if (this.resizeOk) {
        const [hw, hh] = fitFrame(w * W, h * H, quality.vision.frameSize);
        images = await Promise.all([
          plan.hands ? createImageBitmap(video, x * W, y * H, w * W, h * H, { resizeWidth: hw, resizeHeight: hh, resizeQuality: 'low' }) : null,
          plan.seg ? createImageBitmap(video, { resizeWidth: PERSON_SIZE, resizeHeight: PERSON_SIZE, resizeQuality: 'medium' }) : null,
        ]).catch(() => ((this.resizeOk = false), []));
      }
      if (!images.length) {
        // Older browsers can't scale while copying: hand over the whole picture.
        [0, 0, 1, 1].forEach((v, i) => (this.flight.crop[i] = v));
        images = await Promise.all([plan.hands, plan.seg].map((on) => (on ? createImageBitmap(video) : null)));
      }
      if (this.running && this.backend && this.video === video) return this.backend(images[0], images[1]);
    } catch {
      /* the camera is changing or closing: just try the next frame */
    }
    images.forEach((b) => b?.close());
    this.busy = false;
  }

  /** WebXR mode: frames are pushed from the XR camera image (see WebXRRig). */
  async startXR() {
    await this.load();
    this.stop();
    this.xr = true;
    this.running = true;
    this.uvScale[0] = this.uvScale[1] = 1;
    this.uvOffset[0] = this.uvOffset[1] = 0;
    [0, 0, 1, 1].forEach((v, i) => (this.now.crop[i] = v));
  }

  /** WebXR: called at the start of every AR frame with the phone's direction and lens. */
  frameXR(turn: THREE.Quaternion, projection: THREE.Matrix4) {
    if (!this.running || !this.xr) return;
    this.now.at = performance.now();
    this.now.turn.copy(turn);
    this.now.turned = true;
    this.projection = projection;
    this.view = { left: 0, top: 0, width: viewport.width, height: viewport.height };
    this.follow();
  }

  /** What the XR rig should read back from this camera frame (paced to the device, never queued up), or null. */
  wantsFrame() {
    this.pending = this.running && this.xr ? this.plan(performance.now()) : null;
    return this.pending;
  }

  /** Call when the read-back starts. Hand the pictures (null = not wanted or failed) to the returned function when they arrive. */
  beginFrame(cameraW: number, cameraH: number) {
    this.setReference(cameraW, cameraH);
    this.start(this.pending!, performance.now());
    this.pending = null;
    return (hand: ImageData | null, body: ImageData | null) => {
      if ((hand || body) && this.running && this.xr && this.backend) this.backend(hand, body);
      else this.busy = false;
    };
  }

  stop() {
    this.running = this.active = false;
    this.unloadIn(180_000);
    this.stopLoop?.();
    this.stopLoop = null;
    this.person.seen = false;
    this.video = null;
    this.busy = false;
    this.hands = [];
    this.tracks = [];
    this.seenPicture = this.analysed = -1;
  }

  // -------------------------------------------------------------------------------------

  private setReference(w: number, h: number) {
    this.refW = (640 * w) / Math.max(w, h);
    this.refH = (640 * h) / Math.max(w, h);
  }

  /** The video is shown with object-fit: cover, so work out which part of it is on screen. */
  private updateVideoMapping(video: HTMLVideoElement) {
    const r = (this.view = screenRect(video));
    const s = Math.max(r.width / video.videoWidth, r.height / video.videoHeight);
    const size = [r.width / (video.videoWidth * s), r.height / (video.videoHeight * s)];
    for (const i of [0, 1]) {
      this.uvScale[i] = size[i];
      this.uvOffset[i] = (1 - size[i]) / 2;
      this.now.crop[i] = Math.max(0, this.uvOffset[i] - CROP_MARGIN);
      this.now.crop[i + 2] = 1 - 2 * this.now.crop[i];
    }
    this.setReference(video.videoWidth, video.videoHeight);
  }

  /** Moves a point (0..1 of the view) from one picture to another: how the turning phone shifted the world. */
  private carry(p: THREE.Vector3, m: THREE.Matrix3 | null) {
    if (!m) return p;
    p.setZ(1).applyMatrix3(m);
    return p.set(p.x / p.z, p.y / p.z, 1);
  }

  /** How the view shifted between two pictures, or null when the phone's direction isn't known. */
  shift(from: Shot, to: Shot, out: THREE.Matrix3) {
    return from.turned && to.turned && this.projection ? turnWarp(out, this.projection, from.turn, to.turn) : null;
  }

  /** Where a point of the view on screen now was in the person mask's picture (null = same place). */
  personShift(out: THREE.Matrix3) {
    return this.shift(this.now, this.person.shot, out);
  }

  /** Moves every hand to where it is in the picture on screen right now. */
  private follow() {
    const { view: V, uvScale: S, uvOffset: O } = this;
    const now = performance.now();
    for (const tr of this.tracks) {
      const { motion: m, shown } = tr;
      shown.strength = Math.min(1, Math.max(0, 1 - (now - shown.seenAt - 300) / 350));
      m.lead((this.now.at - tr.shot.at) / 1000, step);
      const warp = this.shift(tr.shot, this.now, this.warp);
      for (let i = 0; i < 21; i++) {
        v3.x = ((m.cx + m.shape[i * 2] + step.x) / this.refW - O[0]) / S[0];
        v3.y = ((m.cy + m.shape[i * 2 + 1] + step.y) / this.refH - O[1]) / S[1];
        this.carry(v3, warp);
        shown.pts[i].x = V.left + v3.x * V.width;
        shown.pts[i].y = V.top + v3.y * V.height;
      }
      shown.size = Math.hypot(shown.pts[0].x - shown.pts[9].x, shown.pts[0].y - shown.pts[9].y);
    }
  }

  private learnCost(model: 'hands' | 'seg', ms: number) {
    this.timings[model] = ms;
    // The first runs include one-off GPU warm-up: don't let them slow the pacing down.
    if (++this.runs[model] <= 3) return;
    const c = Math.min(ms, 200);
    this.cost[model] = this.cost[model] ? this.cost[model] * 0.85 + c * 0.15 : c;
  }

  private onResult(r: VisionResult) {
    this.busy = false;
    if (!this.running) return;
    if (r.error) {
      console.warn('Vision frame failed', r.error);
      return;
    }
    if (r.hands) {
      this.learnCost('hands', r.timings.hands);
      this.updateHands(r.hands, performance.now());
    }
    if (r.mask) {
      this.learnCost('seg', r.timings.seg);
      const p = this.person;
      if (p.data) this.recycle(p.data.buffer);
      p.data = r.mask;
      p.seen = r.person;
      p.w = r.mw;
      p.h = r.mh;
      p.box = r.box;
      p.shot.copy(this.flight);
      p.version++;
    }
  }

  private updateHands(raw: RawHand[], now: number) {
    // The category score describes left vs right, not detection confidence.
    raw = raw.filter((r) => r.p.length === 63 && r.p.every(Number.isFinite));
    if (!raw.length) {
      // Keep the last hands for a moment so one missed frame doesn't drop a held food.
      if (now - this.lostAt > 700) this.hands = this.tracks = [];
      return;
    }
    this.lostAt = now;
    const { refW: sx, refH: sy, uvScale: S, uvOffset: O } = this;
    const [cx, cy, cw, ch] = this.flight.crop;
    // Where each known hand should be in this picture, after the phone turned and the hand moved on.
    const free = this.tracks.map((tr) => {
      const m = tr.motion;
      const warp = this.shift(tr.shot, this.flight, this.warp);
      if (warp) {
        this.carry(v3.set((m.cx / sx - O[0]) / S[0], (m.cy / sy - O[1]) / S[1], 1), warp);
        m.carry((v3.x * S[0] + O[0]) * sx, (v3.y * S[1] + O[1]) * sy);
      }
      m.lead((this.flight.at - tr.shot.at) / 1000, step);
      return { tr, x: m.cx + step.x, y: m.cy + step.y };
    });
    // Keep each hand on its own track (and filters) even when the model lists them in a different order.
    const next: HandTrack[] = [];
    for (const r of raw) {
      for (let i = 0; i < 63; i += 3) {
        r.p[i] = cx + r.p[i] * cw;
        r.p[i + 1] = cy + r.p[i + 1] * ch;
      }
      const px = ((r.p[0] + r.p[15] + r.p[27] + r.p[39] + r.p[51]) / 5) * sx, py = ((r.p[1] + r.p[16] + r.p[28] + r.p[40] + r.p[52]) / 5) * sy;
      // Furthest a palm can jump between frames, in reference px. A lone hand that was missed for
      // a moment (blurred by a fast move) may be further away: it is still the same hand.
      const gone = free.length === 1 && raw.length === 1 ? (this.flight.at - free[0].tr.shot.at) / 1000 : 0;
      let best = -1, bestD = 140 + Math.min(240, Math.max(0, gone - 0.05) * 800);
      free.forEach(({ tr, x, y }, k) => {
        const d = Math.hypot(x - px, y - py) + (r.score > 0.75 && tr.side && r.side && tr.side !== r.side ? 60 : 0);
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      });
      const known = best >= 0 ? free.splice(best, 1)[0].tr : null;
      const dt = known ? Math.min(0.3, Math.max(1 / 120, (this.flight.at - known.shot.at) / 1000)) : 1 / 30;
      const tr: HandTrack = known ?? { id: ++nextId, motion: new HandMotion(), check: new HandCheck(), shot: new Shot(), side: '', sightings: 0, shown: null! };
      let l = 1, t = 1, rt = 0, b = 0;
      for (let i = 0; i < 63; i += 3) {
        l = Math.min(l, r.p[i]);
        rt = Math.max(rt, r.p[i]);
        t = Math.min(t, r.p[i + 1]);
        b = Math.max(b, r.p[i + 1]);
      }
      const palm = Math.hypot((r.p[27] - r.p[0]) * sx, (r.p[28] - r.p[1]) * sy);
      if (!tr.check.accept(palm, Math.max((rt - l) * sx, (b - t) * sy)) && known) {
        // Keep what was seen before. It has already been moved along with the phone's turn.
        known.shot.turn.copy(this.flight.turn);
        next.push(known);
        continue;
      }
      tr.motion.update(r.p, sx, sy, dt);
      tr.sightings++;
      tr.shot.copy(this.flight);
      if (r.score > 0.75) tr.side = r.side;
      const world = r.w.length === 63 && r.w.every(Number.isFinite) ? Array.from({ length: 21 }, (_, i) => ({ x: r.w[i * 3], y: r.w[i * 3 + 1], z: r.w[i * 3 + 2] })) : null;
      const flat = Array.from({ length: 21 }, (_, i) => ({ x: r.p[i * 3] * sx, y: r.p[i * 3 + 1] * sy }));
      const inPicture = (i: number) => r.p[i * 3] > 0.005 && r.p[i * 3] < 0.995 && r.p[i * 3 + 1] > 0.005 && r.p[i * 3 + 1] < 0.995;
      tr.shown = { id: tr.id, pinchSeen: inPicture(4) && inPicture(8), tipsSeen: [4, 8, 12, 16, 20].every(inPicture), strength: 1, seenAt: now, pts: Array.from({ length: 21 }, () => ({ x: 0, y: 0 })), pinch: world ? pinchGap(flat, world) : dist(flat[4], flat[8]) / Math.max(1e-3, dist(flat[0], flat[9])), size: 0, world, side: tr.side };
      next.push(tr);
    }
    // One wrong find somewhere else must not take away the real hand, or the food in it.
    for (const { tr } of free) {
      if (tr.sightings < 2 || now - tr.shown.seenAt > KEEP) continue;
      tr.shot.turn.copy(this.flight.turn);
      next.push(tr);
    }
    this.tracks = next;
    this.follow();
    this.hands = next.filter((tr) => tr.sightings > 1).map((tr) => tr.shown);
  }
}
export const vision = new Vision();
if (import.meta.env.DEV) (window as unknown as { __vision: Vision }).__vision = vision;
