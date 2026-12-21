import * as THREE from 'three';
import { audio } from '../../audio/AudioEngine';
import { makeBowl } from '../sprites';
import { geo, mesh, toon } from '../toon';
import { fence, flyer, ground, hitArea, house, oneShot, scatter, type Builder, type Prop } from './common';

/** Buddy's backyard: bouncy ball, a sprinkler to splash in, a hydrant, a tree and a picket fence. */
export const backyard: Builder = ({ radius, accent }) => {
  const group = new THREE.Group();
  const props: Prop[] = [];
  const updates: Array<(dt: number) => void> = [];

  group.add(...ground(radius, '#8FD27A', '#6BB35E'));
  group.add(mesh(geo.cylinder(1, 32), '#E8CFA6', [0.12, -0.028, 0.35], [0.4, 0.06, 0.7], [0, -0.35, 0]));
  group.add(fence(radius * 0.96, Math.PI * 1.02, Math.PI * 1.98, 13, '#FFFFFF', '#F3F0EA'));

  const kennel = house({ wall: '#F5CB69', roof: '#F18C7B', trim: '#FFFFFF', size: 0.6, style: 'kennel' });
  kennel.position.set(-radius * 0.6, 0, -radius * 0.42);
  kennel.rotation.y = 0.55;
  group.add(kennel);

  const water = makeBowl(0.13, accent);
  water.position.set(-radius * 0.58, 0, radius * 0.38);
  group.add(water);

  // Tree behind the fence
  group.add(mesh(geo.cylinder(0.8, 12), '#8B6A4C', [radius * 0.35, 0.3, -radius * 1.0], [0.07, 0.6, 0.07]), mesh(geo.sphere(12), '#6BB35E', [radius * 0.35, 0.75, -radius * 1.0], [0.3, 0.26, 0.3]));

  // Ball: bounces three times when tapped.
  const ball = new THREE.Group();
  const ballHome = new THREE.Vector3(radius * 0.55, 0, -radius * 0.3);
  ball.position.copy(ballHome);
  ball.add(mesh(geo.sphere(16), '#F18C7B', [0, 0.1, 0], 0.1), mesh(geo.torus(), '#FFFFFF', [0, 0.1, 0], [0.1, 0.1, 0.03], [0.3, 0.4, 0]), hitArea(0.18, 0.1));
  const bounce = oneShot(1.5);
  updates.push((dt) => {
    const k = bounce.step(dt);
    if (k === null) return;
    const h = Math.abs(Math.sin(k * Math.PI * 3)) * 0.5 * (1 - k);
    ball.position.set(ballHome.x - k * 0.25, h, ballHome.z + k * 0.2);
    ball.rotation.z = k * 12;
  });
  props.push({ object: ball, reaction: 'cheer', tap: () => (bounce.start(), audio.play('drop'), ball.position.clone().setY(0.4)) });
  group.add(ball);

  // Sprinkler: sprays water drops for two seconds.
  const sprinkler = new THREE.Group();
  sprinkler.position.set(radius * 0.2, 0, -radius * 0.7);
  sprinkler.add(mesh(geo.cylinder(1, 10), '#5E9A66', [0, 0.03, 0], [0.05, 0.06, 0.05]), mesh(geo.cylinder(1, 10), '#8DC9E8', [0, 0.09, 0], [0.025, 0.08, 0.025]), hitArea(0.16, 0.1));
  const DROPS = 24;
  const drops = new THREE.InstancedMesh(geo.sphere(6), toon('#BFE6F7'), DROPS);
  drops.frustumCulled = false;
  sprinkler.add(drops);
  const spray = oneShot(2.2);
  const dm = new THREE.Matrix4(), dq = new THREE.Quaternion(), hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < DROPS; i++) drops.setMatrixAt(i, hidden);
  let sprayT = 0;
  updates.push((dt) => {
    const k = spray.step(dt);
    if (k === null) {
      if (sprayT > 0) {
        sprayT = 0;
        for (let i = 0; i < DROPS; i++) drops.setMatrixAt(i, hidden);
        drops.instanceMatrix.needsUpdate = true;
      }
      return;
    }
    sprayT += dt;
    for (let i = 0; i < DROPS; i++) {
      const phase = (sprayT * 1.6 + i / DROPS) % 1;
      const a = (i / DROPS) * Math.PI * 2 + sprayT * 2;
      const r = phase * 0.28;
      drops.setMatrixAt(i, dm.compose(new THREE.Vector3(Math.cos(a) * r, 0.12 + Math.sin(phase * Math.PI) * 0.3, Math.sin(a) * r), dq, new THREE.Vector3(0.016, 0.016, 0.016)));
    }
    drops.instanceMatrix.needsUpdate = true;
  });
  props.push({ object: sprinkler, reaction: 'cheer', tap: () => (spray.start(), audio.play('whoosh'), sprinkler.position.clone().setY(0.3)) });
  group.add(sprinkler);

  // Fire hydrant: a friendly boing.
  const hydrant = new THREE.Group();
  hydrant.position.set(-radius * 0.25, 0, -radius * 0.78);
  hydrant.add(mesh(geo.cylinder(0.85, 14), '#E8584A', [0, 0.1, 0], [0.06, 0.2, 0.06]), mesh(geo.sphere(10), '#E8584A', [0, 0.21, 0], [0.065, 0.04, 0.065]), mesh(geo.cylinder(1, 10), '#C9433A', [0.07, 0.12, 0], [0.025, 0.05, 0.025], [0, 0, Math.PI / 2]), hitArea(0.14, 0.12));
  const boing = oneShot(0.5);
  updates.push((dt) => {
    const k = boing.step(dt);
    hydrant.scale.y = k === null ? 1 : 1 + Math.sin(k * Math.PI * 2) * 0.15 * (1 - k);
  });
  props.push({ object: hydrant, reaction: 'look', tap: () => (boing.start(), audio.play('pop'), hydrant.position.clone().setY(0.3)) });
  group.add(hydrant);

  const bone = new THREE.Group();
  bone.add(mesh(geo.cylinder(), '#FFF1DC', [0, 0.03, 0], [0.025, 0.18, 0.025], [0, 0, Math.PI / 2]));
  for (const x of [-0.09, 0.09]) for (const z of [-0.025, 0.025]) bone.add(mesh(geo.sphere(10), '#FFF1DC', [x, 0.03, z], 0.032));
  bone.position.set(radius * 0.3, 0, radius * 0.05);
  bone.rotation.y = 0.6;
  group.add(bone);

  group.add(scatter(16, ['#F5CB69', '#FFFFFF', '#F18C7B'], (i) => {
    const a = Math.PI * 0.06 + (i / 15) * Math.PI * 0.88;
    const r = radius * 0.88;
    return { p: new THREE.Vector3(Math.cos(a) * r, 0.03, Math.sin(a) * r), s: new THREE.Vector3(0.04, 0.03, 0.04) };
  }));

  const bees = [flyer('#F5CB69', radius * 0.6, 0.5, 1.6), flyer('#FFFFFF', radius * 0.5, 0.7, 1.0, 2.5)];
  bees.forEach((b) => group.add(b.object));
  updates.push((dt) => bees.forEach((b) => b.update(dt)));

  return { group, props, update: (dt) => updates.forEach((u) => u(dt)) };
};
