import { getRule } from './content';
import type { Animal, FeedClass, Food, FeedingRule } from './types';

export type Reaction = 'eat' | 'nibble' | 'refuse';

export interface FeedOutcome {
  food: Food;
  animal: Animal;
  rule: FeedingRule;
  cls: FeedClass;
  /** Did the pet eat it? Unsafe food is never eaten and goes back to the tray. */
  eaten: boolean;
  reaction: Reaction;
  /** A good choice earns the "good choice" star. */
  goodChoice: boolean;
  tone: 'great' | 'okay' | 'warning';
  title: string;
}

const TITLES: Record<FeedClass, string> = {
  STAPLE: 'Perfect choice!',
  SUITABLE: 'Good choice!',
  LIMITED: 'Just a little!',
  UNSAFE: 'Oops! Not this one.',
};

/** Pure feeding validation – decides what happens when food is dropped in the bowl. */
export function feed(animal: Animal, food: Food): FeedOutcome {
  const rule = getRule(animal.id, food.id);
  const cls = rule.class;
  return {
    food,
    animal,
    rule,
    cls,
    eaten: cls !== 'UNSAFE',
    reaction: cls === 'UNSAFE' ? 'refuse' : cls === 'LIMITED' ? 'nibble' : 'eat',
    goodChoice: cls === 'STAPLE' || cls === 'SUITABLE',
    tone: cls === 'UNSAFE' ? 'warning' : cls === 'LIMITED' ? 'okay' : 'great',
    title: TITLES[cls],
  };
}

/** Is a dropped point (in stage units, on the ground plane) inside the bowl? */
export function isInBowl(x: number, z: number, bowl: { x: number; z: number; radius: number }) {
  const dx = x - bowl.x;
  const dz = z - bowl.z;
  return dx * dx + dz * dz <= bowl.radius * bowl.radius;
}
