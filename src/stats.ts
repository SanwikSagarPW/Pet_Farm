import type * as THREE from 'three';
import { vision } from './ar/vision';
import { perf, quality } from './quality';
import { gpuName } from './utils/support';

/**
 * `?stats` in the address shows what the game is doing on this device, for tuning on real phones.
 * Nothing here runs without it.
 */
export const statsOn = typeof location !== 'undefined' && new URLSearchParams(location.search).has('stats');

let box: HTMLElement | null = null;
let since = 0;
let last = 0;
let frames = 0;
let worst = 0;

/** Call after each 3D picture has been drawn. */
export function countFrame(gl: THREE.WebGLRenderer) {
  const now = performance.now();
  if (!box) {
    box = document.body.appendChild(document.createElement('pre'));
    box.id = 'stats';
    box.style.cssText = 'position:fixed;left:4px;bottom:4px;z-index:99;margin:0;padding:4px 6px;border-radius:6px;background:rgb(0 0 0/.75);color:#fff;font:11px/1.35 monospace;pointer-events:none';
    since = last = now;
  }
  frames++;
  worst = Math.max(worst, now - last);
  last = now;
  if (now - since < 500) return;
  const { calls, triangles } = gl.info.render;
  const { geometries, textures } = gl.info.memory;
  box.textContent = [
    `${Math.round((frames * 1000) / (now - since))} fps (target ${perf.fps}), slowest ${Math.round(worst)} ms`,
    `${calls} draw calls, ${Math.round(triangles / 1000)}k triangles`,
    `${geometries} meshes, ${textures} textures`,
    `tier ${quality.tier}, stepped down ${perf.level}, dpr ${gl.getPixelRatio().toFixed(2)}, fur ${perf.fur}`,
    vision.running ? `hands ${Math.round(vision.timings.hands)} ms, people ${Math.round(vision.timings.seg)} ms, ${vision.delegates}` : 'vision off',
    gpuName() || 'graphics chip hidden',
  ].join('\n');
  // Read by the automated playthrough.
  box.dataset.calls = String(calls);
  since = now;
  frames = worst = 0;
}

/** The 3D view has closed. */
export function hideStats() {
  box?.remove();
  box = null;
}
