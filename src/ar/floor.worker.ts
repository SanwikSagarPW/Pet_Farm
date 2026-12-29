/// <reference lib="webworker" />
/** Follows the floor (floorTracker.ts) next to the hand and people models, so neither waits for the other. */
import { FloorTracker, type Hole } from './floorTracker';

export interface FloorFrame {
  id: number;
  picture: ImageBitmap | ImageData;
  /** Where the phone pointed when the picture was taken (x, y, z, w). */
  turn: number[];
  at: number;
  holes: Hole[];
  /** Start afresh, this far above the surface. */
  restart: number | null;
  /** Last known place (x, z), for a worker that has just been started. */
  place: [number, number] | null;
}

export interface FloorResult {
  id: number;
  at: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  agreed: number;
  /** x0, z0, x1, z1… of the spots being followed. */
  spots: Float32Array<ArrayBuffer>;
}

let tracker: FloorTracker | null = null;
let ctx: OffscreenCanvasRenderingContext2D | null = null;

function pixels(p: ImageBitmap | ImageData) {
  if (!('close' in p)) return p.data;
  const { width, height } = p;
  if (ctx?.canvas.width !== width || ctx.canvas.height !== height) ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  ctx!.drawImage(p, 0, 0);
  p.close();
  return ctx!.getImageData(0, 0, width, height).data;
}

self.onmessage = ({ data: m }: MessageEvent<FloorFrame>) => {
  const { width, height } = m.picture;
  if (!tracker || m.restart !== null || tracker.w !== width || tracker.h !== height) {
    // The picture turned with the phone, or another surface was picked: same place, new points.
    const old = tracker;
    tracker = new FloorTracker(width, height, m.restart ?? old?.y ?? 1);
    tracker.x = old?.x ?? m.place?.[0] ?? 0;
    tracker.z = old?.z ?? m.place?.[1] ?? 0;
  }
  const t = tracker;
  t.track(pixels(m.picture), m.turn, m.at, m.holes);
  const r: FloorResult = { id: m.id, at: m.at, x: t.x, y: t.y, z: t.z, vx: t.vx, vy: t.vy, vz: t.vz, agreed: t.agreed, spots: t.spots.slice(0, t.count * 2) };
  self.postMessage(r, [r.spots.buffer]);
};
