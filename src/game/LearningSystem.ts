import { questions } from './content';
import { topNutrient } from './nutrition';
import type { FeedOutcome } from './FeedingSystem';
import type { Question } from './types';

/**
 * Picks one short question that matches what just happened, so the quiz feels connected
 * to the food the child chose. Recently asked questions are skipped when possible.
 */
export function pickQuestion(outcome: FeedOutcome, recent: string[] = [], pool: Question[] = questions): Question {
  const wanted = [
    `food:${outcome.food.id}`,
    outcome.cls === 'UNSAFE' ? 'safety' : '',
    `class:${outcome.cls}`,
    `nutrient:${topNutrient(outcome.food) ?? ''}`,
    `animal:${outcome.animal.id}`,
  ].filter(Boolean);

  const fresh = pool.filter((q) => !recent.includes(q.id));
  const candidates = fresh.length ? fresh : pool;
  for (const tag of wanted) {
    const hit = candidates.find((q) => q.tags.includes(tag));
    if (hit) return hit;
  }
  return candidates[0];
}

export interface RoundStars { completed: boolean; goodChoice: boolean; quizCorrect: boolean }

export const countStars = (s: RoundStars) => Number(s.completed) + Number(s.goodChoice) + Number(s.quizCorrect);
