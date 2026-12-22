import * as THREE from 'three';
import { sparkleTexture, sprite } from './sprites';
import { geo, toon } from './toon';

/**
 * Tiny particle effects in stage units: food crumbs (one InstancedMesh = 1 draw call)
 * and sparkle sprites. Fixed-size pools, so nothing is allocated while playing.
 */
export function createEffects() {
  const group = new THREE.Group();
  const N = 14;
  const crumbs = new THREE.InstancedMesh(geo.box(), toon('#FFFFFF'), N);
  crumbs.frustumCulled = false;
  crumbs.visible = false; // nothing is drawn between effects
  const pool = Array.from({ length: N }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, size: 0, spin: 0 }));
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const white = new THREE.Color('#FFFFFF');
  for (let i = 0; i < N; i++) {
    crumbs.setMatrixAt(i, hidden);
    crumbs.setColorAt(i, white);
  }
  group.add(crumbs);
  let next = 0;

  const sparks = Array.from({ length: 5 }, () => {
    const s = sprite(sparkleTexture(), 0.12);
    s.visible = false;
    group.add(s);
    return { s, v: new THREE.Vector3(), life: 0 };
  });

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), col = new THREE.Color();
  let anyAlive = false;

  return {
    group,
    /** Burst of little food bits flying out of a bite. */
    crumbs(at: THREE.Vector3, color: string, count = 8, power = 1) {
      for (let i = 0; i < count; i++) {
        const idx = next;
        next = (next + 1) % N;
        const c = pool[idx];
        c.p.copy(at);
        c.v.set((Math.random() - 0.5) * 0.9 * power, (0.5 + Math.random() * 0.7) * power, (Math.random() - 0.5) * 0.9 * power + 0.15 * power);
        c.life = 0.7 + Math.random() * 0.4;
        c.size = 0.018 + Math.random() * 0.02;
        c.spin = Math.random() * 6;
        crumbs.setColorAt(idx, col.set(color).offsetHSL(0, 0, (Math.random() - 0.5) * 0.15));
      }
      if (crumbs.instanceColor) crumbs.instanceColor.needsUpdate = true;
      crumbs.visible = anyAlive = true;
    },
    /** Sparkles popping out around a point (happy moments). */
    sparkle(at: THREE.Vector3) {
      sparks.forEach((sp, i) => {
        const a = (i / sparks.length) * Math.PI * 2;
        sp.s.position.copy(at);
        sp.v.set(Math.cos(a) * 0.7, 0.4 + Math.random() * 0.5, Math.sin(a) * 0.7);
        sp.life = 0.9 + Math.random() * 0.3;
        sp.s.visible = true;
      });
      anyAlive = true;
    },
    update(dt: number) {
      if (!anyAlive) return;
      anyAlive = false;
      for (let i = 0; i < N; i++) {
        const c = pool[i];
        if (c.life <= 0) continue;
        c.life -= dt;
        if (c.life <= 0) {
          crumbs.setMatrixAt(i, hidden);
          continue;
        }
        anyAlive = true;
        c.v.y -= 2.6 * dt;
        c.p.addScaledVector(c.v, dt);
        if (c.p.y < 0.01) {
          c.p.y = 0.01;
          c.v.set(c.v.x * 0.4, -c.v.y * 0.25, c.v.z * 0.4);
        }
        c.spin += dt * 8;
        const s = c.size * Math.min(1, c.life / 0.3);
        m.compose(c.p, q.setFromEuler(e.set(c.spin, c.spin * 0.7, 0)), sc.set(s, s, s));
        crumbs.setMatrixAt(i, m);
      }
      crumbs.visible = anyAlive;
      crumbs.instanceMatrix.needsUpdate = true;
      for (const sp of sparks) {
        if (sp.life <= 0) continue;
        sp.life -= dt;
        sp.s.visible = sp.life > 0;
        if (!sp.s.visible) continue;
        anyAlive = true;
        sp.s.position.addScaledVector(sp.v, dt);
        sp.v.multiplyScalar(0.95);
        (sp.s.material as THREE.SpriteMaterial).opacity = Math.min(1, sp.life * 1.5);
        sp.s.scale.setScalar(0.12 * (0.6 + Math.min(1, sp.life)));
      }
    },
    dispose() {
      crumbs.dispose();
      sparks.forEach((sp) => sp.s.material.dispose());
    },
  };
}
