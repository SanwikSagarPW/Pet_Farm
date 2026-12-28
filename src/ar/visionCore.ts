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
export type Picture = ImageBitmap | ImageData;

/** The person model's own picture size. Anything bigger only makes the mask slower to copy, not sharper. */
export const PERSON_SIZE = 256;

export interface VisionResult {
  error?: string;
  /** null = hands were not checked on this frame. */
  hands: RawHand[] | null;
  /** How much each pixel is a person, 0-255 (soft edges, refined on the GPU), or null if not updated. */
  mask: Uint8Array<ArrayBuffer> | null;
  mw: number;
  mh: number;
  /** The part of the picture the person covers: left, top, right, bottom in 0..1. */
  box: Box;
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
        // The first run builds the GPU programs, which can take seconds. Do it on an empty picture now, while
        // the game still says it is getting ready, so hands work from the first real picture.
        const makeHands = (delegate: 'GPU' | 'CPU') =>
          HandLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: m.handModel, delegate }, runningMode: 'VIDEO', numHands: m.hands, minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5 }).then((x) => {
            x.detectForVideo(new ImageData(256, 256), nextTs());
            return x;
          });
        const makeSeg = (delegate: 'GPU' | 'CPU') =>
          ImageSegmenter.createFromOptions(fileset, { baseOptions: { modelAssetPath: m.segModel, delegate }, runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false }).then((x) => {
            x.segmentForVideo(new ImageData(PERSON_SIZE, PERSON_SIZE), nextTs()).close();
            return x;
          });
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

  function segment(image: Picture, spare?: ArrayBuffer): Uint8Array<ArrayBuffer> | null {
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
    const out = spare?.byteLength === c.length ? new Uint8Array(spare) : new Uint8Array(c.length);
    // Smoothing by elapsed time, so it feels the same however often this device updates the mask.
    const now = performance.now();
    const calm = 1 - Math.exp(-Math.min(1000, now - lastSeg) / 70);
    lastSeg = now;
    let covered = 0;
    let left = mw, right = -1, top = mh, bottom = -1;
    for (let y = 0, i = 0; y < mh; y++) {
      let first = -1, final = -1;
      for (let x = 0; x < mw; x++, i++) {
        const p = c[i];
        // Temporal smoothing that follows big changes at once (no ghost trails when people move)
        // but calms the small frame-to-frame flicker along the edges.
        const step = p - smooth[i], d = step < 0 ? -step : step;
        const k = d > 0.35 ? 1 : calm + d * 1.6;
        const v = (smooth[i] += k < 1 ? step * k : step);
        // Keep a soft ramp: the render pass snaps it to the real edges in the camera picture.
        const a = (v - 0.2) * 425;
        if (a < 1) {
          out[i] = 0;
          continue;
        }
        out[i] = a > 255 ? 255 : a;
        if (a > 127) covered++;
        if (first < 0) first = x;
        final = x;
      }
      if (first < 0) continue;
      if (first < left) left = first;
      if (final > right) right = final;
      if (y < top) top = y;
      bottom = y;
    }
    box = [left / mw, top / mh, (right + 1) / mw, (bottom + 1) / mh];
    // Once someone is there, they have to be clearly gone before the cut-out disappears.
    person = covered > c.length * (person ? 0.002 : 0.004);
    conf.close();
    return out;
  }

  /** Each model gets its own picture (null = skip it). `spare` is an old mask's memory to write the new one into. */
  function process(hand: Picture | null, body: Picture | null, spare?: ArrayBuffer): VisionResult {
    const h0 = performance.now();
    let hands: RawHand[] | null = null;
    if (hl && hand) {
      const r = hl.detectForVideo(hand, nextTs());
      hands = r.landmarks.slice(0, 2).map((lm, i) => {
        const cat = r.handedness?.[i]?.[0];
        return {
          p: lm.flatMap((q) => [q.x, q.y, q.z]),
          w: (r.worldLandmarks?.[i] ?? []).flatMap((q) => [q.x, q.y, q.z]),
          score: cat?.score ?? 1,
          side: cat?.categoryName ?? '',
        };
      });
    }
    const s0 = performance.now();
    const mask = seg && body ? segment(body, spare) : null;
    return { hands, mask, box, mw, mh, person, timings: { hands: s0 - h0, seg: performance.now() - s0 } };
  }
  return { init, process, hasSeg: () => !!seg, delegates: () => delegates };
}
