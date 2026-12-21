import type { Food, NutrientKey } from './types';

interface NutrientMeta {
  label: string;
  unit: string;
  /** Simple explanation for children. */
  kid: string;
  /** Reference Daily Value for adults/children 4+ (US FDA), used only to find what a food is "rich in". */
  dv?: number;
  group: 'macro' | 'vitamin' | 'mineral' | 'other';
}

export const NUTRIENTS: Record<NutrientKey, NutrientMeta> = {
  kcal: { label: 'Energy', unit: 'kcal', kid: 'Energy to run and play.', group: 'macro' },
  protein_g: { label: 'Protein', unit: 'g', kid: 'Helps build and repair the body.', dv: 50, group: 'macro' },
  carbs_g: { label: 'Carbohydrates', unit: 'g', kid: 'Give energy.', dv: 275, group: 'macro' },
  fat_g: { label: 'Fat', unit: 'g', kid: 'Stores lots of energy.', dv: 78, group: 'macro' },
  fiber_g: { label: 'Fibre', unit: 'g', kid: 'Helps the tummy digest food.', dv: 28, group: 'macro' },
  sugars_g: { label: 'Sugar', unit: 'g', kid: 'Sweet, quick energy. Only a little!', group: 'macro' },
  vitaminA_ug: { label: 'Vitamin A', unit: 'µg', kid: 'Helps eyes see.', dv: 900, group: 'vitamin' },
  vitaminC_mg: { label: 'Vitamin C', unit: 'mg', kid: 'Helps fight germs.', dv: 90, group: 'vitamin' },
  vitaminK_ug: { label: 'Vitamin K', unit: 'µg', kid: 'Helps cuts heal.', dv: 120, group: 'vitamin' },
  vitaminE_mg: { label: 'Vitamin E', unit: 'mg', kid: 'Protects the body’s cells.', dv: 15, group: 'vitamin' },
  vitaminB6_mg: { label: 'Vitamin B6', unit: 'mg', kid: 'Helps turn food into energy.', dv: 1.7, group: 'vitamin' },
  vitaminB12_ug: { label: 'Vitamin B12', unit: 'µg', kid: 'Helps make healthy blood.', dv: 2.4, group: 'vitamin' },
  vitaminD_ug: { label: 'Vitamin D', unit: 'µg', kid: 'Helps make strong bones.', dv: 20, group: 'vitamin' },
  folate_ug: { label: 'Folate', unit: 'µg', kid: 'Helps the body grow.', dv: 400, group: 'vitamin' },
  thiamin_mg: { label: 'Vitamin B1', unit: 'mg', kid: 'Helps turn food into energy.', dv: 1.2, group: 'vitamin' },
  choline_mg: { label: 'Choline', unit: 'mg', kid: 'Helps the brain.', dv: 550, group: 'other' },
  calcium_mg: { label: 'Calcium', unit: 'mg', kid: 'Builds strong bones and teeth.', dv: 1300, group: 'mineral' },
  iron_mg: { label: 'Iron', unit: 'mg', kid: 'Helps blood carry air.', dv: 18, group: 'mineral' },
  potassium_mg: { label: 'Potassium', unit: 'mg', kid: 'Helps muscles work.', dv: 4700, group: 'mineral' },
  magnesium_mg: { label: 'Magnesium', unit: 'mg', kid: 'Helps muscles and bones.', dv: 420, group: 'mineral' },
  zinc_mg: { label: 'Zinc', unit: 'mg', kid: 'Helps the body heal.', dv: 11, group: 'mineral' },
  selenium_ug: { label: 'Selenium', unit: 'µg', kid: 'Protects the body’s cells.', dv: 55, group: 'mineral' },
  phosphorus_mg: { label: 'Phosphorus', unit: 'mg', kid: 'Builds bones and teeth.', dv: 1250, group: 'mineral' },
  theobromine_mg: { label: 'Theobromine', unit: 'mg', kid: 'Poisonous for animals!', group: 'other' },
};

export const KID_GROUP_TEXT = {
  vitamin: 'Vitamins help the body work properly.',
  mineral: 'Minerals help bones, blood and more.',
};

export interface Power { key: NutrientKey; label: string; kid: string; percentDV: number }

/**
 * "Super powers" are the nutrients a food is rich in: at least 20% of the Daily Value per 100 g
 * (the FDA "high in" threshold). Calculated from the data so new foods need no extra work.
 */
export function getPowers(food: Food, max = 3): Power[] {
  const out: Power[] = [];
  for (const [k, v] of Object.entries(food.nutrition.values) as [NutrientKey, number][]) {
    const meta = NUTRIENTS[k];
    if (!meta?.dv || v == null || k === 'sugars_g') continue;
    const pct = (v / meta.dv) * 100;
    if (pct >= 20) out.push({ key: k, label: meta.label, kid: meta.kid, percentDV: pct });
  }
  return out.sort((a, b) => b.percentDV - a.percentDV).slice(0, max);
}

/** The nutrient this food is best at, used to pick a matching quiz question. */
export function topNutrient(food: Food): NutrientKey | undefined {
  return getPowers(food, 1)[0]?.key;
}

export function formatAmount(v: number, unit: string) {
  const n = v >= 100 ? Math.round(v) : v >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100;
  return `${n} ${unit}`;
}

export const MAIN_BARS: NutrientKey[] = ['protein_g', 'carbs_g', 'fat_g', 'fiber_g'];
