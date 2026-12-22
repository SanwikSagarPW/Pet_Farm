/**
 * On-device computer vision for AR (nothing leaves the device):
 *  - a person segmenter, smoothed over time, so real people stay in front of the pet world;
 *  - a hand tracker (21 points per hand), used both to cut out hands precisely and to let
 *    children play with their real hands (see handInput.ts).
 * Frames come from the camera <video> (camera / floor modes) or from the WebXR camera image.
 * The models run in a Web Worker (vision.worker.ts) on the GPU when possible, so the game never stutters.
 */

// Our own copy first (works offline / behind CDN blocks, cached by the service worker), then the CDN.
import { pinchRatio, type P3 } from './gestures';
import type { RawHand, VisionInit } from './visionCore';

const WASM = [`${import.meta.env.BASE_URL}mediapipe`, 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm'];
const SEG_MODEL = `${import.meta.env.BASE_URL}models/selfie_segmenter.tflite`;
const HAND_MODEL = `${import.meta.env.BASE_URL}models/hand_landmarker.task`;

export interface TrackedHand {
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
  wx: number;
  wy: number;
  side: string;
  pinch: number;
  f: OneEuro[];
  raw: RawHand | null;
}
// Smooth when still (no jitter), quick when moving (no lag). Units: reference pixels.
const newTrack = (): HandTrack => ({ wx: 0, wy: 0, side: '', pinch: NaN, f: Array.from({ length: 42 }, () => new OneEuro(1.0, 0.012)), raw: null });

export interface VisionProfile {
  tier: 'low' | 'mid' | 'high';
  /** Long side of the frames sent to the models, in px. */
  frameSize: number;
  /** Fastest analysis rate (ms between frames). */
  minInterval: number;
  /** Update the person mask every Nth frame (hands every frame). */
  segEvery: number;
  /** Person segmentation at all (skipped on the weakest devices: hands still work). */
  segment: boolean;
}

/**
 * Picks how hard the vision can work on this device. Every device that can run WebAssembly
 * gets real-hand play; weaker ones analyse smaller frames less often and may skip the person mask.
 */
export function visionProfile(): VisionProfile | null {
  if (typeof WebAssembly !== 'object' || typeof createImageBitmap !== 'function') return null;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency ?? 4, mem = nav.deviceMemory ?? 4;
  if (cores <= 2 || mem <= 1) return { tier: 'low', frameSize: 320, minInterval: 80, segEvery: 3, segment: false };
  if (cores <= 4 || mem <= 2) return { tier: 'mid', frameSize: 480, minInterval: 50, segEvery: 2, segment: true };
  return { tier: 'high', frameSize: 640, minInterval: 33, segEvery: 1, segment: true };
}

export const visionAllowed = () => visionProfile() !== null;

type Backend = { post(image: ImageBitmap | ImageData, seg: boolean): void; close(): void };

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

type WorkerResult = { type: 'result'; w: number; h: number; hands: RawHand[]; mask: Uint8Array | null; mw: number; mh: number; timings: { hands: number; seg: number } };

class Vision {
  /** Alpha = how much the real world (people, hands) should cover the 3D scene. Image space. */
  readonly mask = document.createElement('canvas');
  maskVersion = 0;
  /** imageUv = screenUv * uvScale + uvOffset (screen uv: 0..1 from the top-left of the view). */
  readonly uvScale = [1, 1];
  readonly uvOffset = [0, 0];
  hands: TrackedHand[] = [];
  running = false;
  /** Last frame cost in ms, measured inside the worker – for tuning. */
  readonly timings = { hands: 0, seg: 0, mask: 0 };

  private backend: Backend | null = null;
  /** True when the models run on the main thread (browsers without module workers). */
  mainThread = false;
  readonly profile: VisionProfile = visionProfile() ?? { tier: 'low', frameSize: 256, minInterval: 80, segEvery: 3, segment: false };
  /** Adaptive pacing: measured cost per frame and current mask cadence. */
  private costMs = 0;
  private segEvery = 1;
  private frameNo = 0;
  private segReady = false;
  private results = 0;
  /** Which processor each model runs on, e.g. 'hands:GPU seg:GPU' (for tuning). */
  delegates = '';
  private video: HTMLVideoElement | null = null;
  private xr = false;
  private raf = 0;
  private lastVideoTime = -1;
  private segImg: ImageData | null = null;
  private handNorm: { x: number; y: number }[][] = [];
  private tracks: HandTrack[] = [];
  private lostAt = 0;
  private lastResultAt = 0;
  private lastFrameAt = 0;
  private busy = false;
  private loading: Promise<void> | null = null;

  /** Resolves once the models are loaded (once). Rejects if this device can't run them. */
  load() {
    this.segEvery = this.profile.segEvery;
    const init = { wasm: WASM.map((u) => new URL(u, location.href).href), segModel: new URL(SEG_MODEL, location.href).href, handModel: new URL(HAND_MODEL, location.href).href, segment: this.profile.segment };
    this.loading ??= this.loadWorker(init).catch((e) => {
      console.info('Vision worker unavailable, running on the main thread', e);
      return this.loadMain(init);
    });
    this.loading.catch(() => (this.loading = null));
    return this.loading;
  }

  private loadWorker(init: VisionInit) {
    return new Promise<void>((resolve, reject) => {
      let w: Worker;
      try {
        w = new Worker(new URL('./vision.worker.ts', import.meta.url), { type: 'module' });
      } catch (e) {
        return reject(e);
      }
      w.onmessage = (e: MessageEvent) => {
        const m = e.data;
        if (m.type === 'ready') {
          this.segReady = !!m.seg;
          this.delegates = m.delegates ?? '';
          w.onmessage = (ev: MessageEvent<WorkerResult>) => this.onResult(ev.data);
          this.backend = {
            post: (image, seg) => w.postMessage({ type: 'frame', image, seg }, image instanceof ImageData ? [image.data.buffer] : [image]),
            close: () => w.terminate(),
          };
          resolve();
        } else if (m.type === 'error') {
          w.terminate();
          reject(new Error(m.message));
        }
      };
      w.onerror = (e) => {
        w.terminate();
        reject(e);
      };
      w.postMessage({ type: 'init', ...init });
    });
  }

  /** Fallback for browsers without module workers: same models, gentler frame rate. */
  private async loadMain(init: VisionInit) {
    const { createVisionCore } = await import('./visionCore');
    const core = createVisionCore();
    await core.init({ ...init, segment: init.segment && this.profile.tier === 'high' });
    this.mainThread = true;
    this.segReady = core.hasSeg();
    this.delegates = core.delegates();
    this.backend = {
      post: (image, seg) =>
        // Next task, so the frame that asked for it can finish drawing first.
        setTimeout(() => {
          try {
            const r = core.process(image, seg);
            this.onResult({ type: 'result', ...r });
          } catch {
            this.busy = false;
          } finally {
            if ('close' in image) image.close();
          }
        }),
      close: () => undefined,
    };
  }

  /** Time between analysed frames: the device's limit, slowed down further if frames are expensive. */
  private interval() {
    return Math.max(this.profile.minInterval, this.costMs * (this.mainThread ? 4 : 1.15));
  }

  private send(image: ImageBitmap | ImageData) {
    this.frameNo++;
    const seg = this.segReady && this.frameNo % this.segEvery === 0;
    this.lastFrameAt = performance.now();
    this.backend!.post(image, seg);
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
    let resizeOk = true;
    const loop = () => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      if (this.busy || document.hidden || video.readyState < 2 || video.currentTime === this.lastVideoTime) return;
      if (performance.now() - this.lastFrameAt < this.interval()) return;
      this.lastVideoTime = video.currentTime;
      this.updateVideoMapping(video);
      this.busy = true;
      // Scaled frames: much less to copy than full HD, yet big enough for the hand model to see fingers clearly.
      const s = Math.min(1, this.profile.frameSize / Math.max(video.videoWidth, video.videoHeight));
      const opts: ImageBitmapOptions = { resizeWidth: Math.round(video.videoWidth * s), resizeHeight: Math.round(video.videoHeight * s), resizeQuality: 'low' };
      (resizeOk ? createImageBitmap(video, opts) : createImageBitmap(video))
        .catch(() => {
          resizeOk = false;
          return createImageBitmap(video);
        })
        .then((bmp) => (this.running && this.backend ? this.send(bmp) : (bmp.close(), (this.busy = false))))
        .catch(() => (this.busy = false));
    };
    loop();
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
    return this.profile.frameSize;
  }

  /** True when the XR rig should read back a new camera frame (paced to the device, never queued up). */
  wantsFrame() {
    return this.running && this.xr && !this.busy && performance.now() - this.lastFrameAt > this.interval();
  }

  pushImage(img: ImageData) {
    if (!this.running || !this.xr || !this.backend) return;
    this.busy = true;
    this.send(img);
  }
  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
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
    const r = video.getBoundingClientRect();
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
    const W = this.video ? this.video.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    const sx = (nx - this.uvOffset[0]) / this.uvScale[0];
    const sy = (ny - this.uvOffset[1]) / this.uvScale[1];
    return { x: W.left + sx * W.width, y: W.top + sy * W.height };
  }

  private onResult(r: WorkerResult) {
    this.busy = false;
    if (!this.running) return;
    this.timings.hands = r.timings.hands;
    if (r.timings.seg) {
      this.timings.seg = r.timings.seg;
      // Over budget? Update the mask less often (hands stay fast). Comfortably fast again? Back to normal.
      const total = r.timings.hands + r.timings.seg;
      if (total > 70) this.segEvery = Math.min(3, this.segEvery + 1);
      else if (total < 45) this.segEvery = Math.max(this.profile.segEvery, this.segEvery - 1);
    }
    const cost = r.timings.hands + (r.timings.seg ? r.timings.seg / this.segEvery : 0);
    // The first frames include one-off GPU warm-up: don't let them slow the pacing down.
    if (++this.results > 3) this.costMs = this.costMs ? this.costMs * 0.85 + Math.min(cost, 150) * 0.15 : Math.min(cost, 150);
    const now = performance.now();
    const dt = Math.min(0.2, Math.max(1 / 120, (now - (this.lastResultAt || now - 33)) / 1000));
    this.lastResultAt = now;
    this.updateHands(r.hands, r.w, r.h, dt, now);
    if (r.mask) {
      if (!this.segImg || this.segImg.width !== r.mw || this.segImg.height !== r.mh) {
        this.segImg = new ImageData(r.mw, r.mh);
        this.segImg.data.fill(255);
      }
      const d = this.segImg.data;
      for (let i = 0; i < r.mask.length; i++) d[i * 4 + 3] = r.mask[i];
    }
    const m0 = performance.now();
    this.composeMask();
    this.timings.mask = performance.now() - m0;
  }

  private updateHands(raw: RawHand[], w: number, h: number, dt: number, now: number) {
    // Hands below this confidence are usually a glimpse of something hand-like: ignore them.
    raw = raw.filter((r) => r.score > 0.5);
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
        const d = Math.hypot(tr.wx - wx, tr.wy - wy) + (tr.side && r.side && tr.side !== r.side ? 60 : 0);
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      });
      const tr = best >= 0 ? free.splice(best, 1)[0] : newTrack();
      tr.wx = wx;
      tr.wy = wy;
      tr.side = r.side || tr.side;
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
      const world = r.w.length === 63 ? Array.from({ length: 21 }, (_, i) => ({ x: r.w[i * 3], y: r.w[i * 3 + 1], z: r.w[i * 3 + 2] })) : null;
      // Pinch from the 3D hand (doesn't change when the hand tilts); 2D as a fallback.
      const d2 = (a: number, b: number) => Math.hypot((sm[a].x - sm[b].x) * w, (sm[a].y - sm[b].y) * h);
      const pinchNow = world ? pinchRatio(world) : d2(4, 8) / Math.max(1e-3, d2(0, 9));
      tr.pinch = Number.isNaN(tr.pinch) ? pinchNow : tr.pinch + (pinchNow - tr.pinch) * 0.6;
      hands.push({ pts, pinch: tr.pinch, size: Math.hypot(pts[0].x - pts[9].x, pts[0].y - pts[9].y), world, side: tr.side });
    }
    this.hands = hands;
    this.handNorm = norm;
  }
  /** Mask = smoothed person mask + exact hand shapes drawn from the landmarks. */
  private composeMask() {
    const img = this.segImg;
    const mw = img?.width ?? 256, mh = img?.height ?? 256;
    if (this.mask.width !== mw || this.mask.height !== mh) {
      this.mask.width = mw;
      this.mask.height = mh;
    }
    const ctx = this.mask.getContext('2d')!;
    if (img) ctx.putImageData(img, 0, 0);
    else ctx.clearRect(0, 0, mw, mh);
    ctx.fillStyle = ctx.strokeStyle = '#fff';
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const lm of this.handNorm) {
      const P = lm.map((p) => [p.x * mw, p.y * mh] as const);
      const finger = Math.hypot(P[5][0] - P[9][0], P[5][1] - P[9][1]) * 0.95;
      // Soft outer edge first, then the solid hand.
      for (const [scale, a] of [[1.35, 0.45], [1, 1]] as const) {
        ctx.globalAlpha = a;
        ctx.lineWidth = finger * scale;
        ctx.beginPath();
        for (const [i, j] of BONES) {
          ctx.moveTo(P[i][0], P[i][1]);
          ctx.lineTo(P[j][0], P[j][1]);
        }
        ctx.stroke();
        ctx.beginPath();
        PALM.forEach((i, k) => (k ? ctx.lineTo(P[i][0], P[i][1]) : ctx.moveTo(P[i][0], P[i][1])));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      // The forearm continues past the wrist towards the edge of the picture.
      const dx = P[0][0] - P[9][0], dy = P[0][1] - P[9][1];
      ctx.globalAlpha = 1;
      ctx.lineWidth = finger * 2.4;
      ctx.beginPath();
      ctx.moveTo(P[0][0], P[0][1]);
      ctx.lineTo(P[0][0] + dx * 3, P[0][1] + dy * 3);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    this.maskVersion++;
  }
}
export const vision = new Vision();
if (import.meta.env.DEV) (window as unknown as { __vision: Vision }).__vision = vision;
