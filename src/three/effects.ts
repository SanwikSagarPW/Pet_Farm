import * as THREE from 'three';
import { crumbCloud, starBurst } from './particles';

/**
 * Food crumbs and sparkles, in stage units. Fixed-size pools: a burst writes its starting numbers
 * once and the GPU does the flying (see particles.ts).
 */
export function createEffects() {
  const group = new THREE.Group();
  const N = 32;
  const crumbs = crumbCloud(N);
  const stars = starBurst(5);
  stars.uniforms.uSize.value = 0.12;
  group.add(crumbs.mesh, stars.mesh);
  const { start, speed, shape } = crumbs.own!;
  const clock = crumbs.uniforms.uTime, starClock = stars.uniforms.uTime;
  crumbs.mesh.visible = false; // nothing is drawn between effects
  let next = 0, crumbsEnd = 0, starsEnd = 0;
  const col = new THREE.Color();

  return {
    group,
    /** Burst of little food bits flying out of a bite. */
    crumbs(at: THREE.Vector3, colors: string | string[], count = 8, power = 1) {
      const mix = typeof colors === 'string' ? [colors] : colors;
      for (let i = 0; i < count; i++) {
        const idx = next;
        next = (next + 1) % N;
        const life = 0.9 + Math.random() * 0.7;
        start.setXYZW(idx, at.x, at.y, at.z, clock.value);
        speed.setXYZW(idx, (Math.random() - 0.5) * 0.9 * power, (0.5 + Math.random() * 0.7) * power, (Math.random() - 0.5) * 0.9 * power + 0.15 * power, life);
        shape.setXY(idx, 0.014 + Math.random() ** 2 * 0.032, Math.random() * 6);
        col.set(mix[i % mix.length]).offsetHSL(0, 0, (Math.random() - 0.5) * 0.15);
        crumbs.colors.setXYZ(idx, col.r, col.g, col.b);
        crumbsEnd = Math.max(crumbsEnd, clock.value + life);
      }
      start.needsUpdate = speed.needsUpdate = shape.needsUpdate = crumbs.colors.needsUpdate = true;
      crumbs.mesh.visible = true;
    },
    /** Sparkles popping out around a point (happy moments). */
    sparkle(at: THREE.Vector3) {
      const n = stars.speed.count;
      starsEnd = 0;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, life = 0.9 + Math.random() * 0.3;
        stars.speed.setXYZW(i, Math.cos(a) * 0.7, 0.4 + Math.random() * 0.5, Math.sin(a) * 0.7, life);
        starsEnd = Math.max(starsEnd, life);
      }
      stars.speed.needsUpdate = true;
      stars.uniforms.uFrom.value.copy(at);
      starClock.value = 0;
      stars.mesh.visible = true;
    },
    update(dt: number) {
      if (crumbs.mesh.visible && (clock.value += dt) >= crumbsEnd) {
        crumbs.mesh.visible = false;
        // Start again from zero, so the time never gets too big for the GPU to count finely.
        clock.value = crumbsEnd = 0;
        for (let i = 0; i < N; i++) speed.setW(i, 0);
      }
      if (stars.mesh.visible && (starClock.value += dt) >= starsEnd) stars.mesh.visible = false;
    },
    dispose() {
      for (const { mesh } of [crumbs, stars]) {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    },
  };
}
