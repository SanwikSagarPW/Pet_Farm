/// <reference lib="webworker" />
import { bakeMesh, packMesh, type BakeSpec } from './petBake';

self.onmessage = (e: MessageEvent<{ id: number; spec: BakeSpec }>) => {
  const mesh = packMesh(bakeMesh(e.data.spec));
  self.postMessage({ id: e.data.id, mesh }, Object.values(mesh).flatMap((a) => (ArrayBuffer.isView(a) ? [a.buffer] : [])));
};