export interface Progress {
  version: 1;
  animals: string[];
  foods: string[];
  facts: string[];
  challenges: number;
  stars: number;
  recentQuestions: string[];
}

export interface Settings {
  music: number;
  sfx: number;
  /** The how-to-play pictures were shown (or skipped). */
  tutorialSeen: boolean;
}

const PROGRESS_KEY = 'feedlearn.progress.v1';
const SETTINGS_KEY = 'feedlearn.settings.v1';

export const emptyProgress = (): Progress => ({ version: 1, animals: [], foods: [], facts: [], challenges: 0, stars: 0, recentQuestions: [] });
export const defaultSettings = (): Settings => ({ music: 0.4, sfx: 0.8, tutorialSeen: false });

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // e.g. private mode / blocked storage
  }
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = storage()?.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    storage()?.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable – the game still works without saving */
  }
}

export const loadProgress = () => read(PROGRESS_KEY, emptyProgress());
export const saveProgress = (p: Progress) => write(PROGRESS_KEY, p);
export const loadSettings = () => read(SETTINGS_KEY, defaultSettings());
export const saveSettings = (s: Settings) => write(SETTINGS_KEY, s);

const addUnique = (list: string[], item: string) => (list.includes(item) ? list : [...list, item]);

export const progressOps = {
  meetAnimal: (p: Progress, id: string): Progress => ({ ...p, animals: addUnique(p.animals, id) }),
  discoverFood: (p: Progress, id: string): Progress => ({ ...p, foods: addUnique(p.foods, id) }),
  learnFact: (p: Progress, id: string): Progress => ({ ...p, facts: addUnique(p.facts, id) }),
  askedQuestion: (p: Progress, id: string): Progress => ({ ...p, recentQuestions: [id, ...p.recentQuestions.filter((q) => q !== id)].slice(0, 6) }),
  finishChallenge: (p: Progress, stars: number): Progress => ({ ...p, challenges: p.challenges + 1, stars: p.stars + stars }),
};
