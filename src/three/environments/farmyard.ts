import * as THREE from 'three';
import { audio } from '../../audio/AudioEngine';
import { makeBowl } from '../sprites';
import { geo, mesh } from '../toon';
import { flyer, ground, hitArea, house, oneShot, scatter, type Builder, type Prop } from './common';

/** Chick's farmyard: a pond with ripples, a swaying scarecrow, hay bales and sunflowers. */
export const farmyard: Builder = ({ radius, accent }) => {
  const group = new THREE.Group();
  const props: Prop[] = [];
  const updates: Array<(dt: number) => void> = [];

  group.add(...ground(radius, '#EAD58E', '#C9A860'));
  group.add(mesh(geo.cylinder(1, 32), '#D9C07A', [0.12, -0.028, 0.35], [0.4, 0.06, 0.7], [0, -0.35, 0]));

  const coop = house({ wall: '#8DC9E8', roof: '#F5CB69', trim: '#FFFFFF', size: 0.5, style: 'coop' });
  coop.position.set(-radius * 0.6, 0, -radius * 0.42);
  coop.rotation.y = 0.55;
  group.add(coop);

  const water = makeBowl(0.13, accent);
  water.position.set(-radius * 0.58, 0, radius * 0.38);
  group.add(water);

  // Pond: tap to send ripples across the water.
  const pond = new THREE.Group();
  pond.position.set(radius * 0.5, 0, radius * 0.1);
  pond.add(mesh(geo.cylinder(1, 32), '#9ED0E8', [0, 0.01, 0], [0.24, 0.03, 0.18]), mesh(geo.cylinder(1, 32), '#BFE6F7', [0, 0.028, 0], [0.2, 0.01, 0.15]), hitArea(0.26, 0.05));
  const ripples = [0, 1].map(() => {
    const r = mesh(geo.torus(), '#FFFFFF', [0, 0.04, 0], [0.01, 0.01, 0.01], [Math.PI / 2, 0, 0]);
    r.visible = false;
    pond.add(r);
    return r;
  });
  const ripple = oneShot(1.2);
  updates.push((dt) => {
    const k = ripple.step(dt);
    ripples.forEach((r, i) => {
      const p = k === null ? 1 : Math.max(0, k - i * 0.25);
      r.visible = k !== null && p > 0 && p < 1;
      r.scale.set(0.04 + p * 0.16, 0.04 + p * 0.12, 0.012);
    });
  });
  props.push({ object: pond, reaction: 'look', tap: () => (ripple.start(), audio.play('pop'), pond.position.clone().setY(0.15)) });
  group.add(pond);

  // Scarecrow: sways its arms when tapped.
  const crow = new THREE.Group();
  crow.position.set(radius * 0.62, 0, -radius * 0.55);
  crow.add(mesh(geo.cylinder(1, 8), '#8B6A4C', [0, 0.3, 0], [0.018, 0.6, 0.018]), mesh(geo.sphere(12), '#F2D4A0', [0, 0.62, 0], 0.06), mesh(geo.cone(12), '#C9A27A', [0, 0.72, 0], [0.09, 0.07, 0.09]), hitArea(0.28, 0.35));
  const arms = mesh(geo.box(), '#E8584A', [0, 0.46, 0], [0.34, 0.04, 0.04]);
  crow.add(arms, mesh(geo.roundBox(), '#6B8FD6', [0, 0.38, 0], [0.12, 0.2, 0.07]));
  const sway = oneShot(1.2);
  updates.push((dt) => {
    const k = sway.step(dt);
    crow.rotation.z = k === null ? Math.sin(performance.now() / 1400) * 0.03 : Math.sin(k * Math.PI * 6) * 0.25 * (1 - k);
  });
  props.push({ object: crow, reaction: 'cheer', tap: () => (sway.start(), audio.play('giggle'), crow.position.clone().setY(0.7)) });
  group.add(crow);

  // Hay bales: bounce.
  const bales = new THREE.Group();
  bales.position.set(radius * 0.1, 0, -radius * 0.8);
  bales.add(mesh(geo.roundBox(), '#E8CC7E', [0, 0.07, 0], [0.3, 0.14, 0.2]), mesh(geo.roundBox(), '#E8CC7E', [0.08, 0.21, 0], [0.26, 0.14, 0.2]), mesh(geo.box(), '#B98058', [0, 0.07, 0.101], [0.3, 0.015, 0.002]), hitArea(0.26, 0.15));
  const hop = oneShot(0.5);
  updates.push((dt) => {
    const k = hop.step(dt);
    bales.position.y = k === null ? 0 : Math.sin(k * Math.PI) * 0.06;
  });
  props.push({ object: bales, reaction: 'look', tap: () => (hop.start(), audio.play('drop'), bales.position.clone().setY(0.35)) });
  group.add(bales);

  // Sunflowers along the back
  [-0.5, -0.25, 0.9].forEach((a, i) => {
    const x = Math.sin(a * 1.6) * radius * 0.85, z = -Math.cos(a * 1.6) * radius * 0.75 - 0.05 * i;
    group.add(mesh(geo.cylinder(1, 6), '#6DB55E', [x, 0.2, z], [0.012, 0.4, 0.012]), mesh(geo.cylinder(1, 14), '#F5CB69', [x, 0.42, z + 0.01], [0.07, 0.015, 0.07], [Math.PI / 2, 0, 0]), mesh(geo.cylinder(1, 10), '#6B4A2E', [x, 0.42, z + 0.025], [0.035, 0.012, 0.035], [Math.PI / 2, 0, 0]));
  });
  group.add(scatter(14, ['#F59E42', '#FFFFFF', '#F5CB69'], (i) => {
    const a = Math.PI * 0.06 + (i / 13) * Math.PI * 0.88;
    return { p: new THREE.Vector3(Math.cos(a) * radius * 0.88, 0.03, Math.sin(a) * radius * 0.88), s: new THREE.Vector3(0.035, 0.025, 0.035) };
  }));
  group.add(scatter(10, ['#E8CC7E'], (i) => ({ p: new THREE.Vector3(-0.5 + (i % 5) * 0.25, 0.012, 0.55 + Math.floor(i / 5) * 0.2), s: new THREE.Vector3(0.1, 0.01, 0.02) }), geo.box()));

  const bugs = [flyer('#F18C7B', radius * 0.6, 0.4, 1.2), flyer('#FFFFFF', radius * 0.7, 0.65, 0.7, 3)];
  bugs.forEach((b) => group.add(b.object));
  updates.push((dt) => bugs.forEach((b) => b.update(dt)));

  return { group, props, update: (dt) => updates.forEach((u) => u(dt)) };
};
