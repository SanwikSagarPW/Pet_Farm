/// <reference lib="webworker" />
import { bakeMesh, type BakeSpec } from './petBake';

self.onmessage = (e: MessageEvent<{ id: number; spec: BakeSpec }>) => {
  const mesh = bakeMesh(e.data.spec);
  self.postMessage({ id: e.data.id, mesh }, Object.values(mesh).map((a) => a.buffer));
};