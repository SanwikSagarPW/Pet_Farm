/// <reference lib="webworker" />
/** Runs the vision core (visionCore.ts) off the main thread, so the game never stutters. */
import { createVisionCore, type Picture, type VisionInit, type VisionResult } from './visionCore';

type InitMsg = { type: 'init' } & VisionInit;
type FrameMsg = { type: 'frame'; hand: Picture | null; body: Picture | null; spare?: ArrayBuffer };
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
  const pictures = [m.hand, m.body].filter((p) => p !== null);
  let r: VisionResult;
  try {
    if (!ready) throw new Error('not ready');
    r = core.process(m.hand, m.body, m.spare);
  } catch (err) {
    r = { hands: null, mask: null, mw: 0, mh: 0, box: [0, 0, 0, 0], person: false, timings: { hands: 0, seg: 0 }, error: String(err) };
  }
  // Pixel memory goes back to be used again, so AR leaves no garbage to clean up.
  const back = pictures.flatMap((p) => ('close' in p ? [] : [p.data.buffer]));
  self.postMessage({ type: 'result', ...r, back }, [...back, ...(r.mask ? [r.mask.buffer] : [])]);
  for (const p of pictures) if ('close' in p) p.close();
};