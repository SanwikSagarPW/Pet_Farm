import { describe, expect, it } from 'vitest';
import { animals, foods, getAnimal, getFood, getRule } from './content';
import { getAwards, getLevel } from './awards';
import { feed, isInBowl } from './FeedingSystem';
import { countStars, pickQuestion } from './LearningSystem';
import { getPowers } from './nutrition';
import { emptyProgress, progressOps } from './progress';

const rabbit = getAnimal('rabbit')!;
const cat = getAnimal('cat')!;
const dog = getAnimal('dog')!;
const chick = getAnimal('chicken')!;
const food = (id: string) => getFood(id)!;

describe('feeding rules', () => {
  it('teaches the right staple for each animal', () => {
    expect(getRule('rabbit', 'hay').class).toBe('STAPLE');
    expect(getRule('cat', 'cat_food').class).toBe('STAPLE');
    expect(getRule('dog', 'dog_food').class).toBe('STAPLE');
    expect(getRule('chicken', 'chick_feed').class).toBe('STAPLE');
  });

  it('never lets any animal eat chocolate', () => {
    for (const a of animals) {
      const out = feed(a, food('chocolate'));
      expect(out.eaten).toBe(false);
      expect(out.reaction).toBe('refuse');
    }
  });

  it('treats carrots as a limited treat for rabbits, not a staple', () => {
    const out = feed(rabbit, food('carrot'));
    expect(out.cls).toBe('LIMITED');
    expect(out.eaten).toBe(true);
    expect(out.goodChoice).toBe(false);
  });

  it('rejects animal-specific unsafe foods', () => {
    expect(feed(rabbit, food('milk')).eaten).toBe(false);
    expect(feed(chick, food('hay')).eaten).toBe(false);
    expect(feed(cat, food('milk')).eaten).toBe(false);
    expect(feed(cat, food('dog_food')).eaten).toBe(false);
    expect(feed(dog, food('cat_food')).eaten).toBe(false);
  });

  it('treats an unknown animal/food pair as unsafe', () => {
    expect(getRule('rabbit', 'not-a-food').class).toBe('UNSAFE');
  });

  it('has a rule for every animal and food', () => {
    for (const a of animals) for (const f of foods) expect(getRule(a.id, f.id).sources.length).toBeGreaterThan(0);
  });
});

describe('bowl drop detection', () => {
  const bowl = { x: 0, z: 0.5, radius: 0.3 };
  it('detects drops inside and outside the bowl', () => {
    expect(isInBowl(0.1, 0.6, bowl)).toBe(true);
    expect(isInBowl(0.5, 0.5, bowl)).toBe(false);
  });
});

describe('nutrition powers', () => {
  it('finds vitamin A in carrots and vitamin C in broccoli', () => {
    expect(getPowers(food('carrot')).map((p) => p.key)).toContain('vitaminA_ug');
    expect(getPowers(food('broccoli'))[0].key).toBe('vitaminC_mg');
  });
});

describe('learning', () => {
  it('asks about the food that was just eaten', () => {
    expect(pickQuestion(feed(rabbit, food('carrot'))).id).toBe('q_vitA');
  });

  it('avoids repeating recent questions', () => {
    const q = pickQuestion(feed(rabbit, food('carrot')), ['q_vitA']);
    expect(q.id).not.toBe('q_vitA');
  });

  it('awards up to three stars', () => {
    expect(countStars({ completed: true, goodChoice: true, quizCorrect: true })).toBe(3);
    expect(countStars({ completed: true, goodChoice: false, quizCorrect: true })).toBe(2);
  });

  it('tracks progress without duplicates', () => {
    let p = progressOps.meetAnimal(emptyProgress(), 'rabbit');
    p = progressOps.meetAnimal(p, 'rabbit');
    p = progressOps.finishChallenge(p, 3);
    expect(p.animals).toEqual(['rabbit']);
    expect(p).toMatchObject({ challenges: 1, stars: 3 });
  });

  it('goes up a level every five stars', () => {
    expect(getLevel(4)).toEqual({ level: 1, part: 0.8 });
    expect(getLevel(5)).toEqual({ level: 2, part: 0 });
  });

  it('finishes awards from saved progress and never counts past the goal', () => {
    const awards = getAwards({ ...emptyProgress(), challenges: 3, stars: 40, animals: ['rabbit'] });
    expect(awards.find((a) => a.id === 'first')).toMatchObject({ have: 1, goal: 1 });
    expect(awards.find((a) => a.id === 'stars')).toMatchObject({ have: 15, goal: 15 });
    expect(awards.find((a) => a.id === 'pets')).toMatchObject({ have: 1, goal: animals.length });
  });
});
