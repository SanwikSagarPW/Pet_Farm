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
  /** How many hands to look for. With 1, the "find a hand" model rests while a hand is followed. */
  hands: number;
}

/** One detected hand: image landmarks (x, y, z flattened, normalised), 3D world landmarks in metres, handedness. */
export interface RawHand {
  p: number[];
  w: number[];
  score: number;
  side: string;
}

export interface VisionResult {
  w: number;
  h: number;
  /** null = hands were not checked on this frame. */
  hands: RawHand[] | null;
  /** Person alpha 0..255 (soft edges, refined later against the camera image), or null if not updated. */
  mask: Uint8Array | null;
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
  let personIsZero: boolean | null = null;
  let smooth: Float32Array | null = null;
  let mw = 0, mh = 0;
  let delegates = '';
  let person = false;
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
          ImageSegmenter.createFromOptions(fileset, { baseOptions: { modelAssetPath: m.segModel, delegate }, runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: true });
        // GPU where possible; each model falls back to the CPU on its own.
        hl = await makeHands('GPU').then((x) => ((delegates = 'hands:GPU'), x)).catch(() => makeHands('CPU').then((x) => ((delegates = 'hands:CPU'), x)));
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

  function segment(image: ImageBitmap | ImageData): Uint8Array | null {
    const res = seg!.segmentForVideo(image, nextTs());
    const conf = res.confidenceMasks?.[0];
    const cat = res.categoryMask;
    if (!conf) {
      cat?.close();
      return null;
    }
    const c = conf.getAsFloat32Array();
    // Work out once which way round the model's confidence is (person or background).
    if (personIsZero === null && cat) {
      const k = cat.getAsUint8Array();
      let sum = 0, n = 0;
      for (let i = 0; i < k.length; i += 7)
        if (k[i] === 0) {
          sum += c[i];
          n++;
        }
      if (n > 200) personIsZero = sum / n > 0.5;
    }
    const invert = personIsZero === false;
    if (!smooth || smooth.length !== c.length) {
      smooth = new Float32Array(c.length);
      mw = conf.width;
      mh = conf.height;
    }
    const out = new Uint8Array(c.length);
    // Smoothing by elapsed time, so it feels the same however often this device updates the mask.
    const now = performance.now();
    const calm = 1 - Math.exp(-Math.min(1000, now - lastSeg) / 70);
    lastSeg = now;
    let covered = 0;
    for (let i = 0; i < c.length; i++) {
      const p = invert ? 1 - c[i] : c[i];
      // Temporal smoothing that follows big changes at once (no ghost trails when people move)
      // but calms the small frame-to-frame flicker along the edges.
      const d = Math.abs(p - smooth[i]);
      const k = d > 0.35 ? 1 : Math.min(1, calm + d * 1.6);
      const v = (smooth[i] += (p - smooth[i]) * k);
      // Keep a soft ramp: the render pass snaps it to the real edges in the camera picture.
      const a = Math.min(1, Math.max(0, (v - 0.2) / 0.6));
      out[i] = a * 255;
      if (a > 0.5) covered++;
    }
    person = covered > c.length * 0.004;
    conf.close();
    cat?.close();
    return out;
  }

  /** Runs the chosen models on one frame. */
  function process(image: ImageBitmap | ImageData, withHands: boolean, withSeg: boolean): VisionResult {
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
    let mask: Uint8Array | null = null;
    if (withSeg && seg) {
      const s0 = performance.now();
      mask = segment(image);
      tSeg = performance.now() - s0;
    }
    return { w, h, hands, mask, mw, mh, person, timings: { hands: tHands, seg: tSeg } };
  }

  return { init, process, hasSeg: () => !!seg, delegates: () => delegates };
}
