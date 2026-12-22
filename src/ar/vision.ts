/**
 * On-device computer vision for AR (nothing leaves the device):
 *  - a person segmenter, smoothed over time, so real people stay in front of the pet world;
 *  - a hand tracker (21 points per hand), used both to cut out hands precisely and to let
 *    children play with their real hands (see handInput.ts).
 * Frames come from the camera <video> (camera / floor modes) or from the WebXR camera image.
 * The models run in a Web Worker (vision.worker.ts) on the GPU when possible, so the game never stutters.
 */

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const SEG_MODEL = `${import.meta.env.BASE_URL}models/selfie_segmenter.tflite`;
const HAND_MODEL = `${import.meta.env.BASE_URL}models/hand_landmarker.task`;

export interface TrackedHand {
  /** 21 landmarks in CSS pixels. */
  pts: { x: number; y: number }[];
  /** Thumb–index distance divided by hand size (small = pinching). */
  pinch: number;
  /** Hand size in CSS pixels (wrist to middle knuckle). */
  size: number;
}

/** Skip on data-saver, very slow connections and low-end phones. */
export function visionAllowed() {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number };
  if (nav.connection?.saveData || /(^|-)2g$/.test(nav.connection?.effectiveType ?? '')) return false;
  return (nav.hardwareConcurrency ?? 4) > 2 && (nav.deviceMemory ?? 4) >= 2;
}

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

type WorkerResult = { type: 'result'; w: number; h: number; hands: number[][][]; mask: Uint8Array | null; mw: number; mh: number; timings: { hands: number; seg: number } };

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

  private worker: Worker | null = null;
  private video: HTMLVideoElement | null = null;
  private xr = false;
  private raf = 0;
  private lastVideoTime = -1;
  private segImg: ImageData | null = null;
  private handNorm: { x: number; y: number }[][] = [];
  private filters: OneEuro[][] = [[], []];
  private lostAt = 0;
  private lastResultAt = 0;
  private lastFrameAt = 0;
  private busy = false;
  private loading: Promise<void> | null = null;

  /** Starts the vision worker and loads the models (once). Rejects if the device can't run them. */
  load() {
    this.loading ??= new Promise<void>((resolve, reject) => {
      const w = new Worker(new URL('./vision.worker.ts', import.meta.url), { type: 'module' });
      const abs = (u: string) => new URL(u, location.href).href;
      w.onmessage = (e: MessageEvent) => {
        const m = e.data;
        if (m.type === 'ready') {
          this.worker = w;
          w.onmessage = (ev: MessageEvent<WorkerResult>) => this.onResult(ev.data);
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
      w.postMessage({ type: 'init', wasm: WASM, segModel: abs(SEG_MODEL), handModel: abs(HAND_MODEL) });
    });
    this.loading.catch(() => (this.loading = null));
    return this.loading;
  }

  /** Camera / floor modes: read frames from the camera video. */
  async startVideo(video: HTMLVideoElement) {
    await this.load();
    this.stop();
    this.video = video;
    this.xr = false;
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      if (this.busy || video.readyState < 2 || video.currentTime === this.lastVideoTime) return;
      this.lastVideoTime = video.currentTime;
      this.updateVideoMapping(video);
      this.busy = true;
      createImageBitmap(video)
        .then((bmp) => (this.running && this.worker ? this.worker.postMessage({ type: 'frame', image: bmp }, [bmp]) : (bmp.close(), (this.busy = false))))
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

  /** True when the XR rig should read back a new camera frame (~25 fps, never queued up). */
  wantsFrame() {
    return this.running && this.xr && !this.busy && performance.now() - this.lastFrameAt > 38;
  }

  pushImage(img: ImageData) {
    if (!this.running || !this.xr || !this.worker) return;
    this.busy = true;
    this.lastFrameAt = performance.now();
    this.worker.postMessage({ type: 'frame', image: img }, [img.data.buffer]);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.video = null;
    this.busy = false;
    this.hands = [];
    this.handNorm = [];
    this.segImg = null;
    this.filters = [[], []];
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
    if (r.timings.seg) this.timings.seg = r.timings.seg;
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

  private updateHands(raw: number[][][], w: number, h: number, dt: number, now: number) {
    if (!raw.length) {
      // Keep the last hands for a moment so one missed frame doesn't drop a held food.
      if (now - this.lostAt > 220) {
        this.hands = [];
        this.handNorm = [];
        this.filters = [[], []];
      }
      return;
    }
    this.lostAt = now;
    const hands: TrackedHand[] = [];
    const norm: { x: number; y: number }[][] = [];
    raw.forEach((lm, hi) => {
      const f = this.filters[hi];
      const sm = lm.map(([x, y], i) => {
        f[i * 2] ??= new OneEuro();
        f[i * 2 + 1] ??= new OneEuro();
        return { x: f[i * 2].filter(x, dt), y: f[i * 2 + 1].filter(y, dt) };
      });
      norm.push(sm);
      const pts = sm.map((p) => this.toScreen(p.x, p.y));
      const d = (a: number, b: number) => Math.hypot((sm[a].x - sm[b].x) * w, (sm[a].y - sm[b].y) * h);
      const size = Math.max(1e-3, d(0, 9));
      hands.push({ pts, pinch: d(4, 8) / size, size: Math.hypot(pts[0].x - pts[9].x, pts[0].y - pts[9].y) });
    });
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
