import * as THREE from 'three';
import { getAnimal, getFood } from '../game/content';
import { createFoodModel, createPetModel } from './models';
import { disposeObject } from './toon';

/**
 * Renders real 3D previews of foods and pets into small images, using ONE temporary
 * WebGL context that is released when idle. Cards then show plain <img> tags, which is
 * far lighter than running a 3D canvas per card.
 */
const SIZE = 192;
const cache = new Map<string, Promise<string>>();
let renderer: THREE.WebGLRenderer | null = null;
let releaseTimer: ReturnType<typeof setTimeout> | undefined;
let chain: Promise<unknown> = Promise.resolve();

function getRenderer() {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(SIZE, SIZE, false);
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  }
  clearTimeout(releaseTimer);
  releaseTimer = setTimeout(() => {
    renderer?.dispose();
    renderer?.forceContextLoss();
    renderer = null;
  }, 3000);
  return renderer;
}

const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight('#ffffff', '#c9b79c', 2.2));
const sun = new THREE.DirectionalLight('#fff4e0', 2.2);
sun.position.set(2, 4, 3);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 50);

async function render(kind: 'food' | 'pet', id: string): Promise<string> {
  let obj: THREE.Object3D;
  let dispose: () => void;
  if (kind === 'pet') {
    const animal = getAnimal(id);
    if (!animal) return '';
    const pet = await createPetModel(animal);
    pet.update('idle', 0);
    obj = pet.root;
    obj.rotation.y = -0.45;
    dispose = pet.dispose;
  } else {
    const food = getFood(id);
    if (!food) return '';
    obj = await createFoodModel(food);
    obj.rotation.y = -0.4;
    dispose = () => disposeObject(obj);
  }
  scene.add(obj);
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const center = box.getCenter(new THREE.Vector3());
  const radius = box.getBoundingSphere(new THREE.Sphere()).radius;
  const dist = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.02;
  camera.position.set(center.x, center.y + dist * 0.35, center.z + dist * 0.94);
  camera.lookAt(center);
  const r = getRenderer();
  r.render(scene, camera);
  const url = r.domElement.toDataURL('image/webp', 0.85);
  scene.remove(obj);
  dispose();
  return url.startsWith('data:image/webp') ? url : r.domElement.toDataURL('image/png');
}

export function getThumbnail(kind: 'food' | 'pet', id: string): Promise<string> {
  const key = `${kind}:${id}`;
  let p = cache.get(key);
  if (!p) {
    // Render one at a time; failures (e.g. no WebGL) resolve to '' so the UI shows a fallback.
    p = chain.then(() => render(kind, id)).catch(() => '');
    chain = p;
    cache.set(key, p);
  }
  return p;
}
