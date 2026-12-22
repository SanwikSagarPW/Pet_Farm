import * as THREE from 'three';
import type { Animal, Food, ModelRef, PetMood } from '../game/types';
import { quality } from '../quality';
import { FOOD_BUILDERS, genericFood } from './foods';
import { animatePet, PET_BUILDERS } from './pets';
import { disposeObject, polishObject } from './toon';

export interface PetModel {
  root: THREE.Object3D;
  height: number;
  mouthForward: number;
  update(mood: PetMood, dt: number): void;
  /** Point the pet's head/eyes at a spot (pet-local coordinates), or null to stop looking. */
  setLook(target: THREE.Vector3 | null): void;
  /** Called for idle fidgets that want a sound (e.g. "moo", "flap"). */
  onEvent(fn: (event: string) => void): void;
  dispose(): void;
}

// ---------- GLB support (lazy-loaded so it costs nothing until a GLB is used) ----------

let rendererForKTX2: THREE.WebGLRenderer | null = null;
/** Call once with the app's renderer so KTX2 textures can pick a supported GPU format. */
export const setModelRenderer = (r: THREE.WebGLRenderer) => (rendererForKTX2 = r);

type GLTF = { scene: THREE.Group; animations: THREE.AnimationClip[] };
const glbCache = new Map<string, Promise<GLTF>>();
let loaderPromise: Promise<{ load(url: string): Promise<GLTF> }> | null = null;

function getLoader() {
  loaderPromise ??= (async () => {
    const [{ GLTFLoader }, { DRACOLoader }, { KTX2Loader }, { MeshoptDecoder }] = await Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'),
      import('three/examples/jsm/loaders/DRACOLoader.js'),
      import('three/examples/jsm/loaders/KTX2Loader.js'),
      import('three/examples/jsm/libs/meshopt_decoder.module.js'),
    ]);
    const loader = new GLTFLoader();
    // Decoder files are bundled by Vite from three's own loaders and only fetched when needed.
    loader.setDRACOLoader(new DRACOLoader());
    const ktx2 = new KTX2Loader();
    if (rendererForKTX2) ktx2.detectSupport(rendererForKTX2);
    loader.setKTX2Loader(ktx2);
    loader.setMeshoptDecoder(MeshoptDecoder);
    return { load: (url: string) => loader.loadAsync(url) as Promise<GLTF> };
  })();
  return loaderPromise;
}

function loadGLB(url: string) {
  const full = url.startsWith('http') ? url : `${import.meta.env.BASE_URL}${url.replace(/^\//, '')}`;
  let p = glbCache.get(full);
  if (!p) {
    p = getLoader().then((l) => l.load(full));
    glbCache.set(full, p);
    p.catch(() => glbCache.delete(full));
  }
  return p;
}

/** Scale an object so its largest size (or height) matches `size`, centred on x/z and resting on y = 0. */
function normalize(obj: THREE.Object3D, size: number, by: 'height' | 'max', scaleOverride?: number) {
  const box = new THREE.Box3().setFromObject(obj);
  const dim = box.getSize(new THREE.Vector3());
  const s = scaleOverride ?? size / Math.max(1e-6, by === 'height' ? dim.y : Math.max(dim.x, dim.y, dim.z));
  const wrapper = new THREE.Group();
  obj.scale.multiplyScalar(s);
  const c = box.getCenter(new THREE.Vector3());
  obj.position.set(-c.x * s, -box.min.y * s, -c.z * s);
  wrapper.add(obj);
  return { wrapper, height: dim.y * s, depth: dim.z * s };
}

async function glbPet(model: ModelRef): Promise<PetModel> {
  const gltf = await loadGLB(model.glb!);
  const { clone } = await import('three/examples/jsm/utils/SkeletonUtils.js');
  const scene = clone(gltf.scene);
  const { wrapper, height, depth } = normalize(scene, 1, 'height', model.scale);
  const mixer = new THREE.AnimationMixer(scene);
  const find = (mood: PetMood) => {
    const name = model.clips?.[mood] ?? model.clips?.idle;
    return gltf.animations.find((a) => a.name === name) ?? gltf.animations[0];
  };
  let current: THREE.AnimationAction | null = null;
  let currentMood: PetMood | null = null;
  let t = 0;
  return {
    root: wrapper,
    height,
    mouthForward: depth * 0.5,
    setLook() {},
    onEvent() {},
    update(mood, dt) {
      t += dt;
      if (mood !== currentMood) {
        currentMood = mood;
        const clip = find(mood);
        if (clip) {
          const next = mixer.clipAction(clip);
          next.reset().fadeIn(0.25).play();
          if (current && current !== next) current.fadeOut(0.25);
          current = next;
        }
      }
      mixer.update(dt);
      // Small procedural extras so moods read clearly even if the GLB lacks some clips.
      scene.parent!.position.y = 0;
      scene.parent!.rotation.z = mood === 'confused' ? Math.sin(t * 2) * 0.08 : 0;
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(scene);
      // Geometry/materials are shared with the cached GLB, so they are kept for reuse.
    },
  };
}

/** `small` = for a little card, where fewer fur layers look the same. */
export async function createPetModel(animal: Animal, small = false): Promise<PetModel> {
  if (animal.model.glb) {
    try {
      return await glbPet(animal.model);
    } catch (e) {
      console.warn(`Could not load ${animal.model.glb}, using built-in model`, e);
    }
  }
  const build = PET_BUILDERS[animal.model.procedural ?? ''] ?? PET_BUILDERS.rabbit;
  const rig = await build({ small, shells: small ? quality.cardShells : quality.shells });
  return {
    root: rig.root,
    height: rig.height,
    mouthForward: rig.mouthForward,
    update: (mood, dt) => animatePet(rig, mood, dt),
    setLook: (target) => {
      rig.anim.look = target ? (rig.anim.look ?? new THREE.Vector3()).copy(target) : null;
    },
    onEvent: (fn) => {
      rig.onEvent = fn;
    },
    dispose: () => disposeObject(rig.root),
  };
}

/**
 * The CC0 food GLBs are very low-poly (an egg has 8 sides). Loop subdivision rounds them into
 * smooth shapes like the pets; `split` keeps real hard edges (box corners, leaf tips) sharp.
 * Done once on the cached GLB, so every clone shares the smoothed geometry.
 */
async function smoothShading(scene: THREE.Object3D, url: string) {
  // Boxy packaging (milk carton, tin) should keep its corners.
  if (/carton|can\.glb/.test(url) || !quality.foodSmoothing) return;
  const { LoopSubdivision } = await import('three-subdivide');
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.geometry.userData.smoothed) return;
    const g = LoopSubdivision.modify(m.geometry, quality.foodSmoothing, { split: true, uvSmooth: false, preserveEdges: false, maxTriangles: 12000 });
    g.computeVertexNormals();
    g.userData.smoothed = true;
    m.geometry = g;
  });
}
export async function createFoodModel(food: Food): Promise<THREE.Object3D> {
  if (food.model.glb) {
    try {
      const gltf = await loadGLB(food.model.glb);
      await smoothShading(gltf.scene, food.model.glb);
      // The cloned meshes share GPU resources with the cached GLB, so they must survive disposeObject.
      const copy = gltf.scene.clone(true);
      copy.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.userData.shared = true;
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.userData.shared = true;
      });
      return polishObject(normalize(copy, 0.3, 'max', food.model.scale).wrapper);
    } catch (e) {
      console.warn(`Could not load ${food.model.glb}, using built-in model`, e);
    }
  }
  const build = FOOD_BUILDERS[food.model.procedural ?? ''];
  return polishObject(build ? build() : genericFood(food.color));
}
