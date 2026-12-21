import * as THREE from 'three';
import { getAnimal, getFood } from '../game/content';
import { createFoodModel, createPetModel } from './models';
import { disposeObject } from './toon';

/**
 * Shows the REAL 3D models (not pictures) in cards, trays and panels.
 *
 * Browsers only allow a handful of WebGL contexts, so instead of one canvas per card there is
 * ONE transparent canvas laid over the page. Each card registers an element; every frame the
 * model for that card is drawn into the element's rectangle (viewport + scissor), clipped by
 * any scrolling parent. UI that floats above the cards (bottom buttons, sheets) is marked with
 * data-over-3d; the canvas is cleared under those elements, so they always stay on top.
 */

interface View {
  el: HTMLElement;
  clips: HTMLElement[];
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  obj: THREE.Object3D | null;
  kind: 'food' | 'pet';
  update?: (dt: number) => void;
  dispose?: () => void;
  t: number;
  base: number;
  /** Set by an IntersectionObserver so off-screen cards cost nothing. */
  visible: boolean;
}

const views = new Set<View>();
let renderer: THREE.WebGLRenderer | null = null;
let raf = 0;
let last = 0;
let host: HTMLElement | null = null;
let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
let slowFrames = 0;
const io = typeof IntersectionObserver !== 'undefined'
  ? new IntersectionObserver((entries) => {
      for (const e of entries) for (const v of views) if (v.el === e.target) v.visible = e.isIntersecting;
    }, { rootMargin: '120px' })
  : null;

function lights(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight('#ffffff', '#b9a27f', 2.0));
  const sun = new THREE.DirectionalLight('#fff4e0', 2.0);
  sun.position.set(2, 4, 3);
  scene.add(sun);
}

function ensureRenderer() {
  if (renderer) return renderer;
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = false;
  const c = renderer.domElement;
  c.setAttribute('aria-hidden', 'true');
  Object.assign(c.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '15' });
  (host ?? document.body).appendChild(c);
  return renderer;
}

/** In WebXR only the DOM-overlay element is visible, so the canvas must live inside it while in AR. */
export function setViewsHost(el: HTMLElement | null) {
  host = el;
  if (renderer) (host ?? document.body).appendChild(renderer.domElement);
}

function clipAncestors(el: HTMLElement) {
  const out: HTMLElement[] = [];
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') out.push(p);
  }
  return out;
}

function frame(now: number) {
  raf = views.size ? requestAnimationFrame(frame) : 0;
  // Draw EVERY frame so the models stay glued to their cards while scrolling.
  const dt = Math.min(0.1, (now - (last || now)) / 1000);
  last = now;
  const r = ensureRenderer();

  // If the phone can't keep up, drop resolution a little instead of stuttering.
  if (dt > 1 / 40) slowFrames++;
  else slowFrames = Math.max(0, slowFrames - 1);
  if (slowFrames > 20 && dpr > 1) {
    dpr = Math.max(1, dpr - 0.25);
    r.setPixelRatio(dpr);
    slowFrames = 0;
  }

  const W = window.innerWidth, H = window.innerHeight;
  const size = r.getSize(new THREE.Vector2());
  if (size.x !== W || size.y !== H) r.setSize(W, H, false);

  r.setScissorTest(false);
  r.clear();
  r.setScissorTest(true);
  // Many cards share the same scrolling parent: measure each clip box once per frame.
  const clipRects = new Map<HTMLElement, DOMRect>();
  const clipRect = (c: HTMLElement) => {
    let cr = clipRects.get(c);
    if (!cr) clipRects.set(c, (cr = c.getBoundingClientRect()));
    return cr;
  };
  // Floating UI (bottom buttons, sheets) marked data-over-3d must stay above the models.
  const occluders = [...document.querySelectorAll<HTMLElement>('[data-over-3d]')];

  const draw = (v: View) => {
    if (!v.obj || !v.visible || !v.el.isConnected) return;
    const rect = v.el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    let x0 = Math.max(0, rect.left), y0 = Math.max(0, rect.top), x1 = Math.min(W, rect.right), y1 = Math.min(H, rect.bottom);
    for (const c of v.clips) {
      const cr = clipRect(c);
      x0 = Math.max(x0, cr.left);
      y0 = Math.max(y0, cr.top);
      x1 = Math.min(x1, cr.right);
      y1 = Math.min(y1, cr.bottom);
    }
    if (x1 - x0 < 1 || y1 - y0 < 1) return;

    v.t += dt;
    v.obj.rotation.y = v.kind === 'food' ? v.base + v.t * 0.6 : v.base + Math.sin(v.t * 0.7) * 0.35;
    v.update?.(dt);

    r.setViewport(rect.left, H - rect.bottom, rect.width, rect.height);
    r.setScissor(x0, H - y1, x1 - x0, y1 - y0);
    r.render(v.scene, v.camera);
  };

  // 1. Models that live in the normal page (cards, trays).
  const onTop: View[] = [];
  for (const v of views) {
    if (occluders.some((o) => o.contains(v.el))) onTop.push(v);
    else draw(v);
  }
  // 2. Clear the canvas under floating UI so it covers those models...
  for (const el of occluders) {
    const o = el.getBoundingClientRect();
    if (o.width < 1 || o.height < 1 || o.bottom < 0 || o.top > H) continue;
    const x0 = Math.max(0, o.left), y0 = Math.max(0, o.top), x1 = Math.min(W, o.right), y1 = Math.min(H, o.bottom);
    r.setScissor(x0, H - y1, x1 - x0, y1 - y0);
    r.clear();
  }
  // 3. ...then draw the models that belong to the floating UI itself (e.g. the food in its info sheet).
  for (const v of onTop) draw(v);
}
function frameObject(v: View) {
  const obj = v.obj!;
  const rotY = obj.rotation.y;
  obj.rotation.y = 0;
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  obj.rotation.y = rotY;
  const center = box.getCenter(new THREE.Vector3());
  // Use the horizontal footprint as a turntable radius so the model never clips while spinning.
  const sizeV = box.getSize(new THREE.Vector3());
  const radius = Math.max(Math.hypot(sizeV.x, sizeV.z) / 2, sizeV.y / 2) * 1.08;
  const dist = radius / Math.sin(THREE.MathUtils.degToRad(v.camera.fov / 2));
  v.camera.position.set(center.x, center.y + dist * 0.32, center.z + dist * 0.95);
  v.camera.lookAt(center);
  v.camera.near = dist / 20;
  v.camera.far = dist * 4;
  v.camera.updateProjectionMatrix();
}

/** Starts drawing the real model of a food or pet into `el`. Returns a cleanup function. */
export function addView(el: HTMLElement, kind: 'food' | 'pet', id: string, onReady?: () => void) {
  const scene = new THREE.Scene();
  lights(scene);
  const v: View = { el, clips: clipAncestors(el), scene, camera: new THREE.PerspectiveCamera(30, 1, 0.01, 50), obj: null, kind, t: Math.random() * 6, base: kind === 'pet' ? -0.45 : -0.4, visible: !io };
  let alive = true;

  const load = async () => {
    if (kind === 'pet') {
      const animal = getAnimal(id);
      if (!animal) return;
      const pet = await createPetModel(animal);
      if (!alive) return pet.dispose();
      pet.update('idle', 0);
      v.obj = pet.root;
      v.update = (dt) => pet.update('idle', dt);
      v.dispose = pet.dispose;
    } else {
      const food = getFood(id);
      if (!food) return;
      const obj = await createFoodModel(food);
      if (!alive) return disposeObject(obj);
      v.obj = obj;
      v.dispose = () => disposeObject(obj);
    }
    scene.add(v.obj);
    frameObject(v);
    onReady?.();
  };
  load().catch((e) => console.warn('Preview failed', e));

  views.add(v);
  io?.observe(el);
  if (!raf) raf = requestAnimationFrame(frame);
  return () => {
    alive = false;
    io?.unobserve(el);
    views.delete(v);
    v.dispose?.();
    if (!views.size && renderer) {
      renderer.setScissorTest(false);
      renderer.clear();
    }
  };
}
