/// <reference lib="webworker" />
/** Runs the vision core (visionCore.ts) off the main thread, so the game never stutters. */
import { createVisionCore, type VisionInit } from './visionCore';

type InitMsg = { type: 'init' } & VisionInit;
type FrameMsg = { type: 'frame'; image: ImageBitmap | ImageData; hands: boolean; seg: boolean; spare?: ArrayBuffer };

// MediaPipe's WASM loader is a classic script. Module workers can't importScripts() it, so
// MediaPipe falls back to `self.import`: load it here and run it in the worker's global scope.
(self as unknown as { import: (url: string) => Promise<void> }).import = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url}`);
  (0, eval)(await res.text());
};

const core = createVisionCore();
let ready = false;

self.onmessage = async (e: MessageEvent<InitMsg | FrameMsg>) => {
  const m = e.data;
  if (m.type === 'init') {
    try {
      await core.init(m);
      ready = true;
      self.postMessage({ type: 'ready', seg: core.hasSeg(), delegates: core.delegates() });
    } catch (err) {
      self.postMessage({ type: 'error', message: String(err) });
    }
    return;
  }
  const image = m.image;
  try {
    if (!ready) throw new Error('not ready');
    const r = core.process(image, m.hands, m.seg, m.spare);
    self.postMessage({ type: 'result', ...r }, r.mask ? [r.mask.buffer] : []);
  } catch (err) {
    self.postMessage({ type: 'result', w: image.width, h: image.height, hands: null, mask: null, box: [0, 0, 0, 0], mw: 0, mh: 0, person: false, timings: { hands: 0, seg: 0 }, error: String(err) });
  } finally {
    if ('close' in image) image.close();
  }
};