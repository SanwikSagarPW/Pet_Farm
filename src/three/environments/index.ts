import * as THREE from 'three';
import { audio } from '../../audio/AudioEngine';
import { sparkleTexture, sprite } from '../sprites';
import { quality } from '../../quality';
import { geo, mergedMaterial, mergeStatic, mesh, skinParts, toon, toonParts, addSkinned } from '../toon';
import { reducedMotion } from '../../utils/reducedMotion';
import { backyard } from './backyard';
import { hitArea, rand, type Builder, type Environment } from './common';
import { farmyard } from './farmyard';
import { livingRoom } from './livingRoom';
import { meadow } from './meadow';

export type { Environment, Prop } from './common';

/** One themed world per pet. The key is the animal's `home` value in animals.json. */
const THEMES: Record<string, Builder> = { hutch: meadow, cathouse: livingRoom, kennel: backyard, coop: farmyard };

/**
 * Every world also hides a surprise: now and then a golden star floats up somewhere new.
 * Tapping it gives a little reward, which keeps the pet area from feeling the same every time.
 */
function addBonusStar(env: Environment, radius: number) {
  const star = new THREE.Group();
  const glow = sprite(sparkleTexture(), 0.26);
  star.add(glow, hitArea(0.2, 0));
  star.visible = false;
  env.group.add(star);

  let wait = rand(6, 10);
  let life = 0;
  const base = new THREE.Vector3();

  env.props.push({
    object: star,
    reaction: 'cheer',
    tap() {
      if (!star.visible) return null;
      star.visible = false;
      life = 0;
      wait = rand(10, 16);
      audio.play('star');
      return star.position.clone();
    },
  });

  const update = env.update;
  env.update = (dt) => {
    update(dt);
    if (star.visible) {
      life -= dt;
      star.position.set(base.x, base.y + Math.sin(performance.now() / 350) * 0.04, base.z);
      glow.scale.setScalar(0.24 + Math.sin(performance.now() / 180) * 0.03);
      if (life <= 0) {
        star.visible = false;
        wait = rand(6, 10);
      }
    } else if ((wait -= dt) <= 0) {
      const a = rand(0, Math.PI * 2);
      const r = rand(0.3, radius * 0.7);
      base.set(Math.cos(a) * r, rand(0.5, 0.9), Math.sin(a) * r - 0.1);
      star.visible = true;
      life = 7;
      audio.play('pop');
    }
  };
  return env;
}

const AMBIENCE: Record<string, { grass: string[] | null; critter: string }> = {
  hutch: { grass: ['#7DB86E', '#93C97F', '#6AA85E'], critter: '#F18C7B' },
  cathouse: { grass: null, critter: '#C7A6E8' },
  kennel: { grass: ['#6FB35F', '#86C46F', '#5EA052'], critter: '#8DC9E8' },
  coop: { grass: ['#9CC96A', '#B4D67A', '#86B85C'], critter: '#F5CB69' },
};

/** Grass tufts around the edge. They stand still, so they become part of the scenery mesh. */
function grassTufts(radius: number, colors: string[]) {
  const n = quality.tier === 'high' ? 40 : quality.tier === 'mid' ? 22 : 12;
  const inst = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 4, 1, true), toon('#FFFFFF'), n * 3);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rand(-0.06, 0.06), r = radius * rand(0.62, 0.93);
    const h = rand(0.05, 0.1), w = rand(0.018, 0.028), yaw = rand(0, Math.PI);
    for (let b = 0; b < 3; b++) {
      q.setFromEuler(e.set(0.05, yaw + b * 2.1, (b - 1) * 0.35));
      inst.setMatrixAt(i * 3 + b, m.compose(new THREE.Vector3(Math.cos(a) * r + (b - 1) * 0.012, h * 0.5, Math.sin(a) * r), q, new THREE.Vector3(w, h * (b === 1 ? 1.25 : 1), w)));
      inst.setColorAt(i * 3 + b, new THREE.Color(colors[(i + b) % colors.length]));
    }
  }
  return inst;
}

/** Taps test one invisible box around a prop instead of every triangle in it. */
function addHitBox(prop: THREE.Object3D) {
  prop.updateMatrixWorld(true);
  const toProp = prop.matrixWorld.clone().invert(), box = new THREE.Box3(), part = new THREE.Box3();
  for (const p of toonParts(prop)) {
    p.geometry.computeBoundingBox();
    box.union(part.copy(p.geometry.boundingBox!).applyMatrix4(p.matrixWorld).applyMatrix4(toProp));
  }
  if (box.isEmpty()) return;
  const hit = mesh(geo.box(), '#FFFFFF');
  box.getCenter(hit.position);
  box.getSize(hit.scale);
  hit.visible = false;
  prop.add(hit);
}

/**
 * The whole world in two draw calls: everything that never moves becomes one mesh, and
 * everything that does (props, butterfly) becomes one skinned mesh that the GPU puts in place.
 */
function flatten(env: Environment, butterfly: THREE.Object3D) {
  const moving = new Set<THREE.Object3D>([butterfly, ...env.props.map((pr) => pr.object)]);
  const scenery = new THREE.Group();
  for (const c of [...env.group.children]) if (!moving.has(c) && !((c as THREE.Mesh).material as THREE.Material | undefined)?.transparent) scenery.add(c);
  env.props.forEach((pr) => addHitBox(pr.object));
  const bones: THREE.Object3D[] = [];
  const geometry = skinParts(env.group, [...moving].flatMap((o) => toonParts(o)), bones);
  env.group.add(mergeStatic(scenery, { onGround: true }));
  env.group.updateMatrixWorld(true);
  addSkinned(env.group, geometry, mergedMaterial('skinned'), new THREE.Skeleton(bones as THREE.Bone[]));
}

/**
 * The world's friendly butterfly. It wanders about, lands on a pointing finger, and dances
 * when the child claps (which also makes every prop join in).
 */
function addButterfly(env: Environment, radius: number, color: string) {
  const bug = new THREE.Group();
  const wings = [-1, 1].map((side) => {
    const w = new THREE.Group();
    w.add(mesh(geo.sphere(6), color, [side * 0.03, 0, 0.008], [0.032, 0.004, 0.026]), mesh(geo.sphere(6), color, [side * 0.022, 0, -0.022], [0.022, 0.004, 0.018]));
    bug.add(w);
    return w;
  });
  bug.add(mesh(geo.sphere(6), '#4A3A36', [0, 0, 0], [0.008, 0.008, 0.03]));
  bug.scale.setScalar(1.4);
  env.group.add(bug);

  let t = rand(0, 10);
  let pointing = false;
  let landed = 0;
  let party = 0;
  const target = new THREE.Vector3(), pointAt = new THREE.Vector3(), step = new THREE.Vector3();
  bug.position.set(radius * 0.5, 0.5, 0);

  const ownProps = env.props.slice();
  const update = env.update;
  env.update = (dt) => {
    update(dt);
    t += reducedMotion() ? dt * 0.3 : dt; // slower flight and wingbeat for motion-sensitive players
    if (party > 0) {
      party -= dt;
      target.set(Math.cos(t * 3) * 0.45, 0.85 + Math.sin(t * 6) * 0.08, Math.sin(t * 3) * 0.45 - 0.1);
    } else if (pointing) target.copy(pointAt).setY(pointAt.y + 0.02);
    else target.set(Math.cos(t * 0.35) * radius * 0.6, 0.45 + Math.sin(t * 0.9) * 0.15, Math.sin(t * 0.5) * radius * 0.5 - radius * 0.1);
    step.subVectors(target, bug.position).multiplyScalar(1 - Math.exp(-dt * (pointing ? 3.5 : 1.6)));
    bug.position.add(step);
    if (step.lengthSq() > 1e-8) bug.rotation.y = THREE.MathUtils.lerp(bug.rotation.y, Math.atan2(step.x, step.z), 0.15);
    // "Lands" on the finger: wings fold slowly once it arrives.
    landed = pointing && bug.position.distanceTo(target) < 0.04 ? Math.min(1, landed + dt * 2) : Math.max(0, landed - dt * 4);
    const flap = landed > 0.5 ? 0.9 + Math.sin(t * 3) * 0.3 : Math.sin(t * 38) * 0.9;
    wings[0].rotation.z = flap;
    wings[1].rotation.z = -flap;
  };
  env.react = {
    celebrate() {
      party = 2.5;
      ownProps.forEach((pr, i) => setTimeout(() => pr.tap(), i * 140));
    },
    point(at) {
      pointing = !!at;
      if (at) pointAt.copy(at);
    },
  };
  return bug;
}

export function buildEnvironment(home: string | undefined, radius: number, accent: string): Environment {
  const env = (THEMES[home ?? ''] ?? meadow)({ radius, accent });
  const { grass, critter } = AMBIENCE[home ?? ''] ?? AMBIENCE.hutch;
  if (grass) env.group.add(grassTufts(radius, grass));
  flatten(env, addButterfly(env, radius, critter));
  return addBonusStar(env, radius);
}
