import animalsJson from '../data/animals.json';
import foodsJson from '../data/foods.json';
import rulesJson from '../data/feedingRules.json';
import challengesJson from '../data/challenges.json';
import type { Animal, FeedClass, FeedingRule, Food, Question, Source } from './types';

/**
 * Central lookup for all game content. Everything the game shows comes from the JSON
 * files in src/data, so adding a food or animal never requires touching game code.
 */
export const animals = animalsJson.animals as Animal[];
export const foods = foodsJson.foods as Food[];
export const questions = challengesJson.questions as Question[];
export const sources = rulesJson.sources as Record<string, Source>;
export const classInfo = rulesJson.classes as Record<FeedClass, { label: string; kidLabel: string; color: string }>;
export const disclaimer = rulesJson.disclaimer;
const rules = rulesJson.rules as Record<string, Record<string, FeedingRule>>;

const animalById = new Map(animals.map((a) => [a.id, a]));
const foodById = new Map(foods.map((f) => [f.id, f]));

export const getAnimal = (id: string) => animalById.get(id);
export const getFood = (id: string) => foodById.get(id);

export function getRule(animalId: string, foodId: string): FeedingRule {
  const rule = rules[animalId]?.[foodId];
  // Unknown combinations are treated as unsafe: never assume a food is fine for an animal.
  return rule ?? { class: 'UNSAFE', say: "Hmm, I don't know this food. Better not!", why: 'There is no checked feeding rule for this food yet.', sources: [] };
}

export const allRules = rules;
