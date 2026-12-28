import { animals, foods } from './content';
import type { Progress } from './progress';

const STARS_PER_LEVEL = 5;

/** The carer's level grows with every star; `part` (0..1) is how far the next level is. */
export const getLevel = (stars: number) => ({ level: Math.floor(stars / STARS_PER_LEVEL) + 1, part: (stars % STARS_PER_LEVEL) / STARS_PER_LEVEL });

export interface Award {
  id: string;
  title: string;
  text: string;
  have: number;
  goal: number;
}

/** Awards are worked out from the saved progress, so there is nothing extra to store. */
export function getAwards(p: Progress): Award[] {
  const award = (id: string, title: string, text: string, count: number, goal: number): Award => ({ id, title, text, have: Math.min(count, goal), goal });
  return [
    award('first', 'First meal', 'Finish a game', p.challenges, 1),
    award('pets', 'Pet friend', 'Feed every pet', p.animals.length, animals.length),
    award('foods', 'Food explorer', 'Discover every food', p.foods.length, foods.length),
    award('facts', 'Fact finder', 'Learn 10 facts', p.facts.length, 10),
    award('stars', 'Star collector', 'Collect 15 stars', p.stars, 15),
    award('games', 'Super carer', 'Finish 10 games', p.challenges, 10),
  ];
}
