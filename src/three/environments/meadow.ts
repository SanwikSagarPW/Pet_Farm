import * as THREE from 'three';
import { audio } from '../../audio/AudioEngine';
import { makeBowl } from '../sprites';
import { geo, mesh } from '../toon';
import { fence, flyer, ground, hitArea, house, oneShot, scatter, type Builder, type Prop } from './common';

/** Coco's sunny meadow: carrot patch, a log tunnel, wild flowers and butterflies. */
export const meadow: Builder = ({ radius, accent }) => {
  const group = new THREE.Group();
  const props: Prop[] = [];
  const updates: Array<(dt: number) => void> = [];

  group.add(...ground(radius, '#A8D98F', '#7DB86E'));
  group.add(mesh(geo.cylinder(1, 32), '#E8CFA6', [0.12, -0.028, 0.35], [0.4, 0.06, 0.7], [0, -0.35, 0]));
  group.add(fence(radius * 0.96, Math.PI * 1.08, Math.PI * 1.92, 9));

  const hutch = house({ wall: '#E9C79B', roof: '#F18C7B', trim: '#FFF5E6', size: 0.55, style: 'hutch' });
  hutch.position.set(-radius * 0.6, 0, -radius * 0.42);
  hutch.rotation.y = 0.55;
  group.add(hutch);

  const water = makeBowl(0.13, accent);
  water.position.set(-radius * 0.58, 0, radius * 0.38);
  group.add(water);

  // Carrot patch: tap and the carrots pop up out of the soil.
  const patch = new THREE.Group();
  patch.position.set(radius * 0.58, 0, -radius * 0.42);
  const carrots: THREE.Object3D[] = [];
  patch.add(mesh(geo.cylinder(1, 24), '#8A5E3C', [0, 0.02, 0], [0.26, 0.04, 0.2]));
  [-0.1, 0, 0.1].forEach((x, i) => {
    const c = new THREE.Group();
    c.add(mesh(geo.cone(12), '#F59E42', [0, 0.04, 0], [0.035, 0.1, 0.035], [Math.PI, 0, 0]), mesh(geo.sphere(8), '#6DB55E', [-0.02, 0.1, 0], [0.025, 0.05, 0.02]), mesh(geo.sphere(8), '#6DB55E', [0.02, 0.1, 0], [0.025, 0.05, 0.02]));
    c.position.set(x, 0, i === 1 ? -0.03 : 0.02);
    patch.add(c);
    carrots.push(c);
  });
  patch.add(hitArea(0.22));
  const pop = oneShot(0.9);
  updates.push((dt) => {
    const k = pop.step(dt);
    carrots.forEach((c, i) => (c.position.y = k === null ? 0 : Math.max(0, Math.sin(Math.min(1, Math.max(0, k * 1.4 - i * 0.12)) * Math.PI)) * 0.1));
  });
  props.push({
    object: patch,
    reaction: 'cheer',
    tap() {
      pop.start();
      audio.play('pop');
      return patch.position.clone().setY(0.2);
    },
  });
  group.add(patch);

  // Log tunnel: wobbles when tapped.
  const tunnel = new THREE.Group();
  tunnel.position.set(radius * 0.18, 0, -radius * 0.72);
  tunnel.add(mesh(geo.cylinder(1, 24), '#B98058', [0, 0.1, 0], [0.12, 0.34, 0.12], [0, 0, Math.PI / 2]), mesh(geo.circle(), '#3B2A22', [0.171, 0.1, 0], 0.09, [0, Math.PI / 2, 0]), hitArea(0.2, 0.1));
  const wobble = oneShot(0.7);
  updates.push((dt) => {
    const k = wobble.step(dt);
    tunnel.rotation.y = k === null ? 0 : Math.sin(k * Math.PI * 6) * 0.15 * (1 - k);
  });
  props.push({
    object: tunnel,
    reaction: 'look',
    tap() {
      wobble.start();
      audio.play('drop');
      return tunnel.position.clone().setY(0.25);
    },
  });
  group.add(tunnel);

  // Mushrooms and flowers (flowers sway, and tapping them makes a butterfly burst).
  const caps = ['#F18C7B', '#FFFFFF'];
  [[-radius * 0.15, -radius * 0.78], [-radius * 0.28, -radius * 0.7]].forEach(([x, z], i) => {
    group.add(mesh(geo.cylinder(1, 12), '#FFF1DC', [x, 0.04, z], [0.022, 0.08, 0.022]), mesh(geo.sphere(10), caps[i], [x, 0.09, z], [0.055, 0.035, 0.055]));
  });
  const flowers = scatter(22, ['#F18C7B', '#F5CB69', '#FFFFFF', '#C7A6E8'], (i) => {
    const a = Math.PI * 0.04 + (i / 21) * Math.PI * 0.92;
    const r = radius * (0.84 + (i % 3) * 0.04);
    return { p: new THREE.Vector3(Math.cos(a) * r, 0.035, Math.sin(a) * r), s: new THREE.Vector3(0.045, 0.035, 0.045) };
  });
  group.add(flowers);

  const bf = [flyer('#F18C7B', radius * 0.7, 0.45, 1.1), flyer('#8DC9E8', radius * 0.5, 0.6, 0.8, 2), flyer('#F5CB69', radius * 0.8, 0.35, 1.4, 4)];
  bf.forEach((f) => group.add(f.object));
  updates.push((dt) => bf.forEach((f) => f.update(dt)));

  return { group, props, update: (dt) => updates.forEach((u) => u(dt)) };
};
