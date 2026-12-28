import * as THREE from 'three';
import type { Animal, Food, ModelRef, PetMood } from '../game/types';
import { quality } from '../quality';
import { makeEdible, type Edible } from './edible';
import { FOOD_BUILDERS, genericFood, servedFood } from './foods';
import { animatePet, PET_BUILDERS } from './pets';
import { disposeObject, mergeStatic, polishObject } from './toon';

export interface PetModel {
  root: THREE.Object3D;
  height: number;
  mouthForward: number;
  /** Where the mouth is right now, in world space. */
  mouth(out: THREE.Vector3): THREE.Vector3;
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

// Foods share one picture: download and decode it once, not once per model.
THREE.Cache.enabled = true;

/** Decoders are separate downloads, so each is fetched only for a model that really uses it. */
let draco: Promise<import('three/examples/jsm/loaders/DRACOLoader.js').DRACOLoader> | null = null;
let ktx2: Promise<import('three/examples/jsm/loaders/KTX2Loader.js').KTX2Loader> | null = null;

interface GLTFJson {
  extensionsUsed?: string[];
  textures?: { source?: number }[];
  images?: { uri?: string }[];
}

function readHeader(data: ArrayBuffer): GLTFJson {
  const isGlb = new DataView(data).getUint32(0, true) === 0x46546c67;
  const json = isGlb ? new Uint8Array(data, 20, new DataView(data).getUint32(12, true)) : new Uint8Array(data);
  return JSON.parse(new TextDecoder().decode(json));
}

/** Pictures already on the GPU, by address. Models that use the same picture share one upload. */
const sources = new Map<string, THREE.Texture['source']>();

async function parseGLB(url: string): Promise<GLTF> {
  const [{ GLTFLoader }, data] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${r.status} for ${url}`);
      return r.arrayBuffer();
    }),
  ]);
  const json = readHeader(data);
  const uses = (...names: string[]) => names.some((n) => json.extensionsUsed?.includes(n));
  const loader = new GLTFLoader();
  if (uses('KHR_draco_mesh_compression')) loader.setDRACOLoader(await (draco ??= import('three/examples/jsm/loaders/DRACOLoader.js').then((m) => new m.DRACOLoader())));
  if (uses('KHR_texture_basisu')) {
    ktx2 ??= import('three/examples/jsm/loaders/KTX2Loader.js').then((m) => {
      const l = new m.KTX2Loader();
      return rendererForKTX2 ? l.detectSupport(rendererForKTX2) : l;
    });
    loader.setKTX2Loader(await ktx2);
  }
  if (uses('EXT_meshopt_compression', 'KHR_meshopt_compression')) loader.setMeshoptDecoder((await import('three/examples/jsm/libs/meshopt_decoder.module.js')).MeshoptDecoder);

  const base = THREE.LoaderUtils.extractUrlBase(url);
  const gltf = await loader.parseAsync(data, base);
  gltf.scene.traverse((o) => {
    const map = ((o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.map;
    const index = map && gltf.parser.associations.get(map)?.textures;
    const uri = index !== undefined && index !== null ? json.images?.[json.textures?.[index].source ?? -1]?.uri : undefined;
    if (!map || !uri || uri.startsWith('data:')) return;
    const shared = sources.get(base + uri);
    if (shared) map.source = shared;
    else sources.set(base + uri, map.source);
  });
  return gltf;
}

function loadGLB(url: string) {
  const full = url.startsWith('http') ? url : `${import.meta.env.BASE_URL}${url.replace(/^\//, '')}`;
  let p = glbCache.get(full);
  if (!p) {
    p = parseGLB(full);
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
    mouth: (out) => wrapper.localToWorld(out.set(0, height * 0.6, depth * 0.5)),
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
    mouth: (out) => (rig.mouth ?? rig.jaw ?? rig.head).localToWorld(out.set(0, 0, 0.04)),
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
 * The shipped foods are smoothed ahead of time (scripts/smooth-foods.mjs), so this only runs
 * for a newly added GLB. Done once on the cached GLB, so every clone shares the geometry.
 * Smoothed models have no normals: the GPU works them out per triangle (see polishMaterial).
 */
async function smoothShading(scene: THREE.Object3D, url: string) {
  // Boxy packaging (milk carton, tin) should keep its corners.
  if (/carton|can\.glb/.test(url) || !quality.foodSmoothing) return;
  const rough: THREE.Mesh[] = [];
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !m.geometry.userData.smoothed) rough.push(m);
  });
  if (!rough.length) return;
  const { LoopSubdivision } = await import('three-subdivide');
  for (const m of rough) {
    const g = LoopSubdivision.modify(m.geometry, quality.foodSmoothing, { split: true, uvSmooth: false, preserveEdges: false, maxTriangles: 12000 });
    g.deleteAttribute('normal');
    g.userData.smoothed = true;
    m.geometry = g;
  }
}

const builtFoods = new Map<string, THREE.Object3D>();
/** A built-in food as one mesh (plus its pile of grains, if any). Copies share everything on the GPU. */
function builtFood(food: Food) {
  let o = builtFoods.get(food.id);
  if (!o) {
    const build = FOOD_BUILDERS[food.model.procedural ?? ''];
    o = polishObject(mergeStatic(build ? build() : genericFood(food.color), { instances: false }));
    o.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) (c as THREE.Mesh).geometry.userData.shared = true;
    });
    builtFoods.set(food.id, o);
  }
  return o.clone(true);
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
  return builtFood(food);
}

/** The food's colour under its skin, unless foods.json says so: a paler version of the outside. */
const insideOf = (food: Food) => food.inside ?? `#${new THREE.Color(food.color).lerp(new THREE.Color('#FFF6DC'), 0.45).getHexString()}`;

/** A food for the feeding stage, which can be bitten. */
export const createEdibleFood = async (food: Food): Promise<Edible> => makeEdible(await createFoodModel(food), insideOf(food));

/** The same food poured into the bowl, for foods that come in a tin, bag or dish. */
export function createServedFood(food: Food): Edible | null {
  const o = servedFood(food.model.procedural ?? '');
  return o ? makeEdible(polishObject(o), food.color) : null;
}
