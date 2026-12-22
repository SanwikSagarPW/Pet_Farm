import * as THREE from 'three';
import { audio } from '../../audio/AudioEngine';
import { sparkleTexture, sprite } from '../sprites';
import { quality } from '../../quality';
import { geo, mesh, toon } from '../toon';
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

const AMBIENCE: Record<string, { grass: string[] | null; drift: string[]; driftKind: 'petal' | 'leaf' | 'dust' | 'feather'; critter: string }> = {
  hutch: { grass: ['#7DB86E', '#93C97F', '#6AA85E'], drift: ['#F9C7D3', '#FFFFFF', '#F5CB69'], driftKind: 'petal', critter: '#F18C7B' },
  cathouse: { grass: null, drift: ['#FFF6D8', '#FFFFFF'], driftKind: 'dust', critter: '#C7A6E8' },
  kennel: { grass: ['#6FB35F', '#86C46F', '#5EA052'], drift: ['#F5B04A', '#E57F48', '#F5CB69'], driftKind: 'leaf', critter: '#8DC9E8' },
  coop: { grass: ['#9CC96A', '#B4D67A', '#86B85C'], drift: ['#FFFFFF', '#FFF4D6'], driftKind: 'feather', critter: '#F5CB69' },
};

/**
 * A living layer shared by every world: swaying grass, things drifting on the breeze and a
 * friendly butterfly. It also listens to the child's hands: a wave blows a gust of wind, a
 * clap makes every prop join in, and the butterfly comes to land on a pointing finger.
 */
function addAmbience(env: Environment, radius: number, home: string) {
  const cfg = AMBIENCE[home] ?? AMBIENCE.hutch;
  const tmpM = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let wind = 0;
  let even = false;
  let owed = 0;
  let t = rand(0, 10);

  // --- Grass tufts around the edge (one draw call), bending with the wind ---
  let grassUpdate = (_: number) => {};
  if (cfg.grass) {
    const N = quality.tier === 'high' ? 46 : quality.tier === 'mid' ? 26 : 16;
    const tufts = Array.from({ length: N }, (_, i) => {
      const a = (i / N) * Math.PI * 2 + rand(-0.06, 0.06);
      const r = radius * rand(0.62, 0.93);
      return { x: Math.cos(a) * r, z: Math.sin(a) * r, h: rand(0.05, 0.1), w: rand(0.018, 0.028), yaw: rand(0, Math.PI), ph: rand(0, 6) };
    });
    const inst = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 4, 1, true), toon('#FFFFFF'), N * 3);
    inst.raycast = () => undefined;
    for (let i = 0; i < N * 3; i++) inst.setColorAt(i, new THREE.Color(cfg.grass[i % cfg.grass.length]));
    env.group.add(inst);
    grassUpdate = () => {
      tufts.forEach((g, i) => {
        for (let b = 0; b < 3; b++) {
          const lean = (b - 1) * 0.35;
          const sway = Math.sin(t * 2.2 + g.ph + b) * (0.08 + wind * 0.45);
          e.set(sway, g.yaw + b * 2.1, lean + sway * 0.6);
          q.setFromEuler(e);
          p.set(g.x + (b - 1) * 0.012, g.h * 0.5, g.z);
          s.set(g.w, g.h * (b === 1 ? 1.25 : 1), g.w);
          inst.setMatrixAt(i * 3 + b, tmpM.compose(p, q, s));
        }
      });
      inst.instanceMatrix.needsUpdate = true;
    };
  }

  // --- Drifting petals / leaves / feathers / dust motes ---
  const D = quality.tier === 'high' ? 14 : 8;
  const drift = new THREE.InstancedMesh(geo.sphere(6), toon('#FFFFFF', cfg.driftKind === 'dust' ? { opacity: 0.7 } : undefined), D);
  drift.raycast = () => undefined;
  const motes = Array.from({ length: D }, () => ({ x: rand(-radius, radius) * 0.8, y: rand(0.05, 1.1), z: rand(-radius, radius) * 0.8, ph: rand(0, 6), spin: rand(1, 3) }));
  for (let i = 0; i < D; i++) drift.setColorAt(i, new THREE.Color(cfg.drift[i % cfg.drift.length]));
  env.group.add(drift);
  const fall = cfg.driftKind === 'dust' ? 0.02 : cfg.driftKind === 'feather' ? 0.06 : 0.1;
  const driftUpdate = (dt: number) => {
    motes.forEach((m, i) => {
      m.y -= dt * fall * (1 + wind);
      m.x += dt * (Math.sin(t * 0.7 + m.ph) * 0.06 + wind * 0.5);
      m.z += dt * Math.cos(t * 0.5 + m.ph) * 0.04;
      if (m.y < 0.01 || Math.hypot(m.x, m.z) > radius * 1.05) {
        m.y = rand(0.7, 1.2);
        m.x = rand(-radius, radius) * 0.6;
        m.z = rand(-radius, radius) * 0.6;
      }
      e.set(Math.sin(t * m.spin + m.ph) * 1.2, t * m.spin * 0.5, Math.cos(t * m.spin + m.ph) * 0.8);
      q.setFromEuler(e);
      p.set(m.x, m.y, m.z);
      if (cfg.driftKind === 'dust') s.setScalar(0.008 + 0.004 * Math.sin(t * 3 + m.ph));
      else if (cfg.driftKind === 'leaf') s.set(0.03, 0.005, 0.02);
      else if (cfg.driftKind === 'feather') s.set(0.012, 0.004, 0.035);
      else s.set(0.022, 0.004, 0.018);
      drift.setMatrixAt(i, tmpM.compose(p, q, s));
    });
    drift.instanceMatrix.needsUpdate = true;
  };

  // --- Friendly butterfly that wanders, and flies to a pointing finger ---
  const bug = new THREE.Group();
  const wings = [-1, 1].map((side) => {
    const w = new THREE.Group();
    w.add(mesh(geo.sphere(8), cfg.critter, [side * 0.03, 0, 0.008], [0.032, 0.004, 0.026]), mesh(geo.sphere(8), cfg.critter, [side * 0.022, 0, -0.022], [0.022, 0.004, 0.018]));
    bug.add(w);
    return w;
  });
  bug.add(mesh(geo.sphere(8), '#4A3A36', [0, 0, 0], [0.008, 0.008, 0.03]));
  bug.scale.setScalar(1.4);
  bug.traverse((o) => (o.raycast = () => undefined));
  env.group.add(bug);
  const target = new THREE.Vector3();
  const before = new THREE.Vector3();
  const wander = new THREE.Vector3(radius * 0.5, 0.5, 0);
  let pointAt: THREE.Vector3 | null = null;
  let landed = 0;
  let party = 0;
  const bugUpdate = (dt: number) => {
    if (party > 0) {
      party -= dt;
      target.set(Math.cos(t * 3) * 0.45, 0.85 + Math.sin(t * 6) * 0.08, Math.sin(t * 3) * 0.45 - 0.1);
    } else if (pointAt) target.copy(pointAt).add(p.set(0, 0.02, 0));
    else {
      wander.set(Math.cos(t * 0.35) * radius * 0.6, 0.45 + Math.sin(t * 0.9) * 0.15, Math.sin(t * 0.5) * radius * 0.5 - radius * 0.1);
      target.copy(wander);
    }
    before.copy(bug.position);
    bug.position.lerp(target, 1 - Math.exp(-dt * (pointAt ? 3.5 : 1.6)));
    const dist = bug.position.distanceTo(target);
    // "Lands" on the finger: wings fold slowly once it arrives.
    landed = pointAt && dist < 0.04 ? Math.min(1, landed + dt * 2) : Math.max(0, landed - dt * 4);
    const vel = before.subVectors(bug.position, before);
    if (vel.lengthSq() > 1e-8) bug.rotation.y = THREE.MathUtils.lerp(bug.rotation.y, Math.atan2(vel.x, vel.z), 0.15);
    bug.position.y += Math.sin(t * 7) * 0.006 * (1 - landed);
    const flap = landed > 0.5 ? 0.9 + Math.sin(t * 3) * 0.3 : Math.sin(t * (38 + wind * 20)) * 0.9;
    wings[0].rotation.z = flap;
    wings[1].rotation.z = -flap;
  };
  bug.position.copy(wander);

  const ownProps = env.props.slice();
  const update = env.update;
  env.update = (dt) => {
    update(dt);
    t += dt;
    wind = Math.max(0, wind - dt * 0.6);
    // Grass and drifting bits move slowly: each is refreshed every other frame, in turn.
    owed += dt;
    if ((even = !even)) grassUpdate(dt);
    else {
      driftUpdate(owed);
      owed = 0;
    }
    bugUpdate(dt);
  };
  env.react = {
    gust(strength = 1) {
      wind = Math.min(1.5, wind + strength);
      audio.play('whoosh');
    },
    celebrate() {
      party = 2.5;
      ownProps.forEach((pr, i) => setTimeout(() => pr.tap(), i * 140));
    },
    point(pt) {
      pointAt = pt ? (pointAt ?? new THREE.Vector3()).copy(pt) : null;
    },
  };
  return env;
}

export function buildEnvironment(home: string | undefined, radius: number, accent: string): Environment {
  return addBonusStar(addAmbience((THEMES[home ?? ''] ?? meadow)({ radius, accent }), radius, home ?? 'hutch'), radius);
}
