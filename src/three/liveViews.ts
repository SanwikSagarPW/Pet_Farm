import * as THREE from 'three';
import { onFrame, ORDER } from '../frameLoop';
import { getAnimal, getFood } from '../game/content';
import { quality } from '../quality';
import { createFoodModel, createPetModel } from './models';
import { reducedMotion } from '../utils/reducedMotion';
import { disposeObject } from './toon';

/**
 * Shows the REAL 3D models (not pictures) in cards, trays and panels.
 *
 * One small hidden WebGL canvas draws a model, and the result is copied into the card's own
 * little canvas. Cards are therefore normal page elements: they scroll with the page for free,
 * stack normally, and cost nothing while they don't move. Only a few are redrawn per frame:
 * pets breathe in rotation, and foods take turns doing a slow spin. During AR on phones they
 * hold still, so the whole GPU goes to the pet.
 */

interface View {
  el: HTMLElement;
  kind: 'food' | 'pet';
  id: string;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  camera: THREE.PerspectiveCamera;
  obj: THREE.Object3D | null;
  update?: (dt: number) => void;
  dispose?: () => void;
  onReady?: () => void;
  alive: boolean;
  queued: boolean;
  visible: boolean;
  /** Needs drawing even if it isn't moving. */
  dirty: boolean;
  lastDraw: number;
  /** Resting angle, and progress (0..1) of the current spin. */
  base: number;
  spin: number;
}

const SPIN_SECONDS = 2.6;
const PIXEL_RATIO = Math.min(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1, quality.tier === 'low' ? 1.25 : 2);

const views = new Map<Element, View>();
let renderer: THREE.WebGLRenderer | null = null;
const bufferSize = { w: 0, h: 0 };
let still = quality.cardsMove === 'never';
let stop: (() => void) | null = null;
let nextPet = 0;
let spinning: View[] = [];

const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight('#ffffff', '#b9a27f', 2.0));
const sun = new THREE.DirectionalLight('#fff4e0', 2.0);
sun.position.set(2, 4, 3);
scene.add(sun);

const visibility = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      const v = views.get(e.target);
      if (!v) continue;
      v.visible = e.isIntersecting;
      if (v.visible) enqueue(v);
    }
    wake();
  },
  { rootMargin: '80px' },
);

const sizes = new ResizeObserver((entries) => {
  for (const e of entries) {
    const v = views.get(e.target);
    if (!v) continue;
    const w = Math.round(e.contentRect.width * PIXEL_RATIO), h = Math.round(e.contentRect.height * PIXEL_RATIO);
    if (w === v.canvas.width && h === v.canvas.height) continue;
    v.canvas.width = w;
    v.canvas.height = h;
    v.dirty = true;
  }
  wake();
});

function getRenderer(w: number, h: number) {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
    renderer.setClearColor(0x000000, 0);
    renderer.debug.checkShaderErrors = import.meta.env.DEV; // reading the log back stalls the page
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      for (const v of views.values()) v.dirty = true;
      wake();
    });
  }
  // Only ever grows, so different card sizes don't keep reallocating it.
  if (w > bufferSize.w || h > bufferSize.h) {
    bufferSize.w = Math.max(w, bufferSize.w);
    bufferSize.h = Math.max(h, bufferSize.h);
    renderer.setSize(bufferSize.w, bufferSize.h, false);
  }
  return renderer;
}

function draw(v: View, now: number) {
  const { width: w, height: h } = v.canvas;
  if (!v.obj || !w || !h) return;
  const dt = Math.min(0.1, (now - (v.lastDraw || now)) / 1000);
  v.lastDraw = now;
  v.dirty = false;
  const s = v.spin;
  v.obj.rotation.y = v.base + (v.kind === 'pet' ? Math.sin(now / 1400) * 0.35 : s * s * (3 - 2 * s) * Math.PI * 2);
  v.update?.(dt);

  const r = getRenderer(w, h);
  r.setViewport(0, 0, w, h);
  r.setScissor(0, 0, w, h);
  r.setScissorTest(true);
  scene.add(v.obj);
  r.render(scene, v.camera);
  scene.remove(v.obj);
  v.ctx.clearRect(0, 0, w, h);
  v.ctx.drawImage(r.domElement, 0, bufferSize.h - h, w, h, 0, 0, w, h);
}

function frame(now: number, dt: number) {
  let budget = quality.cardsPerFrame;
  const shown: View[] = [];
  let waiting = false;
  for (const v of views.values()) {
    if (!v.visible || !v.obj) continue;
    shown.push(v);
    if (!v.dirty) continue;
    if (budget-- > 0) draw(v, now);
    else waiting = true;
  }
  if (still || reducedMotion() || !shown.length) {
    if (!waiting) sleep();
    return;
  }

  // Pets: a few per frame, in rotation.
  const pets = shown.filter((v) => v.kind === 'pet');
  for (let i = Math.min(budget, pets.length); i > 0; i--, budget--) draw(pets[nextPet++ % pets.length], now);

  // Foods: some take a turn while the others rest.
  spinning = spinning.filter((v) => v.alive && v.visible);
  const resting = shown.filter((v) => v.kind === 'food' && !spinning.includes(v));
  while (spinning.length < quality.cardsPerFrame && resting.length) spinning.push(resting.splice(Math.floor(Math.random() * resting.length), 1)[0]);
  for (const v of spinning) {
    v.spin = Math.min(1, v.spin + dt / SPIN_SECONDS);
    draw(v, now);
  }
  spinning = spinning.filter((v) => v.spin < 1 || (v.spin = 0));
}

function wake() {
  stop ??= onFrame(ORDER.cards, frame);
}
function sleep() {
  stop?.();
  stop = null;
}

/** True during AR: cards are drawn once and then hold still (except on fast computers). The weakest phones never animate them.. */
export function setCardsStill(on: boolean) {
  still = quality.cardsMove === 'never' || (on && quality.cardsMove === 'notInAR');
  wake();
}

// ---- Loading: only cards that are on screen. A few at once, so downloads, pet workers and shader
// compiles overlap, but each one's own work gets a separate task so taps are never held up. ----
const LANES = 4;
const waiting: View[] = [];
let loading = 0;
const breathe = () => new Promise<void>((r) => setTimeout(r));

function enqueue(v: View) {
  if (v.queued) return;
  v.queued = true;
  waiting.push(v);
  pump();
}

function pump() {
  while (loading < LANES && waiting.length) {
    const v = waiting.shift()!;
    if (!v.alive) continue;
    loading++;
    void breathe()
      .then(() => (v.alive ? load(v) : undefined))
      .catch((e) => console.warn('Preview failed', e))
      .then(() => {
        loading--;
        pump();
      });
  }
}

async function load(v: View) {
  if (v.kind === 'pet') {
    const animal = getAnimal(v.id);
    if (!animal) return;
    const pet = await createPetModel(animal, true);
    await prepare(pet.root, v);
    if (!v.alive) return pet.dispose();
    pet.update('idle', 0);
    v.obj = pet.root;
    v.update = (dt) => pet.update('idle', dt);
    v.dispose = pet.dispose;
  } else {
    const food = getFood(v.id);
    if (!food) return;
    const obj = await createFoodModel(food);
    await prepare(obj, v);
    if (!v.alive) return disposeObject(obj);
    v.obj = obj;
    v.dispose = () => disposeObject(obj);
  }
  frameObject(v);
  v.dirty = true;
  v.onReady?.();
  wake();
}

/** Lets the GPU driver compile this model's shaders in the background instead of during its first draw. */
const prepare = (obj: THREE.Object3D, v: View) => getRenderer(1, 1).compileAsync(obj, v.camera, scene);

function frameObject(v: View) {
  const obj = v.obj!;
  obj.rotation.y = 0;
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const center = box.getCenter(new THREE.Vector3());
  // Use the horizontal footprint as a turntable radius so the model never clips while spinning.
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(Math.hypot(size.x, size.z) / 2, size.y / 2) * (v.kind === 'pet' ? 1.18 : 1.08);
  const dist = radius / Math.sin(THREE.MathUtils.degToRad(v.camera.fov / 2));
  v.camera.position.set(center.x, center.y + dist * 0.32, center.z + dist * 0.95);
  v.camera.lookAt(center);
  v.camera.near = dist / 20;
  v.camera.far = dist * 4;
  v.camera.updateProjectionMatrix();
}

/** Shows the real model of a food or pet inside `el`. Returns a cleanup function. */
export function addView(el: HTMLElement, kind: 'food' | 'pet', id: string, onReady?: () => void) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 0;
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' });
  el.appendChild(canvas);
  const v: View = {
    el, kind, id, canvas, ctx: canvas.getContext('2d')!, camera: new THREE.PerspectiveCamera(30, 1, 0.01, 50), obj: null, onReady,
    alive: true, queued: false, visible: false, dirty: true, lastDraw: 0, base: kind === 'pet' ? -0.45 : -0.4, spin: 0,
  };
  views.set(el, v);
  visibility.observe(el);
  sizes.observe(el);
  return () => {
    v.alive = false;
    visibility.unobserve(el);
    sizes.unobserve(el);
    views.delete(el);
    v.dispose?.();
    canvas.width = canvas.height = 0; // iOS keeps canvas memory until it is shrunk
    canvas.remove();
    if (!views.size) sleep();
  };
}