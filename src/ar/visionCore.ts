/**
 * The actual computer vision (hand landmarks + person segmentation). Runs inside the vision
 * Web Worker, or on the main thread on browsers that can't run module workers.
 */
import { FilesetResolver, HandLandmarker, ImageSegmenter } from '@mediapipe/tasks-vision';

export interface VisionInit {
  /** WASM runtime folders to try in order (own site first, CDN as a backup). */
  wasm: string[];
  segModel: string;
  handModel: string;
  /** Load the person segmenter too (skipped on the weakest devices). */
  segment: boolean;
  /** How many hands to look for (0 = no hand model). With 1, the "find a hand" model rests while a hand is followed. */
  hands: number;
}

/** One detected hand: image landmarks (x, y, z flattened, normalised), 3D world landmarks in metres, handedness. */
export interface RawHand {
  p: number[];
  w: number[];
  score: number;
  side: string;
}

export type Box = [number, number, number, number];

export interface VisionResult {
  error?: string;
  w: number;
  h: number;
  /** null = hands were not checked on this frame. */
  hands: RawHand[] | null;
  /** White RGBA picture whose alpha is the person (soft edges, refined later), or null if not updated. */
  mask: Uint8ClampedArray<ArrayBuffer> | null;
  /** The part of the picture the person covers: left, top, right, bottom in 0..1. */
  box: Box;
  mw: number;
  mh: number;
  /** Someone is in the picture. */
  person: boolean;
  timings: { hands: number; seg: number };
}

export function createVisionCore() {
  let seg: ImageSegmenter | null = null;
  let hl: HandLandmarker | null = null;
  let ts = 0;
  let smooth: Float32Array | null = null;
  let mw = 0, mh = 0;
  let delegates = '';
  let person = false;
  let box: Box = [0, 0, 0, 0];
  let lastSeg = 0;
  const nextTs = () => (ts = Math.max(ts + 1, performance.now()));

  async function init(m: VisionInit) {
    let lastErr: unknown = null;
    for (const wasm of m.wasm) {
      try {
        const fileset = await FilesetResolver.forVisionTasks(wasm);
        const makeHands = (delegate: 'GPU' | 'CPU') =>
          HandLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: m.handModel, delegate }, runningMode: 'VIDEO', numHands: m.hands, minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
        const makeSeg = (delegate: 'GPU' | 'CPU') =>
          ImageSegmenter.createFromOptions(fileset, { baseOptions: { modelAssetPath: m.segModel, delegate }, runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false });
        // GPU where possible; each model falls back to the CPU on its own.
        if (m.hands) hl = await makeHands('GPU').then((x) => ((delegates = 'hands:GPU'), x)).catch(() => makeHands('CPU').then((x) => ((delegates = 'hands:CPU'), x)));
        if (m.segment)
          seg = await makeSeg('GPU')
            .then((x) => ((delegates += ' seg:GPU'), x))
            .catch(() => makeSeg('CPU').then((x) => ((delegates += ' seg:CPU'), x)))
            .catch(() => null);
        return;
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr ?? new Error('Vision runtime unavailable');
  }

  function segment(image: ImageBitmap | ImageData, spare?: ArrayBuffer): Uint8ClampedArray<ArrayBuffer> | null {
    const res = seg!.segmentForVideo(image, nextTs());
    const conf = res.confidenceMasks?.[0];
    if (!conf) return null;
    // The bundled single-channel selfie model outputs person probability directly.
    const c = conf.getAsFloat32Array();
    if (!smooth || mw !== conf.width || mh !== conf.height) {
      smooth = new Float32Array(c.length);
      mw = conf.width;
      mh = conf.height;
    }
    const out = spare?.byteLength === c.length * 4 ? new Uint32Array(spare) : new Uint32Array(c.length);
    // Smoothing by elapsed time, so it feels the same however often this device updates the mask.
    const now = performance.now();
    const calm = 1 - Math.exp(-Math.min(1000, now - lastSeg) / 70);
    lastSeg = now;
    let covered = 0;
    let left = mw, right = -1, top = mh, bottom = -1;
    for (let i = 0, x = 0, y = 0; i < c.length; i++, x++) {
      if (x === mw) {
        x = 0;
        y++;
      }
      const p = c[i];
      // Temporal smoothing that follows big changes at once (no ghost trails when people move)
      // but calms the small frame-to-frame flicker along the edges.
      const d = Math.abs(p - smooth[i]);
      const k = d > 0.35 ? 1 : Math.min(1, calm + d * 1.6);
      const v = (smooth[i] += (p - smooth[i]) * k);
      // Keep a soft ramp: the render pass snaps it to the real edges in the camera picture.
      const a = Math.min(1, Math.max(0, (v - 0.2) / 0.6));
      out[i] = ((a * 255) << 24) | 0xffffff;
      if (a > 0.5) covered++;
      if (a > 0) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        bottom = y;
      }
    }
    box = [left / mw, top / mh, (right + 1) / mw, (bottom + 1) / mh];
    person = covered > c.length * 0.004;
    conf.close();
    return new Uint8ClampedArray(out.buffer);
  }

  /** Runs the chosen models on one frame. `spare` is an old mask's memory to write the new one into. */
  function process(image: ImageBitmap | ImageData, withHands: boolean, withSeg: boolean, spare?: ArrayBuffer): VisionResult {
    const w = image.width, h = image.height;
    const h0 = performance.now();
    let hands: RawHand[] | null = null;
    if (hl && withHands) {
      const found: RawHand[] = [];
      const r = hl.detectForVideo(image, nextTs());
      r.landmarks.slice(0, 2).forEach((lm, i) => {
        const cat = r.handedness?.[i]?.[0];
        found.push({
          p: lm.flatMap((q) => [q.x, q.y, q.z]),
          w: (r.worldLandmarks?.[i] ?? []).flatMap((q) => [q.x, q.y, q.z]),
          score: cat?.score ?? 1,
          side: cat?.categoryName ?? '',
        });
      });
      hands = found;
    }
    const tHands = performance.now() - h0;
    let tSeg = 0;
    let mask: Uint8ClampedArray<ArrayBuffer> | null = null;
    if (withSeg && seg) {
      const s0 = performance.now();
      mask = segment(image, spare);
      tSeg = performance.now() - s0;
    }
    return { w, h, hands, mask, box, mw, mh, person, timings: { hands: tHands, seg: tSeg } };
  }

  return { init, process, hasSeg: () => !!seg, delegates: () => delegates };
}
