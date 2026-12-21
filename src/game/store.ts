import { create } from 'zustand';
import { getAnimal, getFood } from './content';
import { feed, type FeedOutcome } from './FeedingSystem';
import { countStars, pickQuestion } from './LearningSystem';
import { loadProgress, loadSettings, progressOps, saveProgress, saveSettings, type Progress, type Settings } from './progress';
import type { Question } from './types';

export type Screen = 'pets' | 'foods' | 'feeding' | 'results';
export type FeedPhase = 'feeding' | 'feedback' | 'quiz';

export interface Round {
  attempts: { foodId: string; cls: FeedOutcome['cls'] }[];
  outcome?: FeedOutcome; // last drop
  eaten?: FeedOutcome; // food the pet actually ate this round
  question?: Question;
  answer?: number;
  stars: { completed: boolean; goodChoice: boolean; quizCorrect: boolean };
}

const newRound = (): Round => ({ attempts: [], stars: { completed: false, goodChoice: false, quizCorrect: false } });

interface GameState {
  screen: Screen;
  animalId?: string;
  foodId?: string;
  phase: FeedPhase;
  /** True once the pet has finished reacting to the last drop, so feedback can be shown. */
  reactionDone: boolean;
  round: Round;
  progress: Progress;
  settings: Settings;
  settingsOpen: boolean;

  go: (s: Screen) => void;
  selectAnimal: (id: string) => void;
  selectFood: (id?: string) => void;
  dropFood: (foodId: string) => FeedOutcome | undefined;
  setReactionDone: () => void;
  closeFeedback: () => void;
  answerQuiz: (index: number) => void;
  finishRound: () => void;
  newRoundSamePet: () => void;
  choosePet: () => void;
  setSettings: (s: Partial<Settings>) => void;
  openSettings: (open: boolean) => void;
}

const persist = (p: Progress) => {
  saveProgress(p);
  return p;
};

export const useGame = create<GameState>((set, get) => ({
  screen: 'pets',
  phase: 'feeding',
  reactionDone: true,
  round: newRound(),
  progress: loadProgress(),
  settings: loadSettings(),
  settingsOpen: false,

  go: (screen) => set({ screen }),

  selectAnimal: (id) => set({ animalId: id }),

  selectFood: (id) => {
    if (!id) return set({ foodId: undefined });
    set((s) => ({ foodId: id, progress: persist(progressOps.discoverFood(s.progress, id)) }));
  },

  dropFood: (foodId) => {
    const { animalId, round, phase } = get();
    const animal = animalId ? getAnimal(animalId) : undefined;
    const food = getFood(foodId);
    if (!animal || !food || phase !== 'feeding' || round.eaten) return undefined;
    const outcome = feed(animal, food);
    set((s) => {
      let p = progressOps.meetAnimal(s.progress, animal.id);
      p = progressOps.discoverFood(p, food.id);
      p = progressOps.learnFact(p, `${animal.id}:${food.id}`);
      return {
        phase: 'feedback',
        reactionDone: false,
        foodId: outcome.eaten ? undefined : food.id,
        progress: persist(p),
        round: {
          ...s.round,
          attempts: [...s.round.attempts, { foodId: food.id, cls: outcome.cls }],
          outcome,
          eaten: outcome.eaten ? outcome : undefined,
          stars: outcome.eaten ? { ...s.round.stars, completed: true, goodChoice: outcome.goodChoice } : s.round.stars,
        },
      };
    });
    return outcome;
  },

  setReactionDone: () => set({ reactionDone: true }),

  closeFeedback: () => {
    const { round, progress } = get();
    if (!round.eaten) return set({ phase: 'feeding' }); // unsafe: try another food
    const question = pickQuestion(round.eaten, progress.recentQuestions);
    set({ phase: 'quiz', round: { ...round, question }, progress: persist(progressOps.askedQuestion(progress, question.id)) });
  },

  answerQuiz: (index) => {
    const { round, progress } = get();
    if (!round.question || round.answer !== undefined) return;
    const correct = index === round.question.answer;
    set({
      round: { ...round, answer: index, stars: { ...round.stars, quizCorrect: correct } },
      progress: persist(progressOps.learnFact(progress, `quiz:${round.question.id}`)),
    });
  },

  finishRound: () => {
    const { round, progress } = get();
    set({ screen: 'results', progress: persist(progressOps.finishChallenge(progress, countStars(round.stars))) });
  },

  newRoundSamePet: () => set({ screen: 'foods', phase: 'feeding', reactionDone: true, round: newRound(), foodId: undefined }),
  choosePet: () => set({ screen: 'pets', phase: 'feeding', reactionDone: true, round: newRound(), foodId: undefined }),

  setSettings: (partial) => {
    const settings = { ...get().settings, ...partial };
    saveSettings(settings);
    set({ settings });
  },
  openSettings: (open) => set({ settingsOpen: open }),
}));
