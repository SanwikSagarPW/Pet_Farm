import * as THREE from 'three';
import type { PetMood } from '../game/types';
import { quality } from '../quality';
import { bakeSculpt, Sculpt } from './petSculpt';
import { addSkinned, bakeMeshes, featherSkinMaterial, furShellMaterial, furTime, geo, mergedMaterial, mesh, petSkinMaterial, pivot, shellGeometry, skinParts, toon, toonParts } from './toon';

/** Seconds per bite while eating. The feeding director uses the same value to sync crumbs and sounds. */
export const BITE_PERIOD = 0.46;

type Kind = 'rabbit' | 'cat' | 'dog' | 'chick';

export interface PetDetail {
  /** Number of fur layers. */
  shells: number;
  /** Shown at card size. */
  small: boolean;
}

interface Fidget {
  name: string;
  t: number;
  dur: number;
}

interface AnimState {
  t: number;
  mt: number;
  mood: PetMood;
  blink: number;
  blinkT: number;
  look: THREE.Vector3 | null;
  lookYaw: number;
  lookPitch: number;
  fidget: Fidget | null;
  nextFidget: number;
}

/** Named animation pivots of a procedural pet. The pet faces +Z and stands on y = 0. */
export interface PetRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  eyes: THREE.Object3D[];
  ears: THREE.Group[];
  legs: THREE.Group[];
  wings: THREE.Group[];
  tail?: THREE.Group;
  /** Scaled on Y to open (rabbit). */
  mouth?: THREE.Object3D;
  /** Rotated on X to open (puppy jaw, chick lower beak). */
  jaw?: THREE.Group;
  nose?: THREE.Object3D;
  kind: Kind;
  height: number;
  /** How far in front of the root the mouth is (used to stop at the bowl). */
  mouthForward: number;
  anim: AnimState;
  onEvent?: (event: string) => void;
}

const S = geo.sphere;
type V3 = [number, number, number];

const eye = (pos: V3, r: number) => pivot(pos, mesh(S(), '#2E2520', [0, 0, 0], r), mesh(S(10), '#FFFFFF', [r * 0.35, r * 0.4, r * 0.75], r * 0.32));

const blushes = new Map<string, THREE.BufferGeometry>();
/** Both rosy cheeks, as one see-through mesh. */
function blush([x, y, z]: V3, r: number) {
  const key = `${x},${y},${z},${r}`;
  let g = blushes.get(key);
  if (!g) {
    const cheeks = [x, -x].map((cx) => mesh(S(12), '#FFFFFF', [cx, y, z], [r, r * 0.6, r * 0.3]) as Parameters<typeof bakeMeshes>[1][number]);
    g = bakeMeshes(pivot([0, 0, 0], ...cheeks), cheeks);
    g.userData.shared = true;
    blushes.set(key, g);
  }
  return new THREE.Mesh(g, toon('#F7A1A1', { opacity: 0.75 }));
}

function newRig(kind: Kind, height: number, mouthForward: number): PetRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  return {
    root,
    body,
    head: new THREE.Group(),
    eyes: [],
    ears: [],
    legs: [],
    wings: [],
    kind,
    height,
    mouthForward,
    anim: { t: Math.random() * 10, mt: 0, mood: 'idle', blink: 2, blinkT: 0, look: null, lookYaw: 0, lookPitch: 0, fidget: null, nextFidget: 2 + Math.random() * 2 },
  };
}

/** The merged small parts of each kind of pet. */
const extras = new Map<Kind, THREE.BufferGeometry>();

/**
 * Bakes the sculpt into ONE skinned mesh bound to the rig's pivots, plus (for furry pets)
 * fur shells over the same mesh. The small parts (eyes, nose, tongue, whiskers...) become one
 * more skinned mesh, so a whole pet is four draw calls however many parts it has.
 */
async function finish(r: PetRig, s: Sculpt, surface: 'fur' | 'feather', { shells, small }: PetDetail) {
  // Bake in the rest pose (ears have a resting tilt).
  r.ears.forEach((e) => e.rotation.set(...((e.userData.rest as V3) ?? [0, 0, 0])));
  const geometry = await bakeSculpt(r.kind, r.root, s);
  const bones = s.bones();
  const parts = skinParts(r.root, toonParts(r.root), bones, extras.get(r.kind));
  parts.userData.shared = true;
  extras.set(r.kind, parts);
  r.root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones as unknown as THREE.Bone[]);
  addSkinned(r.root, geometry, surface === 'feather' ? featherSkinMaterial() : petSkinMaterial(), skeleton);
  if (surface === 'fur') addSkinned(r.root, shellGeometry(geometry, shells), furShellMaterial(small ? 38 : quality.strands), skeleton);
  addSkinned(r.root, parts, mergedMaterial('skinned'), skeleton);

  // Touches and petting test this simple egg shape instead of every triangle of the pet.
  const hit = mesh(S(8), '#FFFFFF');
  geometry.boundingBox!.getCenter(hit.position);
  geometry.boundingBox!.getSize(hit.scale).multiplyScalar(0.5);
  hit.visible = false;
  r.root.add(hit);
  return r;
}
/** Four legs in the order front-left, front-right, back-left, back-right; each one bone with a paw. */
function addLegs(r: PetRig, s: Sculpt, xs: number, zf: number, zb: number, hip: number, len: number, rad: number, color: string, paw: string) {
  for (const [x, z] of [[-xs, zf], [xs, zf], [-xs, zb], [xs, zb]]) {
    const leg = pivot([x, hip, z]);
    r.legs.push(leg);
    r.body.add(leg);
    s.cone(leg, [0, 0.06, 0], [0, -len + 0.05, 0.005], rad * 1.15, rad * 0.9, color, { k: 0.07, furLen: 0.55 });
    s.ell(leg, [0, -len + 0.035, 0.025], [rad * 1.2, rad * 0.75, rad * 1.45], paw, { k: 0.04, furLen: 0.45 });
  }
}

function buildRabbit(d: PetDetail): Promise<PetRig> {
  const r = newRig('rabbit', 0.9, 0.42);
  const s = new Sculpt();
  const W = '#FFFBF5', B = '#B98058', P = '#F6B5B5';
  s.ell(r.body, [0, 0.32, -0.05], [0.34, 0.31, 0.4], W, { k: 0.08 })
    .ell(r.body, [0, 0.27, 0.16], [0.24, 0.22, 0.2], W, { k: 0.1 })
    .ell(r.body, [0.18, 0.07, -0.06], [0.11, 0.07, 0.2], W, { k: 0.08, furLen: 0.6 })
    .ell(r.body, [-0.18, 0.07, -0.06], [0.11, 0.07, 0.2], W, { k: 0.08, furLen: 0.6 })
    .paint(r.body, [0.08, 0.5, -0.14], [0.26, 0.18, 0.26], B, 0.45);
  for (const side of [-1, 1]) {
    const paw = pivot([side * 0.11, 0.16, 0.2]);
    r.legs.push(paw);
    r.body.add(paw);
    s.ell(paw, [0, -0.1, 0.06], [0.07, 0.06, 0.09], W, { k: 0.06, furLen: 0.5 });
  }
  r.tail = pivot([0, 0.32, -0.44]);
  r.body.add(r.tail);
  s.ell(r.tail, [0, 0, -0.02], 0.1, W, { k: 0.05, furLen: 1.4 });

  const h = pivot([0, 0.52, 0.2]);
  r.head = h;
  r.body.add(h);
  s.ell(h, [0, 0.13, 0.05], [0.27, 0.25, 0.25], W, { k: 0.12 })
    .ell(h, [0.1, 0.05, 0.2], [0.11, 0.09, 0.1], W, { k: 0.06, furLen: 0.5 })
    .ell(h, [-0.1, 0.05, 0.2], [0.11, 0.09, 0.1], W, { k: 0.06, furLen: 0.5 })
    .clear(h, [-0.11, 0.17, 0.27], 0.075)
    .clear(h, [0.11, 0.17, 0.27], 0.075)
    .clear(h, [0, 0.07, 0.3], [0.07, 0.07, 0.07]);
  h.add(blush([0.17, 0.06, 0.22], 0.05));
  r.nose = pivot([0, 0.1, 0.3], mesh(S(), P, [0, 0, 0], [0.04, 0.03, 0.03]));
  r.mouth = pivot([0, 0.005, 0.275], mesh(S(10), '#7A4E4E', [0, 0, 0], [0.028, 0.03, 0.014]), mesh(geo.box(), '#FFFFFF', [0, 0.014, 0.008], [0.022, 0.014, 0.006]));
  h.add(r.nose, r.mouth);
  const eL = eye([-0.11, 0.17, 0.28], 0.045), eR = eye([0.11, 0.17, 0.28], 0.045);
  h.add(eL, eR);
  r.eyes.push(eL, eR);
  for (const side of [-1, 1]) {
    const ear = pivot([side * 0.09, 0.33, 0]);
    ear.userData.rest = [0, 0, -side * 0.15];
    h.add(ear);
    r.ears.push(ear);
    s.ell(ear, [0, 0.22, 0], [0.075, 0.3, 0.045], side > 0 ? B : W, { k: 0.05, furLen: 0.35 })
      .paint(ear, [0, 0.22, 0.04], [0.045, 0.24, 0.04], P, 0.35)
      .clear(ear, [0, 0.22, 0.04], [0.05, 0.25, 0.04]);
  }
  return finish(r, s, 'fur', d);
}

function buildCat(d: PetDetail): Promise<PetRig> {
  const r = newRig('cat', 0.95, 0.5);
  const s = new Sculpt();
  const O = '#F2A65A', D = '#D9803A', C = '#FFF1DC', P = '#F48FA0';
  s.ell(r.body, [0, 0.38, 0], [0.22, 0.2, 0.36], O, { k: 0.08 })
    .paint(r.body, [0, 0.27, 0.1], [0.17, 0.12, 0.32], C, 0.5);
  for (const z of [-0.16, 0, 0.16]) s.paint(r.body, [0, 0.57, z], [0.24, 0.07, 0.045], D, 0.5);
  addLegs(r, s, 0.11, 0.2, -0.2, 0.28, 0.26, 0.055, O, C);

  r.tail = pivot([0, 0.45, -0.33]);
  r.body.add(r.tail);
  s.cone(r.tail, [0, -0.02, 0.03], [0, 0.34, -0.13], 0.045, 0.04, O, { k: 0.05, furLen: 0.8 })
    .ell(r.tail, [0, 0.36, -0.14], 0.05, D, { k: 0.04, furLen: 1.1 });

  const h = pivot([0, 0.6, 0.32]);
  r.head = h;
  r.body.add(h);
  s.ell(h, [0, 0.08, 0.02], [0.22, 0.19, 0.19], O, { k: 0.1 })
    .ell(h, [0.07, 0.02, 0.15], [0.09, 0.07, 0.07], C, { k: 0.05, furLen: 0.45 })
    .ell(h, [-0.07, 0.02, 0.15], [0.09, 0.07, 0.07], C, { k: 0.05, furLen: 0.45 })
    .paint(h, [0, 0.2, 0.1], [0.1, 0.05, 0.12], D, 0.5)
    .clear(h, [-0.08, 0.11, 0.19], 0.065)
    .clear(h, [0.08, 0.11, 0.19], 0.065)
    .clear(h, [0, 0.05, 0.21], [0.05, 0.05, 0.05]);
  h.add(blush([0.15, 0.04, 0.14], 0.04));
  for (const side of [-1, 1]) for (const tilt of [0.12, -0.08]) h.add(mesh(geo.box(), '#FFFFFF', [side * 0.17, 0.03 + tilt * 0.15, 0.17], [0.13, 0.006, 0.006], [0, 0, side * tilt]));
  r.nose = pivot([0, 0.065, 0.21], mesh(S(10), P, [0, 0, 0], [0.026, 0.018, 0.015]));
  r.mouth = pivot([0, 0.025, 0.2], mesh(S(10), '#7A4E4E', [0, 0, 0], [0.026, 0.024, 0.012]), mesh(S(10), P, [0, -0.008, 0.006], [0.014, 0.01, 0.006]));
  h.add(r.nose, r.mouth);
  const eL = eye([-0.08, 0.11, 0.195], 0.042), eR = eye([0.08, 0.11, 0.195], 0.042);
  h.add(eL, eR);
  r.eyes.push(eL, eR);
  for (const side of [-1, 1]) {
    const ear = pivot([side * 0.11, 0.21, 0]);
    ear.userData.rest = [0, 0, -side * 0.25];
    h.add(ear);
    r.ears.push(ear);
    s.cone(ear, [0, -0.02, 0], [0, 0.17, 0], 0.075, 0.01, O, { k: 0.04, furLen: 0.35 })
      .paint(ear, [0, 0.05, 0.04], [0.045, 0.09, 0.035], P, 0.4)
      .clear(ear, [0, 0.05, 0.045], [0.05, 0.1, 0.035]);
  }
  return finish(r, s, 'fur', d);
}

function buildDog(d: PetDetail): Promise<PetRig> {
  const r = newRig('dog', 1.0, 0.55);
  const s = new Sculpt();
  const G = '#E8B96A', C = '#FFF1DC', E = '#A8703E';
  s.ell(r.body, [0, 0.42, 0], [0.25, 0.23, 0.36], G, { k: 0.08 })
    .paint(r.body, [0, 0.36, 0.26], [0.17, 0.18, 0.15], C, 0.5)
    .paint(r.body, [0.13, 0.55, -0.1], [0.13, 0.09, 0.15], E, 0.45);
  addLegs(r, s, 0.13, 0.2, -0.2, 0.3, 0.28, 0.065, G, C);
  // Collar with a little tag
  r.body.add(mesh(geo.torus(), '#F18C7B', [0, 0.6, 0.27], [0.15, 0.15, 0.1], [Math.PI / 2 - 0.4, 0, 0]), mesh(S(10), '#F5CB69', [0, 0.53, 0.39], 0.03));

  r.tail = pivot([0, 0.52, -0.33]);
  r.body.add(r.tail);
  s.cone(r.tail, [0, -0.02, 0.03], [0, 0.2, -0.08], 0.045, 0.04, G, { k: 0.05, furLen: 1.1 })
    .ell(r.tail, [0, 0.22, -0.09], 0.048, C, { k: 0.04, furLen: 1.2 });

  const h = pivot([0, 0.68, 0.3]);
  r.head = h;
  r.body.add(h);
  s.ell(h, [0, 0.1, 0.02], [0.24, 0.22, 0.22], G, { k: 0.1 })
    .ell(h, [0, 0.01, 0.18], [0.13, 0.1, 0.12], C, { k: 0.06, furLen: 0.4 })
    .paint(h, [0, 0.2, 0.14], [0.06, 0.07, 0.06], C, 0.5)
    .clear(h, [-0.09, 0.14, 0.21], 0.075)
    .clear(h, [0.09, 0.14, 0.21], 0.075)
    .clear(h, [0, 0.06, 0.3], [0.07, 0.06, 0.06])
    .clear(h, [0, -0.07, 0.24], [0.08, 0.06, 0.1]);
  h.add(blush([0.16, 0.05, 0.16], 0.045));
  r.nose = pivot([0, 0.06, 0.3], mesh(S(), '#3B2A22', [0, 0, 0], [0.045, 0.035, 0.03]), mesh(S(8), '#FFFFFF', [0.015, 0.015, 0.022], 0.009));
  // Lower jaw (part of the mesh, bare) with a pink tongue hanging out
  r.jaw = pivot([0, -0.03, 0.14], mesh(S(10), '#F2677A', [0, -0.055, 0.13], [0.05, 0.018, 0.1], [0.35, 0, 0]));
  s.ell(r.jaw, [0, -0.03, 0.06], [0.1, 0.045, 0.09], C, { k: 0.03, fur: 0 });
  h.add(r.nose, r.jaw);
  const eL = eye([-0.09, 0.14, 0.215], 0.05), eR = eye([0.09, 0.14, 0.215], 0.05);
  h.add(eL, eR);
  r.eyes.push(eL, eR);
  for (const side of [-1, 1]) {
    // Floppy ears hang down from the top of the head.
    const ear = pivot([side * 0.19, 0.22, 0]);
    h.add(ear);
    r.ears.push(ear);
    s.ell(ear, [side * 0.04, -0.11, 0], [0.07, 0.15, 0.1], E, { k: 0.025, furLen: 0.9, rot: [0, 0, side * 0.2] });
  }
  return finish(r, s, 'fur', d);
}

function buildChick(d: PetDetail): Promise<PetRig> {
  // Stylised chick: one round feathered body with a pale belly, wings, a tail fan and a beak.
  const r = newRig('chick', 1.0, 0.36);
  const s = new Sculpt();
  const Y = '#FFD23F', Y2 = '#F7B52C', Y3 = '#FFF0A8', O = '#FF9A3C';
  const F = { fur: 0, feather: 1 };
  s.ell(r.body, [0, 0.38, 0], [0.34, 0.32, 0.34], Y, { ...F, k: 0.08 }).paint(r.body, [0, 0.3, 0.16], [0.24, 0.22, 0.22], Y3, 0.6);
  r.tail = pivot([0, 0.42, -0.3]);
  r.body.add(r.tail);
  for (const x of [-0.05, 0, 0.05]) s.cone(r.tail, [x * 0.6, -0.02, 0.04], [x * 1.6, 0.07, -0.14], 0.05, 0.012, Y2, { ...F, feather: 0.4, k: 0.04 });
  for (const side of [-1, 1]) {
    const wing = pivot([side * 0.31, 0.45, 0]);
    r.wings.push(wing);
    r.body.add(wing);
    s.ell(wing, [side * 0.02, -0.06, 0], [0.07, 0.16, 0.2], Y2, { ...F, k: 0.04 });
    const leg = pivot([side * 0.1, 0.12, 0.02]);
    r.legs.push(leg);
    r.body.add(leg);
    s.cone(leg, [0, 0.02, 0], [0, -0.09, 0], 0.024, 0.022, O, { fur: 0, k: 0.015 }).ell(leg, [0, -0.1, 0.035], [0.065, 0.022, 0.075], O, { fur: 0, k: 0.02 });
  }
  const h = pivot([0, 0.6, 0.04]);
  r.head = h;
  r.body.add(h);
  s.ell(h, [0, 0.15, 0.02], 0.26, Y, { ...F, k: 0.1 })
    .paint(h, [0, 0.06, 0.18], [0.16, 0.1, 0.12], Y3, 0.6)
    // A cheeky head tuft
    .cone(h, [0, 0.36, 0], [0.01, 0.5, 0.01], 0.035, 0.006, Y, { ...F, feather: 0, k: 0.03 })
    .cone(h, [0.03, 0.35, -0.01], [0.08, 0.46, -0.03], 0.03, 0.005, Y, { ...F, feather: 0, k: 0.03 })
    .cone(h, [-0.03, 0.35, -0.01], [-0.08, 0.46, -0.03], 0.03, 0.005, Y, { ...F, feather: 0, k: 0.03 })
    // Upper beak
    .cone(h, [0, 0.145, 0.235], [0, 0.135, 0.34], 0.05, 0.01, O, { fur: 0, k: 0.012 });
  h.add(blush([0.17, 0.09, 0.19], 0.05));
  r.jaw = pivot([0, 0.115, 0.25]);
  s.cone(r.jaw, [0, 0, 0], [0, 0, 0.075], 0.035, 0.008, '#E8873A', { fur: 0, k: 0.008 });
  h.add(r.jaw);
  const eL = eye([-0.1, 0.19, 0.235], 0.048), eR = eye([0.1, 0.19, 0.235], 0.048);
  h.add(eL, eR);
  r.eyes.push(eL, eR);
  return finish(r, s, 'feather', d);
}

/** Each builder resolves once the pet's mesh is ready. */
export const PET_BUILDERS: Record<string, (d: PetDetail) => Promise<PetRig>> = { rabbit: buildRabbit, cat: buildCat, dog: buildDog, chick: buildChick };

// ---------------------------------------------------------------------------------------
// Animation – cheap transform updates only (no skinning), so it runs well on old phones.
// ---------------------------------------------------------------------------------------

const FIDGETS: Record<Kind, string[]> = {
  rabbit: ['sniffAir', 'groom', 'earFlick'],
  cat: ['bodyLick', 'pawLick', 'tailSwish', 'bodyLick', 'earFlick', 'meow', 'stretch'],
  dog: ['wagBig', 'sniffAir', 'bark', 'playBow'],
  chick: ['peck', 'flap', 'lookAround'],
};
const FIDGET_DUR: Record<string, number> = { bodyLick: 3.4, sniffAir: 1, hop: 0.8, groom: 1.4, earFlick: 0.6, tailSwish: 1.2, pawLick: 1.6, meow: 1, stretch: 1.8, wagBig: 1.2, bark: 0.9, playBow: 1.5, peck: 1.2, flap: 0.8, lookAround: 1.5 };
const LOOKING_MOODS: PetMood[] = ['idle', 'walk', 'excited', 'sit'];

const clamp = THREE.MathUtils.clamp;
const damp = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

export function animatePet(r: PetRig, mood: PetMood, dt: number) {
  const a = r.anim;
  a.t += dt;
  furTime.value = performance.now() / 1000;
  if (a.mood !== mood) {
    a.mood = mood;
    a.mt = 0;
  } else a.mt += dt;
  const { t, mt } = a;
  const { body, head, kind } = r;
  const side = (i: number) => (i === 0 ? -1 : 1);

  // ---- reset to rest pose ----
  body.position.set(0, 0, 0);
  body.rotation.set(0, 0, 0);
  body.scale.set(1, 1, 1);
  head.rotation.set(0, 0, 0);
  head.scale.set(1, 1, 1);
  r.legs.forEach((l) => l.rotation.set(0, 0, 0));
  r.wings.forEach((w) => w.rotation.set(0, 0, 0));
  r.ears.forEach((e) => e.rotation.set(...((e.userData.rest as [number, number, number]) ?? [0, 0, 0])));
  r.tail?.rotation.set(0, 0, 0);
  r.jaw?.rotation.set(0, 0, 0);
  r.nose?.scale.set(1, 1, 1);
  let open = kind === 'dog' ? 0.34 : 0.05; // puppies keep the tongue out
  let eyeY = 1;
  let eyeSize = 1;

  // ---- blinking ----
  a.blink -= dt;
  if (a.blink < 0) {
    a.blink = 2 + Math.random() * 3;
    a.blinkT = 0.14;
  }
  a.blinkT -= dt;
  if (a.blinkT > 0) eyeY = 0.1;

  const breathe = Math.sin(t * 2.2) * 0.02;
  const wiggleNose = (amt: number, speed = 28) => r.nose?.scale.set(1 + Math.abs(Math.sin(t * speed)) * amt, 1 - Math.abs(Math.sin(t * speed)) * amt * 0.5, 1);
  const wagTail = (speed: number, amt: number) => {
    if (!r.tail) return;
    if (kind === 'cat' || kind === 'dog') r.tail.rotation.z = Math.sin(t * speed) * amt;
    else r.tail.rotation.y = Math.sin(t * speed) * amt;
  };

  switch (mood) {
    case 'idle': {
      body.scale.set(1 - breathe * 0.5, 1 + breathe, 1 - breathe * 0.5);
      head.rotation.y = Math.sin(t * 0.6) * 0.18;
      head.rotation.x = Math.sin(t * 1.1) * 0.04;
      r.ears.forEach((e, i) => (e.rotation.x += Math.sin(t * 2 + i) * 0.05));
      wagTail(kind === 'dog' ? 6 : kind === 'cat' ? 1.2 : 4, kind === 'dog' ? 0.35 : kind === 'cat' ? 0.25 : 0.2);
      if (kind === 'rabbit') wiggleNose(0.12, 18);
      if (kind === 'dog') open += Math.sin(t * 9) * 0.07;
      // Random little "life" moments when nothing else is happening.
      if (!a.look) {
        if (!a.fidget) {
          a.nextFidget -= dt;
          if (a.nextFidget <= 0) {
            const list = FIDGETS[kind];
            const name = list[Math.floor(Math.random() * list.length)];
            a.fidget = { name, t: 0, dur: FIDGET_DUR[name] };
            a.nextFidget = 2.5 + Math.random() * 3.5;
            r.onEvent?.(name);
          }
        }
        if (a.fidget) {
          const f = a.fidget;
          f.t += dt;
          const k = f.t / f.dur;
          const env = Math.sin(Math.PI * clamp(k, 0, 1));
          switch (f.name) {
            case 'sniffAir':
              head.rotation.x -= 0.28 * env;
              wiggleNose(0.3 * env, 32);
              r.ears.forEach((e) => (e.rotation.x += 0.2 * env));
              break;
            case 'hop':
              body.scale.y *= 1 + Math.sin(k * Math.PI * 2) * 0.05;
              r.wings.forEach((w, i) => (w.rotation.z = -side(i) * 0.6 * env));
              break;
            case 'groom':
              head.rotation.x += 0.45 * env;
              head.rotation.z = Math.sin(t * 14) * 0.15 * env;
              r.legs.forEach((l) => (l.rotation.x = -0.9 * env));
              eyeY = Math.min(eyeY, 1 - 0.85 * env);
              break;
            case 'earFlick':
              r.ears[k < 0.5 ? 0 : 1].rotation.x += Math.sin(k * Math.PI * 4) * 0.6;
              break;
            case 'tailSwish':
              if (r.tail) r.tail.rotation.z = Math.sin(k * Math.PI * 4) * 0.8 * env;
              break;
            case 'bodyLick': {
              // Curl round and lick the flank, with quick little tongue strokes.
              head.rotation.x += 0.8 * env;
              head.rotation.y = -1.1 * env + Math.sin(t * 9) * 0.06 * env;
              head.rotation.z = 0.35 * env;
              body.rotation.z = 0.1 * env;
              body.rotation.y = -0.2 * env;
              open = 0.3 * env * (0.5 + 0.5 * Math.sin(t * 10));
              eyeY = Math.min(eyeY, 1 - 0.75 * env);
              r.ears.forEach((e) => (e.rotation.x -= 0.15 * env));
              break;
            }
            case 'pawLick': {
              // Cat lifts a front paw and licks it.
              r.legs[0].rotation.x = -1.1 * env;
              head.rotation.x += 0.4 * env;
              head.rotation.y = -0.25 * env;
              open = 0.35 * env * Math.abs(Math.sin(t * 12));
              eyeY = Math.min(eyeY, 1 - 0.6 * env);
              break;
            }
            case 'meow':
              head.rotation.x -= 0.3 * env;
              open = 0.85 * env;
              r.ears.forEach((e) => (e.rotation.x += 0.15 * env));
              break;
            case 'stretch':
              // Front down, back up, with a big yawn.
              body.rotation.x = 0.18 * env;
              r.legs[0].rotation.x = r.legs[1].rotation.x = -0.5 * env;
              head.rotation.x -= 0.25 * env;
              open = 0.8 * env;
              eyeY = Math.min(eyeY, 1 - 0.9 * env);
              if (r.tail) r.tail.rotation.x = -0.3 * env;
              break;
            case 'wagBig':
              if (r.tail) r.tail.rotation.z = Math.sin(t * 22) * 0.7 * env;
              body.rotation.y = Math.sin(t * 22) * 0.05 * env;
              open = 0.55 * env;
              break;
            case 'bark':
              head.rotation.x -= 0.2 * env + Math.abs(Math.sin(k * Math.PI * 4)) * 0.1;
              open = Math.abs(Math.sin(k * Math.PI * 4)) * env;
              break;
            case 'playBow':
              body.rotation.x = 0.25 * env;
              body.position.y -= 0.04 * env;
              r.legs[0].rotation.x = r.legs[1].rotation.x = -0.65 * env;
              if (r.tail) r.tail.rotation.z = Math.sin(t * 20) * 0.6 * env;
              open = 0.6 * env;
              break;
            case 'peck':
              head.rotation.x += Math.max(0, Math.sin(k * Math.PI * 6)) * 0.9;
              body.rotation.x += 0.2 * env;
              break;
            case 'flap':
              r.wings.forEach((w, i) => (w.rotation.z = -side(i) * Math.abs(Math.sin(t * 25)) * 1.1 * env));
              open = 0.6 * env;
              break;
            case 'lookAround':
              head.rotation.y = (k < 0.33 ? 0.6 : k < 0.66 ? -0.6 : 0) * env;
              break;
          }
          if (f.t >= f.dur) a.fidget = null;
        }
      }
      break;
    }
    case 'select': {
      const k = clamp(1 - mt / 1.6, 0, 1);
      body.rotation.y = Math.sin(mt * 2.5) * 0.12 * k;
      head.rotation.x = -0.15;
      open = 0.5 * k;
      r.wings.forEach((w, i) => (w.rotation.z = -side(i) * Math.abs(Math.sin(mt * 18)) * 0.8 * k));
      r.ears.forEach((e, i) => (e.rotation.x = Math.sin(mt * 9 + i) * 0.3 * k));
      break;
    }
    case 'walk': {
      const f = kind === 'rabbit' ? 8 : 10;
      body.rotation.z = Math.sin(t * f * 0.5) * 0.03;
      r.legs.forEach((l, i) => (l.rotation.x = Math.sin(t * f + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI : 0)) * 0.45));
      r.wings.forEach((w, i) => (w.rotation.z = -side(i) * (0.2 + Math.sin(t * 14) * 0.15)));
      wagTail(6, 0.3);
      head.rotation.x = Math.sin(t * f) * 0.05;
      break;
    }
    case 'excited': {
      // Food is coming! Little bounces, perked ears, wagging tail.
      body.rotation.z = Math.sin(mt * 9) * 0.05;
      r.ears.forEach((e, i) => (e.rotation.x = 0.25 + Math.sin(mt * 12 + i) * 0.1));
      r.wings.forEach((w, i) => (w.rotation.z = -side(i) * Math.abs(Math.sin(mt * 16)) * 0.6));
      r.legs.forEach((l, i) => (l.rotation.x = Math.sin(mt * 9 + i) * 0.15));
      wagTail(kind === 'dog' ? 22 : 14, kind === 'dog' ? 0.7 : 0.5);
      open = kind === 'dog' ? 0.65 + 0.15 * Math.sin(mt * 18) : 0.35; // puppies pant with the tongue out
      eyeSize = 1.15;
      if (kind === 'rabbit') wiggleNose(0.25, 30);
      break;
    }
    case 'sniff': {
      head.rotation.x = (kind === 'chick' ? 0.45 : 0.5) + Math.sin(mt * 3) * 0.05;
      head.rotation.y = Math.sin(mt * 5) * 0.15;
      body.rotation.x = 0.06;
      r.ears.forEach((e) => (e.rotation.x += 0.15));
      wiggleNose(0.3, 32);
      wagTail(5, 0.2);
      eyeSize = 1.1;
      break;
    }
    case 'eat': {
      const p = (mt % BITE_PERIOD) / BITE_PERIOD;
      let curve = 0.5 - 0.5 * Math.cos(2 * Math.PI * p); // 0 → 1 (bite at p = 0.5) → 0
      if (kind === 'chick') curve = curve ** 3; // quick peck
      head.rotation.x = (kind === 'chick' ? 0.35 : kind === 'dog' ? 0.5 : 0.45) + (kind === 'chick' ? 0.75 : 0.25) * curve;
      head.rotation.y = Math.sin(mt * 2) * 0.05;
      open = p < 0.42 ? p / 0.42 : p < 0.52 ? (0.52 - p) / 0.1 : 0.15 * Math.abs(Math.sin(mt * 20));
      const snap = Math.exp(-((p - 0.5) ** 2) / 0.004);
      body.scale.set(1 + 0.03 * snap, 1 - 0.05 * snap, 1 + 0.03 * snap);
      body.rotation.x = 0.08;
      r.ears.forEach((e) => (e.rotation.x += 0.1 + 0.15 * snap));
      r.wings.forEach((w, i) => (w.rotation.z = -side(i) * 0.25 * snap));
      wagTail(10, 0.4);
      wiggleNose(0.2, 26);
      break;
    }
    case 'chew': {
      head.rotation.x = 0.05;
      body.rotation.z = Math.sin(mt * 3) * 0.03;
      const munch = Math.sin(mt * (kind === 'rabbit' ? 16 : 11));
      open = 0.2 + 0.25 * Math.abs(munch);
      // Full cheeks: the head gets wider and lower with every munch.
      head.scale.set(1.05 + 0.035 * munch, 0.98 - 0.03 * munch, 1.02);
      head.rotation.z = Math.sin(mt * 5.5) * 0.05;
      if (kind === 'dog' && r.jaw) r.jaw.rotation.y = Math.sin(mt * 10) * 0.06;
      eyeY = 0.14; // eyes happily shut
      wiggleNose(0.25, 30);
      wagTail(kind === 'dog' ? 14 : 8, kind === 'dog' ? 0.5 : 0.3);
      break;
    }
    case 'yum': {
      eyeY = 0.12;
      head.rotation.x = -0.15;
      head.rotation.z = Math.sin(mt * 2.5) * 0.15;
      open = 0.3 + 0.2 * Math.sin(mt * 8);
      // Gulp! A little squeeze travels down first.
      const gulp = Math.exp(-((mt - 0.12) ** 2) / 0.004);
      body.scale.set(1 + 0.03 * Math.sin(mt * 3) + 0.05 * gulp, 1 + 0.04 * Math.sin(mt * 3) - 0.06 * gulp, 1);
      r.ears.forEach((e) => (e.rotation.x -= 0.1));
      wagTail(10, 0.5);
      break;
    }
    case 'happy': {
      const hop = 0.5 + 0.5 * Math.sin(mt * 3);
      body.scale.set(1 + (1 - hop) * 0.06, 1 - (1 - hop) * 0.06, 1 + (1 - hop) * 0.06);
      head.rotation.x = -0.2;
      head.rotation.z = Math.sin(mt * 6) * 0.12;
      eyeY = 0.15;
      open = 0.6;
      r.wings.forEach((w, i) => (w.rotation.z = -side(i) * Math.abs(Math.sin(mt * 20)) * 0.9));
      r.ears.forEach((e, i) => (e.rotation.x = Math.sin(mt * 12 + i) * 0.25));
      r.legs.forEach((l, i) => (l.rotation.x = (1 - hop) * 0.3 * (i % 2 ? 1 : -1)));
      wagTail(14, 0.6);
      break;
    }
    case 'refuse': {
      // A polite "no, thank you": lean back, turn away, shake the head.
      const env = clamp(mt / 0.25, 0, 1);
      body.rotation.x = -0.12 * env;
      body.position.z = -0.06 * env;
      head.rotation.y = 0.55 * env + Math.sin(mt * 14) * 0.25 * Math.max(0, 1 - mt / 1);
      head.rotation.x = -0.2 * env;
      r.ears.forEach((e, i) => {
        e.rotation.x -= 0.45 * env;
        if (kind === 'dog') e.rotation.z += side(i) * 0.2 * env;
      });
      r.wings.forEach((w, i) => (w.rotation.z = -side(i) * 0.5 * env));
      eyeY = Math.min(eyeY, 0.55);
      open = 0;
      break;
    }
    case 'confused': {
      const shake = mt < 1.4 ? Math.sin(mt * 12) * 0.35 * (1 - mt / 1.4) : 0;
      head.rotation.y = shake;
      head.rotation.z = Math.sin(mt * 1.8) * 0.28;
      body.rotation.x = -0.06;
      body.position.z = -0.03;
      r.ears.forEach((e, i) => (e.rotation.x = -0.15 + i * 0.3));
      r.wings.forEach((w, i) => (w.rotation.z = -side(i) * 0.35));
      break;
    }
    case 'tickle': {
      // Giggles when tapped.
      const k = clamp(1 - mt / 1.2, 0, 1);
      body.rotation.z = Math.sin(mt * 22) * 0.12 * k;
      eyeY = 0.12;
      open = 0.5 + 0.3 * Math.sin(mt * 22);
      r.ears.forEach((e, i) => (e.rotation.x = Math.sin(mt * 18 + i) * 0.4 * k));
      r.wings.forEach((w, i) => (w.rotation.z = -side(i) * Math.abs(Math.sin(mt * 24)) * 0.9 * k));
      wagTail(18, 0.6);
      break;
    }
    case 'sit': {
      // Riding on a child's palm: settled, content, slow tail, little happy squints.
      body.scale.set(1 - breathe * 0.5, 1 + breathe, 1 - breathe * 0.5);
      body.position.y = -0.015;
      r.legs.forEach((l, i) => (l.rotation.x = i > 1 ? 0.25 : -0.12));
      head.rotation.x = -0.12 + Math.sin(t * 1.3) * 0.04;
      head.rotation.z = Math.sin(t * 0.7) * 0.1;
      r.ears.forEach((e, i) => (e.rotation.x += 0.12 + Math.sin(t * 3 + i) * 0.05));
      r.wings.forEach((w, i) => (w.rotation.z = -side(i) * (0.15 + Math.max(0, Math.sin(t * 1.5)) * Math.abs(Math.sin(t * 20)) * 0.4)));
      wagTail(kind === 'dog' ? 9 : 2, kind === 'dog' ? 0.5 : 0.3);
      if (Math.sin(t * 0.9) > 0.75) eyeY = Math.min(eyeY, 0.2);
      if (kind === 'rabbit') wiggleNose(0.15, 20);
      if (kind === 'cat') open = 0.04;
      break;
    }
    case 'sleep': {
      // Curled up for a nap: eyes shut, head tucked, slow deep breaths.
      const k = clamp(mt / 0.6, 0, 1);
      const slow = Math.sin(t * 1.4);
      body.scale.set(1 + slow * 0.02, 1 + slow * 0.035 - 0.04 * k, 1 + slow * 0.02);
      body.position.y = -0.03 * k;
      head.rotation.x = 0.38 * k;
      head.rotation.z = 0.22 * k;
      head.rotation.y = -0.25 * k;
      r.legs.forEach((l, i) => (l.rotation.x = (i > 1 ? 0.35 : -0.25) * k));
      r.ears.forEach((e) => (e.rotation.x -= 0.35 * k));
      r.wings.forEach((w, i) => (w.rotation.z = -side(i) * 0.05));
      if (r.tail) r.tail.rotation.z = 0.5 * k;
      eyeY = Math.min(eyeY, 1 - 0.95 * k);
      open = kind === 'dog' ? 0.12 : 0;
      break;
    }
    case 'greet': {
      // Waves back: one front paw (or wing) up and waving, head tilted, mouth open.
      const env = Math.sin(Math.PI * clamp(mt / 1.6, 0, 1));
      const wv = Math.sin(mt * 11);
      if (kind === 'chick') r.wings[1].rotation.z = -(0.9 + wv * 0.5) * env;
      else if (r.legs[1]) {
        r.legs[1].rotation.x = -1.25 * env;
        r.legs[1].rotation.z = wv * 0.35 * env;
      }
      body.rotation.z = -0.06 * env;
      head.rotation.z = 0.2 * env;
      head.rotation.x = -0.15 * env;
      open = Math.max(open, 0.55 * env);
      r.ears.forEach((e, i) => (e.rotation.x += Math.sin(mt * 10 + i) * 0.2 * env));
      wagTail(16, 0.6);
      eyeSize = 1 + 0.1 * env;
      break;
    }
    case 'spin': {
      // A happy twirl in place.
      const k = clamp(mt / 1.1, 0, 1);
      body.rotation.y = (k * k * (3 - 2 * k)) * Math.PI * 2;
      const env = Math.sin(Math.PI * k);
      r.legs.forEach((l, i) => (l.rotation.x = Math.sin(mt * 16 + i * 1.6) * 0.4 * env));
      r.wings.forEach((w, i) => (w.rotation.z = -side(i) * Math.abs(Math.sin(mt * 22)) * env));
      r.ears.forEach((e) => (e.rotation.x -= 0.3 * env));
      eyeY = Math.min(eyeY, 1 - 0.85 * env);
      open = 0.5 + 0.2 * env;
      wagTail(18, 0.7);
      break;
    }
    case 'beg': {
      // Sits up on the back legs with front paws together ("pretty please").
      const env = clamp(mt / 0.35, 0, 1) * clamp((2.2 - mt) / 0.35, 0, 1);
      body.rotation.x = (kind === 'chick' ? -0.15 : -0.42) * env;
      body.position.y = 0.02 * env;
      if (kind !== 'chick') r.legs.forEach((l, i) => {
        if (i > 1) l.rotation.x = 0.42 * env;
        else l.rotation.x = (-0.7 + Math.sin(mt * 8) * 0.15) * env;
      });
      r.wings.forEach((w, i) => (w.rotation.z = -side(i) * (0.5 + Math.abs(Math.sin(mt * 12)) * 0.5) * env));
      head.rotation.x = 0.3 * env;
      head.rotation.z = Math.sin(mt * 3) * 0.15 * env;
      eyeSize = 1 + 0.15 * env;
      open = Math.max(open, 0.3 * env);
      wagTail(14, 0.5);
      break;
    }
  }

  if (mood !== 'idle') a.fidget = null;

  // ---- look at a target (e.g. the food being dragged) ----
  let tYaw = 0, tPitch = 0;
  if (a.look && LOOKING_MOODS.includes(mood)) {
    const hp = head.position;
    const dx = a.look.x - hp.x, dy = a.look.y - hp.y, dz = a.look.z - hp.z;
    tYaw = clamp(Math.atan2(dx, dz), -0.9, 0.9);
    tPitch = clamp(-Math.atan2(dy, Math.hypot(dx, dz)), -0.4, 0.7);
  }
  a.lookYaw = damp(a.lookYaw, tYaw, 8, dt);
  a.lookPitch = damp(a.lookPitch, tPitch, 8, dt);
  if (LOOKING_MOODS.includes(mood)) {
    head.rotation.y = head.rotation.y * (a.fidget ? 1 : 0.3) + a.lookYaw;
    head.rotation.x += a.lookPitch;
  }

  // ---- face ----
  r.eyes.forEach((e) => {
    e.scale.set(eyeSize, eyeY * eyeSize, eyeSize);
    e.rotation.y = a.lookYaw * 0.4;
  });
  if (r.mouth) r.mouth.scale.y = 0.25 + clamp(open, 0, 1) * 0.9;
  if (r.jaw) r.jaw.rotation.x = clamp(open, 0, 1) * (kind === 'chick' ? 0.55 : 0.4);
}
