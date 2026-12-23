/**
 * On-device computer vision for AR (nothing leaves the device):
 *  - a person segmenter, smoothed over time, so real people stay in front of the pet world;
 *  - a hand tracker (21 points per hand), used both to cut out hands precisely and to let
 *    children play with their real hands (see handInput.ts).
 * Frames come from the camera <video> (camera / floor modes) or from the WebXR camera image.
 * The models run in one Web Worker (vision.worker.ts) on the GPU when possible, so the game never stutters.
 * (A worker per model was measured too: 12-19 MB more memory, and hands were not tracked any faster.)
 */

import { onFrame, ORDER } from '../frameLoop';
import { perf, quality } from '../quality';
import { pinchRatio, type P3 } from './gestures';
import { screenRect } from '../utils/screenRect';
import type { Box, RawHand, VisionInit, VisionResult } from './visionCore';

// Our own copy first (works offline / behind CDN blocks, cached by the service worker), then the CDN.

const WASM = [`${import.meta.env.BASE_URL}mediapipe`, 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm'];
const SEG_MODEL = `${import.meta.env.BASE_URL}models/selfie_segmenter.tflite`;
const HAND_MODEL = `${import.meta.env.BASE_URL}models/hand_landmarker.task`;

export interface TrackedHand {
  id: number;
  seenAt: number;
  /** 21 landmarks in CSS pixels. */
  pts: { x: number; y: number }[];
  /** Thumb–index distance divided by hand size (small = pinching). */
  pinch: number;
  /** Hand size in CSS pixels (wrist to middle knuckle). */
  size: number;
  /** 21 landmarks in metres around the hand's centre (true 3D shape), when available. */
  world: P3[] | null;
  /** 'Left' / 'Right' as reported by the model ('' if unknown). */
  side: string;
}

interface HandTrack {
  id: number;
  wx: number;
  wy: number;
  side: string;
  f: OneEuro[];
  raw: RawHand | null;
}
// Smooth when still (no jitter), quick when moving (no lag). Units: reference pixels.
let nextId = 0;
const newTrack = (): HandTrack => ({ id: ++nextId, wx: 0, wy: 0, side: '', f: Array.from({ length: 42 }, () => new OneEuro(1.0, 0.012)), raw: null });

/** Any device that can run WebAssembly can play with real hands; `quality.vision` sets how hard it works. */
export const visionAllowed = () => typeof WebAssembly === 'object' && typeof createImageBitmap === 'function';

/** Which models to run on a camera frame. */
interface Plan {
  hands: boolean;
  seg: boolean;
}
type Backend = (image: ImageBitmap | ImageData, plan: Plan) => void;


// Finger bones (landmark index pairs) and the palm outline, used to paint an exact hand mask.
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [9, 10], [10, 11], [11, 12], [13, 14], [14, 15], [15, 16], [0, 17], [17, 18], [18, 19], [19, 20], [5, 9], [9, 13], [13, 17]];
const PALM = [0, 1, 5, 9, 13, 17];

/** One Euro filter: smooth when still, responsive when moving fast. */
class OneEuro {
  private x = NaN;
  private dx = 0;
  constructor(private minCutoff = 1.6, private beta = 0.02) {}
  reset() {
    this.x = NaN;
  }
  filter(v: number, dt: number) {
    if (Number.isNaN(this.x)) return (this.x = v);
    const a = (c: number) => 1 / (1 + 1 / (2 * Math.PI * c * dt));
    const dv = (v - this.x) / dt;
    this.dx += a(1) * (dv - this.dx);
    this.x += a(this.minCutoff + this.beta * Math.abs(this.dx)) * (v - this.x);
    return this.x;
  }
}

class Vision {
  /** Alpha = how much the real world (people, hands) should cover the 3D scene. Image space. */
  readonly mask = document.createElement('canvas');
  maskVersion = 0;
  /** imageUv = screenUv * uvScale + uvOffset (screen uv: 0..1 from the top-left of the view). */
  readonly uvScale = [1, 1];
  readonly uvOffset = [0, 0];
  hands: TrackedHand[] = [];
  running = false;
  /** A person or hand is in view, so there is something to cut out. */
  covering = false;
  /** The part of the picture that has something to cut out: left, top, right, bottom in 0..1. */
  readonly bounds: Box = [0, 0, 1, 1];
  /** Last frame cost in ms, measured inside the worker – for tuning. */
  readonly timings = { hands: 0, seg: 0, mask: 0 };

  private backend: Backend | null = null;
  /** True when the models run on the main thread (browsers without module workers). */
  mainThread = false;
  /** Typical cost of each model in ms, so slow devices are never flooded with frames. */
  private readonly cost = { hands: 0, seg: 0 };
  private readonly runs = { hands: 0, seg: 0 };
  private readonly lastRun = { hands: 0, seg: 0 };
  private person = false;
  private segReady = false;
  /** Which processor each model runs on, e.g. 'hands:GPU seg:GPU' (for tuning). */
  delegates = '';
  private video: HTMLVideoElement | null = null;
  private xr = false;
  private stopLoop: (() => void) | null = null;
  /** Where the picture is on screen (measured once per analysed frame). */
  private view = { left: 0, top: 0, width: 1, height: 1 };
  private pending: Plan | null = null;
  private lastVideoTime = -1;
  private segImg: ImageData | null = null;
  private segBox: Box = [0, 0, 0, 0];
  /** The previous mask's memory, on its way back to the worker. Two buffers take turns, so masks leave no garbage. */
  private spare: ArrayBuffer | undefined;
  private handNorm: { x: number; y: number }[][] = [];
  private frameWidth = 0;
  private frameHeight = 0;
  private tracks: HandTrack[] = [];
  private lostAt = 0;
  private lastResultAt = 0;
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
        if (m.type === 'result') this.onResult(m as VisionResult);
        else if (m.type === 'error') fail(new Error(m.message));
        else {
          this.segReady = !!m.seg;
          this.delegates = m.delegates ?? '';
          if (ready) return;
          ready = true;
          this.backend = (image, plan) => {
            const spare = plan.seg ? this.spare : undefined;
            if (spare) this.spare = undefined;
            w.postMessage({ type: 'frame', image, ...plan, spare }, [image instanceof ImageData ? image.data.buffer : image, ...(spare ? [spare] : [])]);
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
    this.backend = async (image, plan) => {
      // Let the frame that asked for this finish drawing first.
      await new Promise((r) => setTimeout(r));
      try {
        this.onResult(core.process(image, plan.hands, plan.seg));
      } catch (error) {
        console.warn('Vision frame failed', error);
        this.busy = false;
      } finally {
        if ('close' in image) image.close();
      }
    };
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
    const handGap = Math.max((following ? v.handMs : v.idleMs) * slow, this.cost.hands * 1.4);
    const segGap = Math.max((this.person ? v.personMs : 500) * slow, this.cost.seg * 1.4);
    // How overdue each model is (1 = due now).
    const h = (now - this.lastRun.hands) / handGap, s = this.segReady ? (now - this.lastRun.seg) / segGap : 0;
    if (h < 1 && s < 1) return null;
    if (h >= 1 && s >= 1 && v.together) return { hands: true, seg: true };
    return h >= s ? { hands: true, seg: false } : { hands: false, seg: true };
  }

  private start(plan: Plan, now: number) {
    this.busy = true;
    if (plan.hands) this.lastRun.hands = now;
    if (plan.seg) this.lastRun.seg = now;
  }
  /** The camera <video> in camera / floor modes (used to sharpen the mask edges), else null. */
  get guide() {
    return this.video;
  }

  /** Camera / floor modes: read frames from the camera video. */
  async startVideo(video: HTMLVideoElement) {
    await this.load();
    this.stop();
    this.video = video;
    this.xr = false;
    this.running = true;
    this.stopLoop = onFrame(ORDER.vision, (now) => {
      if (video.readyState < 2 || video.currentTime === this.lastVideoTime) return;
      const plan = this.plan(now);
      if (!plan) return;
      this.lastVideoTime = video.currentTime;
      this.updateVideoMapping(video);
      this.start(plan, now);
      void this.grab(video, plan);
    });
  }

  private resizeOk = true;
  /** Copies a scaled-down camera frame: far less to move than full HD, still big enough to see fingers. */
  private async grab(video: HTMLVideoElement, plan: Plan) {
    try {
      const s = Math.min(1, quality.vision.frameSize / Math.max(video.videoWidth, video.videoHeight));
      const small: ImageBitmapOptions = { resizeWidth: Math.round(video.videoWidth * s), resizeHeight: Math.round(video.videoHeight * s), resizeQuality: 'low' };
      let bmp: ImageBitmap | null = null;
      if (this.resizeOk) bmp = await createImageBitmap(video, small).catch(() => ((this.resizeOk = false), null));
      bmp ??= await createImageBitmap(video);
      if (this.running && this.backend) return this.backend(bmp, plan);
      bmp.close();
    } catch {
      /* the camera is changing or closing: just try the next frame */
    }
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
  }

  /** Width of the frames the XR rig should read back. */
  get frameSize() {
    return quality.vision.frameSize;
  }

  /** True when the XR rig should read back a new camera frame (paced to the device, never queued up). */
  wantsFrame() {
    this.pending = this.running && this.xr ? this.plan(performance.now()) : null;
    return this.pending !== null;
  }

  /** Call when the read-back starts. Hand the picture (or null if it failed) to the returned function when it arrives. */
  beginFrame() {
    const plan = this.pending!;
    this.pending = null;
    this.view = { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    this.start(plan, performance.now());
    return (img: ImageData | null) => {
      if (img && this.running && this.xr && this.backend) this.backend(img, plan);
      else this.busy = false;
    };
  }
  stop() {
    this.running = false;
    this.unloadIn(180_000);
    this.stopLoop?.();
    this.stopLoop = null;
    this.person = this.covering = false;
    this.video = null;
    this.busy = false;
    this.hands = [];
    this.handNorm = [];
    this.segImg = null;
    this.tracks = [];
    this.lastVideoTime = -1;
    this.mask.getContext('2d')?.clearRect(0, 0, this.mask.width, this.mask.height);
    this.maskVersion++;
  }

  // -------------------------------------------------------------------------------------

  /** The video is shown with object-fit: cover, so work out which part of it is on screen. */
  private updateVideoMapping(video: HTMLVideoElement) {
    const r = (this.view = screenRect(video));
    const s = Math.max(r.width / video.videoWidth, r.height / video.videoHeight);
    const dw = video.videoWidth * s, dh = video.videoHeight * s;
    const ox = (r.width - dw) / 2, oy = (r.height - dh) / 2;
    this.uvScale[0] = r.width / dw;
    this.uvScale[1] = r.height / dh;
    this.uvOffset[0] = -ox / dw;
    this.uvOffset[1] = -oy / dh;
  }

  /** Image-normalised point → CSS pixels on screen. */
  private toScreen(nx: number, ny: number) {
    const W = this.view;
    const sx = (nx - this.uvOffset[0]) / this.uvScale[0];
    const sy = (ny - this.uvOffset[1]) / this.uvScale[1];
    return { x: W.left + sx * W.width, y: W.top + sy * W.height };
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
    if (r.w !== this.frameWidth || r.h !== this.frameHeight) {
      this.frameWidth = r.w;
      this.frameHeight = r.h;
      this.tracks = [];
      this.hands = [];
      this.handNorm = [];
      this.segImg = null;
      this.person = false;
    }
    const now = performance.now();
    if (r.hands) {
      this.learnCost('hands', r.timings.hands);
      const dt = Math.min(0.2, Math.max(1 / 120, (now - (this.lastResultAt || now - 33)) / 1000));
      this.lastResultAt = now;
      this.updateHands(r.hands, r.w, r.h, dt, now);
    }
    if (r.mask) {
      this.learnCost('seg', r.timings.seg);
      this.person = r.person;
      this.spare = this.segImg?.data.buffer as ArrayBuffer | undefined;
      this.segImg = new ImageData(r.mask, r.mw, r.mh); // wraps the worker's pixels, nothing is copied
      this.segBox = r.box;
    }
    const before = this.covering;
    this.covering = this.person || this.handNorm.length > 0;
    if (!this.covering && !before) return; // still nobody there: nothing to redraw
    const m0 = performance.now();
    this.composeMask();
    this.timings.mask = performance.now() - m0;
  }
  private updateHands(raw: RawHand[], w: number, h: number, dt: number, now: number) {
    // The category score describes left vs right, not detection confidence.
    raw = raw.filter((r) => r.p.length === 63 && r.p.every(Number.isFinite));
    if (!raw.length) {
      // Keep the last hands for a moment so one missed frame doesn't drop a held food.
      if (now - this.lostAt > 220) {
        this.hands = [];
        this.handNorm = [];
        this.tracks = [];
      }
      return;
    }
    this.lostAt = now;
    // Filter in "reference pixels" (frame scaled to 640 px), so smoothing feels the same on every device tier.
    const ref = 640 / Math.max(w, h);
    const sx = w * ref, sy = h * ref;
    // Keep each hand on its own track (and filters) even when the model lists them in a different order.
    const free = this.tracks.slice();
    const next: HandTrack[] = [];
    for (const r of raw) {
      const wx = r.p[0] * sx, wy = r.p[1] * sy;
      let best = -1, bestD = 140; // max wrist jump between frames, in reference px
      free.forEach((tr, k) => {
        const d = Math.hypot(tr.wx - wx, tr.wy - wy) + (r.score > 0.75 && tr.side && r.side && tr.side !== r.side ? 60 : 0);
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      });
      const tr = best >= 0 ? free.splice(best, 1)[0] : newTrack();
      tr.wx = wx;
      tr.wy = wy;
      if (r.score > 0.75) tr.side = r.side;
      tr.raw = r;
      next.push(tr);
    }
    this.tracks = next;

    const hands: TrackedHand[] = [];
    const norm: { x: number; y: number }[][] = [];
    for (const tr of next) {
      const r = tr.raw!;
      const sm: { x: number; y: number }[] = [];
      for (let i = 0; i < 21; i++) {
        const x = tr.f[i * 2].filter(r.p[i * 3] * sx, dt) / sx;
        const y = tr.f[i * 2 + 1].filter(r.p[i * 3 + 1] * sy, dt) / sy;
        sm.push({ x, y });
      }
      norm.push(sm);
      const pts = sm.map((p) => this.toScreen(p.x, p.y));
      const world = r.w.length === 63 && r.w.every(Number.isFinite) ? Array.from({ length: 21 }, (_, i) => ({ x: r.w[i * 3], y: r.w[i * 3 + 1], z: r.w[i * 3 + 2] })) : null;
      // Pinch from the 3D hand (doesn't change when the hand tilts); 2D as a fallback.
      const d2 = (a: number, b: number) => Math.hypot((sm[a].x - sm[b].x) * w, (sm[a].y - sm[b].y) * h);
      const pinchNow = world ? pinchRatio(world) : d2(4, 8) / Math.max(1e-3, d2(0, 9));
      hands.push({ id: tr.id, seenAt: now, pts, pinch: pinchNow, size: Math.hypot(pts[0].x - pts[9].x, pts[0].y - pts[9].y), world, side: tr.side });
    }
    this.hands = hands;
    this.handNorm = norm;
  }
  /** Mask = smoothed person mask + exact hand shapes drawn from the landmarks. */
  private composeMask() {
    const img = this.segImg;
    // Keep pixels square on hand-only devices too, even for portrait camera feeds.
    const mw = img?.width ?? this.frameWidth, mh = img?.height ?? this.frameHeight;
    if (this.mask.width !== mw || this.mask.height !== mh) {
      this.mask.width = mw;
      this.mask.height = mh;
    }
    const ctx = this.mask.getContext('2d')!;
    const b = this.bounds;
    b[0] = b[1] = 1;
    b[2] = b[3] = 0;
    const cover = (x0: number, y0: number, x1: number, y1: number) => {
      b[0] = Math.min(b[0], x0);
      b[1] = Math.min(b[1], y0);
      b[2] = Math.max(b[2], x1);
      b[3] = Math.max(b[3], y1);
    };
    if (img && this.person) {
      ctx.putImageData(img, 0, 0);
      cover(...this.segBox);
    } else ctx.clearRect(0, 0, mw, mh);
    ctx.fillStyle = ctx.strokeStyle = '#fff';
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const lm of this.handNorm) {
      const P = lm.map((p) => [p.x * mw, p.y * mh] as const);
      const length = (i: number, j: number) => Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]);
      const finger = Math.max(1, length(5, 17) * 0.28, length(0, 9) * 0.16);
      const pad = finger * 0.7; // half of the widest stroke below
      for (const [x, y] of P) cover((x - pad) / mw, (y - pad) / mh, (x + pad) / mw, (y + pad) / mh);
      // Soft outer edge first, then the solid hand.
      for (const [scale, a] of [[1.35, 0.45], [1, 1]] as const) {
        ctx.globalAlpha = a;
        for (const tips of [false, true]) {
          ctx.lineWidth = finger * scale * (tips ? 0.78 : 1);
          ctx.beginPath();
          for (const [i, j] of BONES) {
            if ((j % 4 === 0) !== tips) continue;
            ctx.moveTo(P[i][0], P[i][1]);
            ctx.lineTo(P[j][0], P[j][1]);
          }
          ctx.stroke();
        }
        ctx.lineWidth = finger * scale;
        ctx.beginPath();
        PALM.forEach((i, k) => (k ? ctx.lineTo(P[i][0], P[i][1]) : ctx.moveTo(P[i][0], P[i][1])));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      // Don't paint a guessed straight arm across the scene when segmentation sees the real one.
      if (img && this.person) continue;
      const dx = P[0][0] - P[9][0], dy = P[0][1] - P[9][1];
      ctx.globalAlpha = 1;
      ctx.lineWidth = finger * 2.4;
      ctx.beginPath();
      ctx.moveTo(P[0][0], P[0][1]);
      ctx.lineTo(P[0][0] + dx * 3, P[0][1] + dy * 3);
      ctx.stroke();
      const arm = finger * 1.25, ex = P[0][0] + dx * 3, ey = P[0][1] + dy * 3;
      cover((Math.min(P[0][0], ex) - arm) / mw, (Math.min(P[0][1], ey) - arm) / mh, (Math.max(P[0][0], ex) + arm) / mw, (Math.max(P[0][1], ey) + arm) / mh);
    }
    ctx.globalAlpha = 1;
    this.maskVersion++;
  }
}
export const vision = new Vision();
if (import.meta.env.DEV) (window as unknown as { __vision: Vision }).__vision = vision;
