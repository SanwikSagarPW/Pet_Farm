import * as THREE from 'three';
import { audio } from '../../audio/AudioEngine';
import { sparkleTexture, sprite } from '../sprites';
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

export function buildEnvironment(home: string | undefined, radius: number, accent: string): Environment {
  return addBonusStar((THEMES[home ?? ''] ?? meadow)({ radius, accent }), radius);
}
