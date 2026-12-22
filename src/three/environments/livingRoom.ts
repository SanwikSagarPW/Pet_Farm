import * as THREE from 'three';
import { audio } from '../../audio/AudioEngine';
import { makeBowl } from '../sprites';
import { geo, mesh, toon } from '../toon';
import { flyer, ground, hitArea, house, oneShot, type Builder, type Prop } from './common';

/** Mimi's cosy living room: rug, bouncy yarn, a dangling fish toy, cushion and a sunny window patch. */
export const livingRoom: Builder = ({ radius, accent }) => {
  const group = new THREE.Group();
  const props: Prop[] = [];
  const updates: Array<(dt: number) => void> = [];

  group.add(...ground(radius, '#E3B98A', '#B98058'));
  // Floorboards and a round rug
  for (let i = -3; i <= 3; i++) group.add(mesh(geo.box(), '#D2A577', [i * radius * 0.28, 0.002, 0], [0.012, 0.004, radius * 1.96 * Math.sqrt(1 - (i * 0.28) ** 2)]));
  group.add(mesh(geo.cylinder(1, 40), '#F18C7B', [0.05, 0.004, 0.25], [radius * 0.62, 0.012, radius * 0.5]), mesh(geo.cylinder(1, 40), '#FFF1DC', [0.05, 0.012, 0.25], [radius * 0.48, 0.012, radius * 0.38]));
  // Warm window light on the floor
  const light = mesh(geo.cylinder(1, 24), '#FFF3B8', [radius * 0.3, 0.018, -radius * 0.2], [0.3, 0.004, 0.2]);
  light.material = toon('#FFF3B8', { opacity: 0.55 });
  group.add(light);

  const cat = house({ wall: '#C7A6E8', roof: '#8DC9E8', trim: '#FFF5E6', size: 0.5, style: 'cathouse' });
  cat.position.set(-radius * 0.6, 0, -radius * 0.42);
  cat.rotation.y = 0.55;
  group.add(cat);

  const water = makeBowl(0.13, accent);
  water.position.set(-radius * 0.58, 0, radius * 0.38);
  group.add(water);

  // Scratching post: wiggles when tapped.
  const post = new THREE.Group();
  post.position.set(radius * 0.6, 0, -radius * 0.5);
  post.add(mesh(geo.roundBox(), '#C7A6E8', [0, 0.025, 0], [0.24, 0.05, 0.24]), mesh(geo.cylinder(1, 14), '#D9B98A', [0, 0.22, 0], [0.05, 0.36, 0.05]), mesh(geo.roundBox(), '#C7A6E8', [0, 0.42, 0], [0.18, 0.05, 0.18]), hitArea(0.24, 0.22));
  const shake = oneShot(0.6);
  updates.push((dt) => {
    const k = shake.step(dt);
    post.rotation.z = k === null ? 0 : Math.sin(k * Math.PI * 8) * 0.12 * (1 - k);
  });
  props.push({ object: post, reaction: 'cheer', tap: () => (shake.start(), audio.play('pop'), post.position.clone().setY(0.45)) });
  group.add(post);

  // Yarn ball: rolls in a little circle on the rug.
  const yarn = new THREE.Group();
  const home = new THREE.Vector3(radius * 0.32, 0, -radius * 0.1);
  yarn.position.copy(home);
  const ball = new THREE.Group();
  ball.add(mesh(geo.sphere(14), '#F18C7B', [0, 0.06, 0], 0.06), mesh(geo.torus(), '#F7A99B', [0, 0.06, 0], [0.06, 0.06, 0.02], [0.5, 0.2, 0]), mesh(geo.torus(), '#F7A99B', [0, 0.06, 0], [0.06, 0.06, 0.02], [-0.6, 1.2, 0]));
  yarn.add(ball, hitArea(0.14, 0.06));
  const roll = oneShot(1.6);
  updates.push((dt) => {
    const k = roll.step(dt);
    if (k === null) return;
    const a = k * Math.PI * 2;
    yarn.position.set(home.x + Math.sin(a) * 0.25 - 0 , 0, home.z + (1 - Math.cos(a)) * 0.15);
    ball.rotation.z = -a * 3;
    ball.rotation.x = a * 2;
  });
  props.push({ object: yarn, reaction: 'look', tap: () => (roll.start(), audio.play('giggle'), yarn.position.clone().setY(0.15)) });
  group.add(yarn);

  // Dangling fish toy on a stand.
  const stand = new THREE.Group();
  stand.position.set(-radius * 0.15, 0, -radius * 0.75);
  stand.add(mesh(geo.cylinder(1, 10), '#8B6A4C', [0, 0.3, 0], [0.015, 0.6, 0.015]), mesh(geo.roundBox(), '#8B6A4C', [0, 0.02, 0], [0.2, 0.04, 0.2]), mesh(geo.cylinder(1, 10), '#8B6A4C', [0.12, 0.6, 0], [0.012, 0.26, 0.012], [0, 0, Math.PI / 2]));
  const swing = new THREE.Group();
  swing.position.set(0.24, 0.6, 0);
  swing.add(mesh(geo.cylinder(1, 6), '#FFFFFF', [0, -0.12, 0], [0.004, 0.24, 0.004]), mesh(geo.sphere(10), '#8DC9E8', [0, -0.27, 0], [0.04, 0.06, 0.02]), mesh(geo.cone(8), '#8DC9E8', [0, -0.34, 0], [0.025, 0.04, 0.012]));
  stand.add(swing, hitArea(0.22, 0.4));
  const sway = oneShot(1.4);
  updates.push((dt) => {
    const k = sway.step(dt);
    swing.rotation.z = k === null ? Math.sin(performance.now() / 900) * 0.04 : Math.sin(k * Math.PI * 6) * 0.7 * (1 - k);
  });
  props.push({ object: stand, reaction: 'look', tap: () => (sway.start(), audio.play('pickup'), stand.position.clone().add(new THREE.Vector3(0.24, 0.35, 0))) });
  group.add(stand);

  // Cushion: squishes.
  const cushion = new THREE.Group();
  cushion.position.set(radius * 0.05, 0, -radius * 0.8);
  cushion.add(mesh(geo.roundBox(), '#8DC9E8', [0, 0.05, 0], [0.3, 0.1, 0.26]), hitArea(0.22, 0.06));
  const squish = oneShot(0.5);
  updates.push((dt) => {
    const k = squish.step(dt);
    cushion.scale.y = k === null ? 1 : 1 - Math.sin(k * Math.PI) * 0.4;
  });
  props.push({ object: cushion, reaction: 'cheer', tap: () => (squish.start(), audio.play('munch'), cushion.position.clone().setY(0.2)) });
  group.add(cushion);

  const motes = [flyer('#FFFFFF', radius * 0.5, 0.5, 0.35), flyer('#FFF3B8', radius * 0.4, 0.7, 0.3, 3)];
  motes.forEach((m) => group.add(m.object));
  updates.push((dt) => motes.forEach((m) => m.update(dt)));

  return { group, props, update: (dt) => updates.forEach((u) => u(dt)) };
};
