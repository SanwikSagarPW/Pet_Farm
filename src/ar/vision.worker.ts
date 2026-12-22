/// <reference lib="webworker" />
/**
 * Runs the hand tracker and person segmenter off the main thread, so the game never
 * stutters while the camera is being analysed.
 */
import { FilesetResolver, HandLandmarker, ImageSegmenter } from '@mediapipe/tasks-vision';

type InitMsg = { type: 'init'; wasm: string; segModel: string; handModel: string };
type FrameMsg = { type: 'frame'; image: ImageBitmap | ImageData };

let seg: ImageSegmenter | null = null;
let hl: HandLandmarker | null = null;
let ts = 0;
let frameNo = 0;
let segSlow = false;
let personIsZero: boolean | null = null;
let smooth: Float32Array | null = null;
let alpha: Uint8Array | null = null;
let mw = 0, mh = 0;

// MediaPipe's WASM loader is a classic script. Module workers can't importScripts() it, so
// MediaPipe falls back to `self.import`: load it here and run it in the worker's global scope.
(self as unknown as { import: (url: string) => Promise<void> }).import = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url}`);
  (0, eval)(await res.text());
};
const nextTs = () => (ts = Math.max(ts + 1, performance.now()));

async function init(m: InitMsg) {
  const fileset = await FilesetResolver.forVisionTasks(m.wasm);
  const make = (delegate: 'GPU' | 'CPU') =>
    Promise.all([
      ImageSegmenter.createFromOptions(fileset, { baseOptions: { modelAssetPath: m.segModel, delegate }, runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: true }),
      HandLandmarker.createFromOptions(fileset, { baseOptions: { modelAssetPath: m.handModel, delegate }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.55, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5 }),
    ]);
  try {
    [seg, hl] = await make('GPU');
  } catch {
    [seg, hl] = await make('CPU');
  }
}

function segment(image: ImageBitmap | ImageData) {
  const res = seg!.segmentForVideo(image, nextTs());
  const conf = res.confidenceMasks?.[0];
  const cat = res.categoryMask;
  if (!conf) return false;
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
  alpha = new Uint8Array(c.length);
  for (let i = 0; i < c.length; i++) {
    const p = invert ? 1 - c[i] : c[i];
    // Time smoothing that still reacts quickly to big changes (people moving).
    const k = Math.min(1, 0.45 + Math.abs(p - smooth[i]) * 1.2);
    const v = (smooth[i] += (p - smooth[i]) * k);
    const a = Math.min(1, Math.max(0, (v - 0.35) / 0.3));
    alpha[i] = a * a * (3 - 2 * a) * 255;
  }
  conf.close();
  cat?.close();
  return true;
}

self.onmessage = async (e: MessageEvent<InitMsg | FrameMsg>) => {
  const m = e.data;
  if (m.type === 'init') {
    try {
      await init(m);
      self.postMessage({ type: 'ready' });
    } catch (err) {
      self.postMessage({ type: 'error', message: String(err) });
    }
    return;
  }
  if (!seg || !hl) return;
  const image = m.image;
  const w = image.width, h = image.height;
  try {
    frameNo++;
    const h0 = performance.now();
    const hands = hl.detectForVideo(image, nextTs()).landmarks.slice(0, 2).map((lm) => lm.map((p) => [p.x, p.y]));
    const tHands = performance.now() - h0;
    let tSeg = 0;
    let fresh = false;
    // Segmentation is the heavier task: on slow devices run it every other frame (the mask is time-smoothed anyway).
    if (!segSlow || frameNo % 2 === 0) {
      const s0 = performance.now();
      fresh = segment(image);
      tSeg = performance.now() - s0;
      segSlow = tSeg > 22;
    }
    const mask = fresh && alpha ? alpha : null;
    self.postMessage({ type: 'result', w, h, hands, mask, mw, mh, timings: { hands: tHands, seg: tSeg } }, mask ? [mask.buffer] : []);
    if (mask) alpha = null;
  } catch (err) {
    self.postMessage({ type: 'result', w, h, hands: [], mask: null, mw, mh, timings: { hands: 0, seg: 0 }, error: String(err) });
  } finally {
    if ('close' in image) image.close();
  }
};
