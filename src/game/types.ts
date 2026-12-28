export type FeedClass = 'STAPLE' | 'SUITABLE' | 'LIMITED' | 'UNSAFE';

/** A 3D model reference: a GLB file (preferred for new content) or a built-in procedural model. */
export interface ModelRef {
  glb?: string;
  procedural?: string;
  /** Uniform scale applied to a GLB so it fits the game's ~1 unit pet / ~0.35 unit food size. */
  scale?: number;
  /** GLB only: maps game states to animation clip names inside the file. */
  clips?: Partial<Record<PetMood, string>>;
}

export type PetMood = 'idle' | 'select' | 'walk' | 'excited' | 'sniff' | 'eat' | 'chew' | 'yum' | 'happy' | 'refuse' | 'confused' | 'tickle' | 'sit' | 'sleep' | 'greet' | 'spin' | 'beg';

export interface Animal {
  id: string;
  name: string;
  species: string;
  tagline: string;
  intro: string;
  dietTip: string;
  color: string;
  model: ModelRef;
  /** Style of the little house in the pet area: "hutch", "barn", "coop", "cathouse" or "kennel". */
  home?: string;
  sound: string;
  /** Real-world standing height in metres, used to scale the pet in AR. */
  realHeightM: number;
  bowlSize: number;
}

export type NutrientKey =
  | 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fiber_g' | 'sugars_g'
  | 'vitaminA_ug' | 'vitaminC_mg' | 'vitaminK_ug' | 'vitaminE_mg' | 'vitaminB6_mg' | 'vitaminB12_ug' | 'vitaminD_ug'
  | 'folate_ug' | 'thiamin_mg' | 'choline_mg'
  | 'calcium_mg' | 'iron_mg' | 'potassium_mg' | 'magnesium_mg' | 'zinc_mg' | 'selenium_ug' | 'phosphorus_mg'
  | 'theobromine_mg';

export interface Food {
  id: string;
  name: string;
  category: string;
  model: ModelRef;
  color: string;
  /** Colour under the skin, seen where a pet has taken a bite. */
  inside?: string;
  kidFact: string;
  fact: string;
  serving: { text: string; source: string };
  nutrition: {
    source: { id: string; fdcId?: number; description: string };
    note?: string;
    values: Partial<Record<NutrientKey, number>>;
  };
}

export interface FeedingRule {
  class: FeedClass;
  say: string;
  why: string;
  sources: string[];
}

export interface Source { title: string; url: string }

export interface QuizOption { text: string; foodId?: string }

export interface Question {
  id: string;
  tags: string[];
  question: string;
  options: QuizOption[];
  answer: number;
  explain: string;
}
