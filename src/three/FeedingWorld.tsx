import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import * as THREE from 'three';
import { HAND_POINTER_ID, handState, type GestureDetail, type HandHoverDetail } from '../ar/handInput';
import { useAR } from '../ar/arStore';
import { audio } from '../audio/AudioEngine';
import { foods, getFood } from '../game/content';
import { isInBowl } from '../game/FeedingSystem';
import { useGame } from '../game/store';
import type { Animal, PetMood } from '../game/types';
import { dragBus } from './dragBus';
import { createEffects } from './effects';
import type { Edible } from './edible';
import { createEdibleFood, createPetModel, createServedFood, type PetModel } from './models';
import { buildEnvironment } from './environments';
import { stir } from './pace';
import { BITE_PERIOD } from './pets';
import { reducedMotion } from '../utils/reducedMotion';
import { occlusionHole } from './Occluder';
import { dotTrail, risingHearts, sleepyZs } from './particles';
import { makeBowl, questionTexture, sprite, wordTexture } from './sprites';
import { blobShadow, disposeObject, geo, toon } from './toon';
import { drawAbove, frontLayer } from './layers';
import { screenRect } from '../utils/screenRect';

/**
 * The feeding stage: pet + bowl + food + pet area, in "stage units" (pet ≈ 1 unit tall,
 * ground y = 0). The AR/3D rigs only move/scale this stage, so gameplay and animation
 * are identical in every mode.
 */
interface Props {
  animal: Animal;
  /** DOM element that receives touches on the 3D view (the transparent overlay). */
  surface: RefObject<HTMLElement | null>;
  dropRing: RefObject<HTMLDivElement | null>;
  interactive: boolean;
  onPetHeight?: (h: number) => void;
}

type FoodMode = 'none' | 'spawn' | 'drag' | 'fly' | 'eaten' | 'return';
type Act = 'select' | 'idle' | 'walkIn' | 'sniff' | 'eat' | 'chew' | 'yum' | 'happy' | 'walkBack' | 'refuse' | 'confused' | 'tickle' | 'greet' | 'spin' | 'beg' | 'sleep' | 'cheer';

const BOWL = new THREE.Vector3(0, 0, 0.42);
const SPAWN = new THREE.Vector3(0.52, 0, 0.78);
const LIFT = 0.16;
const CHEW_SECONDS = 1.3;
const WORDS = ['Nom!', 'Mmm!', 'Yum!'] as const;
const WORD_SECONDS = 0.75;
const MAX_R = 1.6;
/** Calm moments where the pet is free to play (not in the middle of eating). */
const PLAYFUL: Act[] = ['idle', 'tickle', 'greet', 'spin', 'beg', 'sleep', 'cheer'];
const ACT_LEN: Partial<Record<Act, number>> = { tickle: 1.2, greet: 1.6, spin: 1.2, beg: 2.2, sleep: 5, cheer: 1.3 };

const ACT_MOOD: Record<Act, PetMood> = {
  select: 'select', idle: 'idle', walkIn: 'walk', sniff: 'sniff', eat: 'eat', chew: 'chew', yum: 'yum',
  happy: 'happy', walkBack: 'walk', refuse: 'refuse', confused: 'confused', tickle: 'tickle',
  greet: 'greet', spin: 'spin', beg: 'beg', sleep: 'sleep', cheer: 'excited',
};

export function FeedingWorld({ animal, surface, dropRing, interactive, onPetHeight }: Props) {
  const { gl, camera, scene } = useThree();
  const root = useRef<THREE.Group>(null!);
  const petHolder = useRef<THREE.Group>(null!);
  const foodHolder = useRef<THREE.Group>(null!);
  const ring = useRef<THREE.Mesh>(null!);
  const foodShadow = useRef<THREE.Mesh>(null!);
  const [pet, setPet] = useState<PetModel | null>(null);
  const foodId = useGame((s) => s.foodId);

  const bowlR = animal.bowlSize / 2;
  const dropR = bowlR + 0.15;
  const mouth = pet?.mouthForward ?? 0.4;
  const homeZ = BOWL.z - mouth - 0.32;
  const eatZ = BOWL.z - mouth - 0.04; // close enough to reach in, with the paws outside the bowl

  const bowl = useMemo(() => makeBowl(bowlR, animal.color), [bowlR, animal.color]);
      // The pet's home area, sized so every pet fits comfortably on it.
  const areaRadius = Math.round(Math.max(1.2, -homeZ + 0.62) * 20) / 20;
  const env = useMemo(() => buildEnvironment(animal.home, areaRadius, animal.color), [animal.home, animal.color, areaRadius]);
  useEffect(() => () => disposeObject(env.group), [env]);
  const shadows = useMemo(() => ({ pet: blobShadow(1, 0.3), bowl: blobShadow(bowlR * 2.6, 0.25), food: blobShadow(0.32, 0.25) }), [bowlR]);
  const { hearts, zees, hint } = useMemo(() => ({ hearts: risingHearts(), zees: sleepyZs(), hint: dotTrail(SPAWN, BOWL) }), []);
  useEffect(() => () => [hearts, zees, hint].forEach((p) => disposeObject(p.mesh)), [hearts, zees, hint]);
  const question = useMemo(() => sprite(questionTexture(), 0.3), []);
  const word = useMemo(() => {
    const s = sprite(wordTexture(WORDS[0]), 0.3);
    s.material.depthTest = false; // readable even next to a very fluffy pet
    return s;
  }, []);
  useEffect(() => () => word.material.dispose(), [word]);
  const fx = useMemo(() => createEffects(), []);
  const front = useMemo(() => frontLayer(), []);
  useEffect(() => drawAbove(bowl, 2), [bowl]);
  useEffect(() => () => fx.dispose(), [fx]);

  // Mutable per-frame state lives in refs to avoid React re-renders every frame.
  const st = useRef({
    act: 'select' as Act,
    actT: 0,
    t: 0,
    petZ: homeZ,
    willEat: false,
    limited: false,
    bites: 0,
    biteTotal: 4,
    foodPulse: 0,
    bowlWobble: 0,
    /** Little jump of the food as it lands or is bitten: 1 -> 0. */
    hop: 0,
    munches: 0,
    crumbColors: [] as string[],
    word: { t: 9, x: 0, y: 0, z: 0 },
    prev: new THREE.Vector3(),
    tilt: new THREE.Vector2(),
    look: new THREE.Vector3(),
    // Riding on the child's palm: k = 0 at home … 1 on the palm.
    palm: { on: false, k: 0, lost: 0, cool: 0, pos: new THREE.Vector3(), yaw: 0, fresh: true },
    food: {
      mode: 'none' as FoodMode, id: '', pos: SPAWN.clone(), from: new THREE.Vector3(), t: 0, scale: 1,
      pointerId: -1, x: 0, y: 0, onStage: false,
    },
  });
  const setAct = (a: Act) => {
    st.current.act = a;
    st.current.actT = 0;
  };
  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;

  // ----- Pet loading -----
  useEffect(() => {
    let alive = true;
    let model: PetModel | null = null;
    createPetModel(animal).then(async (m) => {
      // Shaders build in the background, not during a frame. The stage includes crumbs, hearts and
      // stars that are still hidden, so the first bite doesn't have to wait for them either.
      await Promise.all([gl.compileAsync(m.root, camera, scene), root.current && gl.compileAsync(root.current, camera, scene)]);
      if (!alive) return m.dispose();
      model = m;
      drawAbove(m.root, 1);
      petHolder.current.add(m.root);
      m.onEvent((e) => {
        if (e === 'meow' || e === 'bark' || e === 'flap') audio.petSound(animal.sound);
        else if (e === 'sniffAir') audio.play('sniff');
      });
      setPet(m);
      onPetHeight?.(m.height);
      if (useGame.getState().phase === 'feeding') setAct('select');
      audio.petSound(animal.sound);
    });
    return () => {
      alive = false;
      if (model) {
        petHolder.current?.remove(model.root);
        model.dispose();
      }
      setPet(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animal, onPetHeight]);

  useEffect(() => {
    st.current.petZ = homeZ;
  }, [homeZ]);

  // ----- Food models: built once per food, reused -----
  const foodCache = useRef(new Map<string, Edible>());
  useEffect(() => {
    const cache = foodCache.current;
    return () => {
      cache.forEach((e) => disposeObject(e.object));
      cache.clear();
    };
  }, []);

  // Get one picture-textured and one built-in food ready while the pet says hello: together they
  // cover every food shader, so the first food a child grabs doesn't make the picture stutter.
  useEffect(() => {
    if (!pet) return;
    let alive = true;
    const samples = [foods.find((f) => f.model.glb), foods.find((f) => !f.model.glb)];
    const t = setTimeout(async () => {
      for (const f of samples) {
        if (!f || !alive || foodCache.current.has(f.id)) continue;
        const e = await createEdibleFood(f);
        if (!alive || foodCache.current.has(f.id)) return disposeObject(e.object);
        drawAbove(e.object, 2);
        foodCache.current.set(f.id, e);
        await gl.compileAsync(e.object, camera, scene);
      }
      const grains = foods.find((f) => f.id === 'oats');
      const poured = alive && grains && served(grains.id);
      if (poured) await gl.compileAsync(poured.object, camera, scene);
      WORDS.forEach((w) => gl.initTexture(wordTexture(w)));
    }, 600);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [pet, gl, camera, scene]);

  /** The food as it looks in the bowl, if it is poured there from a tin, bag or dish. */
  const served = (id: string) => {
    const key = `${id}:bowl`;
    const food = getFood(id);
    let e = foodCache.current.get(key) ?? null;
    if (!e && food && (e = createServedFood(food))) {
      drawAbove(e.object, 2);
      foodCache.current.set(key, e);
    }
    return e;
  };

  const say = (text: (typeof WORDS)[number], x: number, y: number, z: number) => {
    word.material.map = wordTexture(text);
    st.current.word = { t: 0, x, y, z };
  };

  const showFood = (id: string | undefined) => {
    const f = st.current.food;
    const holder = foodHolder.current;
    holder.clear();
    if (!id) {
      f.mode = 'none';
      f.id = '';
      return;
    }
    f.id = id;
    const cached = foodCache.current.get(id);
    if (cached) {
      cached.reset();
      holder.add(cached.object);
    }
    else {
      const food = getFood(id);
      if (food)
        createEdibleFood(food).then((e) => {
          foodCache.current.set(id, e);
          drawAbove(e.object, 2);
          if (st.current.food.id === id && !holder.children.length) holder.add(e.object);
        });
    }
  };

  /** First tap: the food waits in front of the pet. The next tap feeds it. */
  const putDown = (id: string) => {
    const f = st.current.food;
    showFood(id);
    f.mode = 'spawn';
    f.pos.copy(SPAWN);
    f.scale = 0.01; // pop in
    audio.play('pop');
  };

  useEffect(() => {
    const f = st.current.food;
    if ((f.mode === 'drag' || f.mode === 'return') && f.id === foodId) return;
    if (f.mode === 'fly' || (f.mode === 'eaten' && !foodId) || (f.mode === 'spawn' && f.id === foodId)) return;
    if (foodId) putDown(foodId);
    else showFood(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foodId]);

  // ----- Pointer → stage ground plane -----
  const ray = useMemo(() => new THREE.Raycaster(), []);
  const ndc = useMemo(() => new THREE.Vector2(), []);
  const tmp = useMemo(() => ({ plane: new THREE.Plane(), n: new THREE.Vector3(), p: new THREE.Vector3(), out: new THREE.Vector3() }), []);

  const activeCamera = () => {
    if (gl.xr.isPresenting) {
      const xrCam = gl.xr.getCamera() as THREE.ArrayCamera;
      return (xrCam.cameras?.[0] as THREE.Camera) ?? xrCam;
    }
    return camera;
  };
  const viewRect = () => (gl.xr.isPresenting ? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight } : screenRect(gl.domElement));

  const setRay = (x: number, y: number) => {
    const rect = viewRect();
    ndc.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, activeCamera());
  };

  /** Pointer position on the (lifted) ground plane, in stage-local coordinates. */
  const pointerOnStage = (x: number, y: number) => {
    setRay(x, y);
    const m = root.current.matrixWorld;
    tmp.n.set(0, 1, 0).transformDirection(m);
    tmp.p.set(0, LIFT, 0).applyMatrix4(m);
    tmp.plane.setFromNormalAndCoplanarPoint(tmp.n, tmp.p);
    if (!ray.ray.intersectPlane(tmp.plane, tmp.out)) return null;
    const local = root.current.worldToLocal(tmp.out.clone());
    const r = Math.hypot(local.x, local.z);
    if (r > MAX_R) local.multiplyScalar(MAX_R / r);
    return local;
  };

  const toScreen = (localPos: THREE.Vector3) => {
    const w = root.current.localToWorld(localPos.clone()).project(activeCamera());
    const rect = viewRect();
    return { x: rect.left + ((w.x + 1) / 2) * rect.width, y: rect.top + ((1 - w.y) / 2) * rect.height };
  };
  const screenDistanceTo = (localPos: THREE.Vector3, x: number, y: number) => {
    const s = toScreen(localPos);
    return Math.hypot(s.x - x, s.y - y);
  };

  const canFeed = () => interactiveRef.current && useGame.getState().phase === 'feeding' && !useGame.getState().round.eaten;

  /** A food is waiting (or just settling down), so a tap can feed it. */
  const waiting = () => canFeed() && (st.current.food.mode === 'spawn' || st.current.food.mode === 'return');

  const flyToBowl = () => {
    const f = st.current.food;
    useAR.getState().set({ carry: 'flying' });
    f.mode = 'fly';
    f.from.copy(foodHolder.current.position);
    f.t = 0;
    audio.play('whoosh');
  };

  // Aim in screen pixels: a small or steeply tilted AR bowl should still be easy to hit.
  const aim = (x: number, y: number) => {
    const center = toScreen(BOWL);
    const area = dropRing.current?.parentElement;
    const bounds = area && screenRect(area);
    const radius = THREE.MathUtils.clamp(Math.min(window.innerWidth, window.innerHeight) * 0.18, 54, 84);
    if (bounds) {
      center.x = THREE.MathUtils.clamp(center.x, bounds.left + radius, bounds.right - radius);
      center.y = THREE.MathUtils.clamp(center.y, bounds.top + radius, bounds.bottom - radius);
    }
    const f = st.current.food;
    const inBowl = f.pointerId !== HAND_POINTER_ID && f.onStage && isInBowl(f.pos.x, f.pos.z, { x: BOWL.x, z: BOWL.z, radius: dropR });
    if (dropRing.current && bounds) {
      const style = dropRing.current.style;
      style.width = style.height = `${2 * radius}px`;
      style.transform = `translate(${center.x - radius - bounds.left}px, ${center.y - radius - bounds.top}px)`;
    }
    return Math.hypot(center.x - x, center.y - y) <= radius || inBowl;
  };

  const moveFood = (x: number, y: number) => {
    const f = st.current.food;
    f.x = x;
    f.y = y;
    if (f.pointerId === HAND_POINTER_ID) {
      // Carry at the bowl's depth even above the horizon, where no floor ray can hit.
      const depth = -root.current.localToWorld(hv.a.copy(BOWL)).applyMatrix4(activeCamera().matrixWorldInverse).z;
      f.pos.copy(root.current.worldToLocal(screenToWorld(x, y, Math.max(0.1, depth), hv.b)));
    } else {
      const p = pointerOnStage(x, y);
      f.onStage = !!p;
      if (p) f.pos.set(p.x, LIFT, p.z);
    }
  };

  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const f = st.current.food;

    const onMove = (e: PointerEvent) => {
      if (f.mode !== 'drag' || e.pointerId !== f.pointerId) return;
      carried.far = Math.max(carried.far, Math.hypot(e.clientX - carried.x, e.clientY - carried.y));
      moveFood(e.clientX, e.clientY);
    };
    const onUp = (e: PointerEvent) => {
      if (f.mode !== 'drag' || e.pointerId !== f.pointerId) return;
      // Tapping (or a short pinch on) a card only puts the food down.
      const placed = carried.fromCard && carried.far < 60;
      if (e.type !== 'pointercancel' && canFeed() && !placed) {
        moveFood(e.clientX, e.clientY);
        // Little hands: letting go anywhere feeds. Only carrying it back to the basket puts it away.
        const basket = document.querySelector('[data-basket]')?.getBoundingClientRect();
        if (aim(f.x, f.y) || !basket || carried.far < 60 || e.clientY < basket.top) return flyToBowl();
      }
      useAR.getState().set({ carry: null });
      f.mode = 'return';
      f.from.copy(f.pos);
      f.t = 0;
      audio.play(placed ? 'pop' : 'drop');
    };
    /** How far the food has been carried since it was picked up (screen px). */
    const carried = { x: 0, y: 0, far: 0, fromCard: false };
    const beginDrag = (pointerId: number, x: number, y: number, fromCard = false) => {
      Object.assign(carried, { x, y, far: 0, fromCard });
      f.mode = 'drag';
      f.pointerId = pointerId;
      f.scale = 1;
      moveFood(x, y);
      useAR.getState().set({ carry: pointerId === HAND_POINTER_ID ? 'hand' : 'touch' });
      st.current.prev.copy(f.pos);
      audio.play('pickup');
    };

    const onDown = (e: PointerEvent) => {
      // Ignore touches on UI (buttons, panels); everything else is the 3D view.
      if (!canFeed() || !(e.target instanceof Element) || !el.contains(e.target) || e.target.closest('button,a,input,label,[data-ui]')) return;
      setRay(e.clientX, e.clientY);
      if (waiting()) {
        // When the stage is small (AR), food and bowl can be close on screen: pick the nearer one.
        const dFood = screenDistanceTo(foodHolder.current.position, e.clientX, e.clientY);
        const dBowl = screenDistanceTo(BOWL, e.clientX, e.clientY);
        if (ray.intersectObject(foodHolder.current, true).length > 0 || (dFood < 110 && dFood <= dBowl)) return beginDrag(e.pointerId, e.clientX, e.clientY);
        // The next tap or pinch feeds, wherever it lands: easier for small hands. A food the pet has
        // just refused is only offered again on purpose, by tapping the bowl.
        const { attempts } = useGame.getState().round;
        const refused = attempts.length > 0 && attempts[attempts.length - 1].foodId === f.id;
        if (!refused || ray.intersectObject(bowl, true).length > 0) return flyToBowl();
      }
      if (f.mode === 'drag' || f.mode === 'fly') return;
      // Tap the pet: it giggles.
      if (ray.intersectObject(petHolder.current, true).length > 0) {
        if (!PLAYFUL.includes(st.current.act)) return;
        setAct('tickle');
        audio.play('giggle');
        audio.petSound(animal.sound);
        return;
      }
      // Tap something in the pet's world: it reacts, and so does the pet.
      for (const prop of env.props) {
        if (ray.intersectObject(prop.object, true).length === 0) continue;
        const at = prop.tap();
        if (!at) continue;
        fx.sparkle(at);
        if (st.current.act === 'idle') {
          if (prop.reaction === 'cheer') setAct('tickle');
          else audio.petSound(animal.sound);
        }
        break;
      }
    };

    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    if (import.meta.env.DEV) {
      // Test hook (dev builds only): screen positions + state for automated tests.
      (window as unknown as { __feedLearn: unknown }).__feedLearn = {
        bowl: () => toScreen(BOWL),
        food: () => toScreen(foodHolder.current.position),
        pet: () => toScreen(new THREE.Vector3(0, (pet?.height ?? 1) * 0.45, st.current.petZ)),
        foodMode: () => f.mode,
        act: () => st.current.act,
        palm: () => ({ on: st.current.palm.on, k: st.current.palm.k, hole: { ...occlusionHole }, holder: petHolder.current.position.toArray() }),
      };
    }
    let tapped = -Infinity;
    const unsub = dragBus.subscribe((id, x, y, pid) => {
      if (!canFeed() || f.mode === 'fly' || f.mode === 'drag') return;
      if (useGame.getState().foodId !== id) useGame.getState().selectFood(id);
      if (f.id !== id) showFood(id);
      beginDrag(pid, x, y, true);
    }, () => {
      if (waiting()) flyToBowl();
    }, (id) => {
      if (!canFeed() || f.mode === 'fly' || f.mode === 'drag') return useGame.getState().selectFood(id);
      if (waiting() && f.id === id) {
        // A nervous double tap is still the first tap.
        if (performance.now() - tapped > 350) flyToBowl();
        return;
      }
      tapped = performance.now();
      putDown(id);
      useGame.getState().selectFood(id);
    });
    return () => {
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surface, dropR, bowl, pet, env]);

  // ----- Real-hand petting: waving an open hand over the pet makes it giggle -----
  useEffect(() => {
    let cooldownUntil = 0;
    let strokes = 0;
    const onHand = (e: Event) => {
      const { x, y, speed } = (e as CustomEvent<HandHoverDetail>).detail;
      if (!pet || !canFeed() || useAR.getState().carry || speed < 180) return;
      const now = performance.now();
      setRay(x, y);
      if (ray.intersectObject(petHolder.current, true).length === 0) {
        strokes = Math.max(0, strokes - 1);
        return;
      }
      // A few frames of stroking in a row, not a single pass, counts as petting.
      if (++strokes < 4 || now < cooldownUntil || !PLAYFUL.includes(st.current.act) || st.current.palm.on) return;
      strokes = 0;
      cooldownUntil = now + 2200;
      setAct('tickle');
      audio.play('giggle');
      audio.petSound(animal.sound);
    };
    window.addEventListener('ar-hand', onHand);
    return () => window.removeEventListener('ar-hand', onHand);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pet, animal]);

  useEffect(() => () => void (occlusionHole.on = false), []);

  // ----- Real-hand gestures: the pet (and its world) answer back -----
  useEffect(() => {
    const onGesture = (e: Event) => {
      const { type, x, y } = (e as CustomEvent<GestureDetail>).detail;
      if (!pet || !canFeed() || useAR.getState().carry) return;
      const s = st.current;
      const fm = s.food.mode;
      if (type === 'wave') {
        // Stroking back and forth on the pet is petting (handled above), not waving hello.
        setRay(x, y);
        if (ray.intersectObject(petHolder.current, true).length > 0) return;
      }
      if (type === 'clap') env.react?.celebrate();
      // Never interrupt eating or a food being carried.
      if (!PLAYFUL.includes(s.act) || fm === 'drag' || fm === 'fly') return;
      const top = new THREE.Vector3(0, pet.height + 0.1, 0);
      petHolder.current.localToWorld(top);
      root.current.worldToLocal(top);
      switch (type) {
        case 'wave':
          // Waving hello: it waves back.
          setAct('greet');
          audio.petSound(animal.sound);
          break;
        case 'thumbsUp':
          setAct('spin');
          audio.play('star');
          fx.sparkle(top);
          break;
        case 'peace':
          setAct('beg');
          audio.play('giggle');
          break;
        case 'fist':
          // A closed hand is "shh, nap time" (unless the pet is riding on it: then it hops off).
          if (s.palm.on || s.palm.cool > 0) return;
          setAct('sleep');
          audio.play('whoosh');
          break;
        case 'clap':
          setAct('cheer');
          audio.play('cheer');
          audio.petSound(animal.sound);
          fx.sparkle(top);
          break;
      }
    };
    window.addEventListener('ar-gesture', onGesture);
    return () => window.removeEventListener('ar-gesture', onGesture);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pet, animal, env]);

  // Scratch vectors for hand ↔ stage maths in the frame loop.
  const hv = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), d: new THREE.Vector3() }), []);
  /** A point along the ray through screen (x, y), `depth` world units in front of the camera. */
  const screenToWorld = (x: number, y: number, depth: number, out: THREE.Vector3) => {
    setRay(x, y);
    const cam = activeCamera();
    const fwd = hv.d.set(0, 0, -1).transformDirection(cam.matrixWorld);
    const along = depth / Math.max(0.2, ray.ray.direction.dot(fwd));
    return out.copy(ray.ray.direction).multiplyScalar(along).add(ray.ray.origin);
  };

  // ----- Per-frame director -----
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const s = st.current;
    const f = s.food;
    const holder = foodHolder.current;
    s.actT += dt;
    s.t += dt;
    f.t += dt;
    const foodColors = () => {
      const food = getFood(f.id);
      return food ? [food.color, food.inside ?? food.color] : ['#FFFFFF'];
    };

    // ---- Food movement ----
    if (f.mode === 'spawn') {
      f.scale = Math.min(1, f.scale + dt * 4);
      const gentle = reducedMotion();
      holder.position.set(SPAWN.x, gentle ? 0 : Math.abs(Math.sin(f.t * 3)) * 0.05, SPAWN.z);
      holder.rotation.set(0, holder.rotation.y + (gentle ? 0 : dt * 0.8), 0);
    } else if (f.mode === 'drag') {
      const carry = aim(f.x, f.y) ? 'ready' : f.pointerId === HAND_POINTER_ID ? 'hand' : 'touch';
      if (useAR.getState().carry !== carry) useAR.getState().set({ carry });
      holder.position.lerp(f.pos, 1 - Math.exp(-dt * 60)); // hand positions are already smoothed: don't trail behind
      // Swing a little in the direction of movement, like it's really being carried.
      const vx = (holder.position.x - s.prev.x) / dt, vz = (holder.position.z - s.prev.z) / dt;
      s.tilt.x = THREE.MathUtils.damp(s.tilt.x, THREE.MathUtils.clamp(vz * 0.5, -0.6, 0.6), 10, dt);
      s.tilt.y = THREE.MathUtils.damp(s.tilt.y, THREE.MathUtils.clamp(-vx * 0.5, -0.6, 0.6), 10, dt);
      holder.rotation.set(s.tilt.x, holder.rotation.y + dt * 1.5, s.tilt.y);
    } else if (f.mode === 'fly' || f.mode === 'return') {
      const k = Math.min(1, f.t / (f.mode === 'fly' ? 0.45 : 0.4));
      const target = f.mode === 'fly' ? BOWL : SPAWN;
      holder.position.lerpVectors(f.from, target, k);
      holder.position.y = THREE.MathUtils.lerp(f.from.y, f.mode === 'fly' ? 0.06 : 0, k) + Math.sin(k * Math.PI) * 0.3;
      holder.rotation.x = holder.rotation.z = 0;
      holder.rotation.y += dt * 6 * (1 - k);
      if (k >= 1) {
        if (f.mode === 'return') {
          f.mode = 'spawn';
          f.pos.copy(SPAWN);
          s.foodPulse = 0.6;
        } else {
          // Landed in the bowl!
          s.bowlWobble = 1;
          s.foodPulse = 1;
          audio.play('pop');
          fx.crumbs(new THREE.Vector3(BOWL.x, 0.12, BOWL.z), '#FFF5E6', 6, 0.5);
          const outcome = useGame.getState().dropFood(f.id);
          useAR.getState().set({ carry: null });
          if (!outcome) f.mode = 'spawn';
          else {
            f.mode = 'eaten'; // sits in the bowl while the pet decides
            s.willEat = outcome.eaten;
            s.limited = outcome.cls === 'LIMITED';
            s.bites = 0;
            s.biteTotal = s.limited ? 2 : 4;
            s.hop = 1;
            const poured = s.willEat && served(f.id);
            if (poured) {
              poured.reset();
              holder.clear();
              holder.add(poured.object);
              fx.crumbs(new THREE.Vector3(BOWL.x, 0.16, BOWL.z), foodColors(), 14, 0.6);
            }
            setAct('walkIn');
          }
        }
      }
    } else if (f.mode === 'eaten') {
      const jump = reducedMotion() ? 0 : s.hop;
      holder.position.set(BOWL.x, 0.06 + Math.abs(Math.sin(jump * Math.PI * 2)) * 0.07 * jump, BOWL.z);
      holder.rotation.x = 0;
      holder.rotation.z = Math.sin(jump * Math.PI * 3) * 0.16 * jump;
    }
    s.hop = Math.max(0, s.hop - dt * 2.4);
    s.prev.copy(holder.position);
    s.foodPulse = Math.max(0, s.foodPulse - dt * 5);
    const p = s.foodPulse;
    const fs = f.mode === 'none' ? 0.0001 : Math.max(0.0001, f.scale);
    holder.scale.set(fs * (1 + 0.15 * p), fs * (1 - 0.3 * p), fs * (1 + 0.15 * p));
    holder.visible = f.mode !== 'none';
    foodShadow.current.visible = holder.visible;
    foodShadow.current.position.set(holder.position.x, 0.003, holder.position.z);
    foodShadow.current.scale.setScalar(0.16 * fs * Math.max(0.4, 1 - holder.position.y * 1.5));
    ring.current.visible = f.mode === 'spawn' && canFeed();
    ring.current.position.set(SPAWN.x, 0.004, SPAWN.z);
    ring.current.scale.set(0.2 + Math.sin(f.t * 4) * 0.02, 0.2 + Math.sin(f.t * 4) * 0.02, 0.05);

    // Bowl wobble when food lands / during bites
    s.bowlWobble *= Math.exp(-dt * 4);
    const w = reducedMotion() ? 0 : s.bowlWobble;
    bowl.rotation.set(Math.sin(s.t * 25) * 0.08 * w, 0, Math.cos(s.t * 21) * 0.08 * w);
    bowl.scale.set(bowlR * (1 + 0.04 * w), bowlR * (1 - 0.1 * w * Math.abs(Math.sin(s.t * 25))), bowlR * (1 + 0.04 * w));

    // Hint: dots travelling from the food to the bowl
    hint.mesh.visible = f.mode === 'spawn' && canFeed();
    hint.uniforms.uTime.value = reducedMotion() ? f.t * 0.4 : f.t;

    // ---- Pet acting ----
    const walkTo = (z: number, speed: number) => {
      s.petZ = THREE.MathUtils.damp(s.petZ, z, speed, dt);
    };
    const petTop = (pet?.height ?? 1) + 0.1;
    switch (s.act) {
      case 'select':
        if (s.actT > 1.6) setAct('idle');
        break;
      case 'idle':
        walkTo(homeZ, 4);
        break;
      case 'walkIn':
        walkTo(eatZ, 5);
        if (s.actT > 0.7) {
          setAct('sniff');
          audio.play('sniff');
        }
        break;
      case 'sniff':
        if (s.actT > 0.55) setAct(s.willEat ? 'eat' : 'refuse');
        break;
      case 'eat': {
        const biteIdx = Math.min(s.biteTotal, Math.floor(s.actT / BITE_PERIOD + 0.5));
        while (s.bites < biteIdx) {
          s.bites++;
          const last = s.bites >= s.biteTotal;
          const side = s.bites % 2 ? 1 : -1;
          (foodCache.current.get(`${f.id}:bowl`) ?? foodCache.current.get(f.id))?.bite(s.bites, s.biteTotal, holder.rotation.y);
          fx.crumbs(new THREE.Vector3(BOWL.x + side * 0.05, 0.24, BOWL.z + 0.05), foodColors(), last ? 13 : 9, 1.05);
          audio.play('bite');
          if (!last) say(WORDS[(s.bites - 1) % 2], BOWL.x + (side > 0 ? 0.38 : -0.3), 0.5, BOWL.z + 0.1);
          s.foodPulse = 0.6;
          s.hop = Math.max(s.hop, 0.3);
          s.bowlWobble = Math.max(s.bowlWobble, 0.45);
        }
        // The last mouthful goes down whole.
        if (s.bites >= s.biteTotal) f.scale = THREE.MathUtils.damp(f.scale, 0, 16, dt);
        if (s.actT > s.biteTotal * BITE_PERIOD + 0.15) {
          s.crumbColors = foodColors();
          showFood(undefined);
          setAct('chew');
          s.munches = 0;
          fx.sparkle(new THREE.Vector3(BOWL.x, 0.16, BOWL.z)); // licked clean
        }
        break;
      }
      case 'chew':
        if (pet && s.munches < 3 && s.actT > s.munches * 0.4) {
          s.munches++;
          audio.play('munch');
          fx.crumbs(root.current.worldToLocal(pet.mouth(new THREE.Vector3())), s.crumbColors, 4, 0.35);
        }
        if (s.actT > CHEW_SECONDS) {
          setAct('yum');
          say('Yum!', 0.42, petTop * 0.85, s.petZ + 0.3);
        }
        break;
      case 'yum':
        if (s.actT > 0.7) {
          setAct('happy');
          fx.sparkle(new THREE.Vector3(0, petTop, s.petZ + 0.1));
          audio.petSound(animal.sound);
        }
        break;
      case 'happy':
        walkTo(eatZ - 0.08, 3);
        if (s.actT > 0.4 && !useGame.getState().reactionDone) useGame.getState().setReactionDone();
        if (s.actT > (s.limited ? 1.3 : 2)) setAct('walkBack');
        break;
      case 'walkBack':
        walkTo(homeZ, 4);
        if (s.actT > 0.9) setAct('idle');
        break;
      case 'refuse':
        walkTo(eatZ - 0.12, 4);
        // Nudge the food back out of the bowl with the nose.
        if (s.actT > 0.45 && f.mode === 'eaten') {
          f.mode = 'return';
          f.from.copy(holder.position);
          f.t = 0;
          audio.play('drop');
        }
        if (s.actT > 1.3) setAct('confused');
        break;
      case 'confused':
        if (s.actT > 0.3 && !useGame.getState().reactionDone) useGame.getState().setReactionDone();
        if (s.actT > 1.4) setAct('walkBack');
        break;
      case 'tickle':
      case 'greet':
      case 'spin':
      case 'beg':
      case 'sleep':
      case 'cheer':
        if (s.actT > (ACT_LEN[s.act] ?? 1.2)) setAct('idle');
        break;
    }

    // ---- Real hands: ride on an open palm, follow a pointing finger ----
    const hs = handState;
    const pr = s.palm;
    // Anything going on gets the full frame rate (see pace.ts).
    if ((s.act !== 'idle' && s.act !== 'sleep') || f.mode === 'drag' || f.mode === 'fly' || f.mode === 'return' || hs.present || pr.k > 0) stir();
    const cam = activeCamera();
    const rect = viewRect();
    pr.cool -= dt;
    const playful = canFeed() && PLAYFUL.includes(s.act) && f.mode !== 'drag' && f.mode !== 'fly' && f.mode !== 'eaten';
    if (!pr.on) {
      // Hold a flat open hand still for a moment and the pet hops on.
      if (pet && interactive && playful && pr.cool <= 0 && hs.present && hs.shape === 'open' && hs.still > 0.7 && hs.size > 40) {
        pr.on = true;
        pr.lost = 0;
        pr.fresh = true;
        setAct('idle');
        audio.play('whoosh');
        audio.petSound(animal.sound);
      }
    } else {
      // Hops back down when the hand closes or goes away, or when there is food to eat.
      const holding = hs.present && hs.shape !== 'fist';
      pr.lost = holding ? 0 : pr.lost + dt;
      if (pr.lost > 0.35 || !playful) {
        pr.on = false;
        pr.cool = 1.5;
        audio.play('drop');
      }
    }
    if (pet && pr.on && hs.present) {
      // Put the pet where its feet are on the palm, at the depth where it looks palm-sized.
      const fpx = (rect.height / 2) * cam.projectionMatrix.elements[5];
      const stageScale = root.current.getWorldScale(hv.a).y;
      const want = Math.max(70, hs.size * 1.6);
      const depth = THREE.MathUtils.clamp((fpx * pet.height * stageScale) / want, 0.08, 20);
      const local = root.current.worldToLocal(screenToWorld(hs.palm.x, hs.palm.y - hs.size * 0.05, depth, hv.b));
      if (pr.fresh) pr.pos.copy(local);
      else pr.pos.lerp(local, 1 - Math.exp(-dt * 14));
      const camLocal = root.current.worldToLocal(cam.getWorldPosition(hv.c));
      const yaw = Math.atan2(camLocal.x - pr.pos.x, camLocal.z - pr.pos.z);
      pr.yaw = pr.fresh ? yaw : pr.yaw + Math.atan2(Math.sin(yaw - pr.yaw), Math.cos(yaw - pr.yaw)) * (1 - Math.exp(-dt * 8));
      pr.fresh = false;
    }
    pr.k = THREE.MathUtils.clamp(pr.k + (pr.on && !pr.fresh ? dt : -dt) / 0.45, 0, 1);
    const ride = pr.k * pr.k * (3 - 2 * pr.k);
    const ph = petHolder.current;
    ph.position.set(pr.pos.x * ride, pr.pos.y * ride + Math.sin(pr.k * Math.PI) * 0.35, THREE.MathUtils.lerp(s.petZ, pr.pos.z, ride));
    ph.rotation.y = pr.yaw * ride;

    // Pointing finger: the pet watches it, and the world's butterfly flies over to it.
    const pointing = playful && hs.present && hs.shape === 'point';
    if (pointing) {
      const depth = root.current.getWorldPosition(hv.a).sub(cam.getWorldPosition(hv.c)).length() * 0.9;
      const tip = screenToWorld(hs.tip.x, hs.tip.y, depth, hv.b);
      env.react?.point(root.current.worldToLocal(tip));
    } else env.react?.point(null);

    let mood = ACT_MOOD[s.act];
    const watching = f.mode === 'drag' || f.mode === 'fly';
    if (s.act === 'idle') {
      if (pr.k > 0) mood = hs.speed > 3 ? 'excited' : 'sit';
      else if (Math.abs(s.petZ - homeZ) > 0.03) mood = 'walk';
      else if (watching && Math.hypot(holder.position.x - BOWL.x, holder.position.z - BOWL.z) < 0.55) mood = 'excited';
    }
    if (pet) {
      ph.updateMatrixWorld();
      if (watching) pet.setLook(s.look.set(holder.position.x, holder.position.y + 0.05, holder.position.z - s.petZ));
      else if (pointing && pr.k === 0) pet.setLook(ph.worldToLocal(screenToWorld(hs.tip.x, hs.tip.y, root.current.getWorldPosition(hv.a).sub(cam.getWorldPosition(hv.c)).length() * 0.9, s.look)));
      else if (pr.k > 0.5) pet.setLook(ph.worldToLocal(cam.getWorldPosition(s.look)));
      else pet.setLook(null);
      pet.update(mood, dt);
      shadows.pet.visible = pr.k < 0.05;
      shadows.pet.position.set(0, 0.002, s.petZ);
      shadows.pet.scale.setScalar(pet.mouthForward * 1.1);

      // The pet on the palm is in front of the hand: keep it out of the hand cut-out.
      const carrying = f.mode === 'drag' && f.pointerId === HAND_POINTER_ID;
      occlusionHole.on = carrying || pr.k > 0.2;
      if (carrying) {
        const pos = toScreen(holder.position);
        occlusionHole.x = (pos.x - rect.left) / rect.width;
        occlusionHole.y = (pos.y - rect.top) / rect.height;
        occlusionHole.rx = 44 / rect.width;
        occlusionHole.ry = 44 / rect.height;
      } else if (occlusionHole.on) {
        const feet = ph.localToWorld(hv.a.set(0, 0, 0)).project(cam);
        const head = ph.localToWorld(hv.b.set(0, pet.height, 0)).project(cam);
        const fy = (1 - feet.y) / 2, hy = (1 - head.y) / 2;
        const ry = Math.max(0.02, Math.abs(fy - hy) * 0.62);
        occlusionHole.x = ((feet.x + head.x) / 2 + 1) / 2;
        occlusionHole.y = (fy + hy) / 2;
        occlusionHole.ry = ry;
        occlusionHole.rx = (ry * 0.95 * rect.height) / rect.width;
      }
    }
    fx.update(dt);
    const wd = s.word, wk = (wd.t += dt) / WORD_SECONDS;
    word.visible = wk < 1;
    if (word.visible) {
      const pop = reducedMotion() ? 1 : Math.min(1, wk * 6) * (1 + 0.35 * Math.sin(Math.min(1, wk * 3) * Math.PI));
      word.position.set(wd.x, wd.y + wk * 0.12, wd.z);
      word.scale.set(0.44 * pop, 0.22 * pop, 1);
      word.material.opacity = Math.min(1, (1 - wk) * 3);
    }
    env.update(dt);

    // Reaction sprites (they follow the pet, even onto the palm)
    const px = ph.position.x, py = ph.position.y, pz = ph.position.z;
    hearts.mesh.visible = s.act === 'happy' || s.act === 'tickle' || s.act === 'cheer';
    hearts.uniforms.uTime.value = zees.uniforms.uTime.value = s.actT;
    hearts.uniforms.uSize.value = s.act === 'happy' ? 0.16 : 0.11;
    hearts.uniforms.uFrom.value.set(px, py + petTop, pz + 0.1);
    question.visible = s.act === 'confused';
    question.position.set(px + 0.22, py + petTop + Math.sin(s.actT * 4) * 0.03, pz + 0.1);
    question.scale.setScalar(0.3 * Math.min(1, s.actT * 5));
    zees.mesh.visible = s.act === 'sleep' && s.actT > 0.5;
    zees.uniforms.uFrom.value.set(px + 0.12, py + petTop * 0.8, pz + 0.05);
  });

  return (
    <group ref={root}>
      <primitive object={env.group} />
      <group ref={petHolder} renderOrder={1}>
        <primitive object={front} />
      </group>
      <primitive object={shadows.pet} />
      <group renderOrder={2}>
        <primitive object={bowl} position={[BOWL.x, 0, BOWL.z]} />
      </group>
      <primitive object={shadows.bowl} position={[BOWL.x, 0.002, BOWL.z]} />
      <group ref={foodHolder} renderOrder={2} />
      <primitive object={shadows.food} ref={foodShadow} />
      <primitive object={fx.group} />
      <mesh ref={ring} geometry={geo.torus()} material={toon('#FFFFFF', { opacity: 0.85 })} rotation={[-Math.PI / 2, 0, 0]} scale={[0.2, 0.2, 0.05]} />
      <primitive object={hint.mesh} />
      <primitive object={hearts.mesh} />
      <primitive object={question} />
      <group renderOrder={3}>
        <primitive object={word} />
      </group>
      <primitive object={zees.mesh} />
    </group>
  );
}
