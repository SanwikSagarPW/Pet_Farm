import { useState } from 'react';
import { disclaimer, getRule, sources } from '../game/content';
import { formatAmount, getPowers, NUTRIENTS } from '../game/nutrition';
import type { Animal, Food, NutrientKey } from '../game/types';
import { ClassBadge } from './ClassBadge';

// "A lot / Some / A little" per 100 g – simple words instead of numbers for children.
const LEVELS: Partial<Record<NutrientKey, [number, number]>> = {
  protein_g: [3, 10],
  carbs_g: [10, 40],
  fat_g: [3, 10],
  fiber_g: [2.5, 6],
};
const MAIN: { key: NutrientKey; label: string; kid: string; color: string }[] = [
  { key: 'protein_g', label: 'Protein', kid: 'Builds a strong body', color: '#F18C7B' },
  { key: 'carbs_g', label: 'Carbs', kid: 'Gives energy', color: '#F5CB69' },
  { key: 'fat_g', label: 'Fat', kid: 'Stores energy', color: '#8DC9E8' },
  { key: 'fiber_g', label: 'Fibre', kid: 'Helps the tummy', color: '#83B98A' },
];

function level(key: NutrientKey, v: number | undefined) {
  if (v == null) return -1;
  const [some, lot] = LEVELS[key]!;
  return v >= lot ? 3 : v >= some ? 2 : v > 0 ? 1 : 0;
}
const LEVEL_WORD = ['None', 'A little', 'Some', 'A lot'];

export function NutritionPanel({ food, animal }: { food: Food; animal?: Animal }) {
  const [grownUps, setGrownUps] = useState(false);
  const powers = getPowers(food);
  const rule = animal ? getRule(animal.id, food.id) : undefined;
  const v = food.nutrition.values;
  const src = sources[food.nutrition.source.id];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-2">
        <p className="flex-1 text-lg leading-snug font-semibold">{food.kidFact}</p>
      </div>

      {animal && rule && (
        <div className="flex items-center gap-2 rounded-2xl bg-cream p-3">
          <ClassBadge cls={rule.class} />
          <span className="text-sm font-semibold">for {animal.name}</span>
        </div>
      )}

      {powers.length > 0 && (
        <div>
          <h4 className="mb-1.5 text-sm font-black tracking-wide text-bark-soft uppercase">Super powers</h4>
          <div className="flex flex-wrap gap-2">
            {powers.map((p) => (
              <span key={p.key} className="rounded-2xl bg-sun/30 px-3 py-1.5 text-sm">
                <b className="font-display font-extrabold">{p.label}</b> · {p.kid}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        {MAIN.map((m) => {
          const lv = level(m.key, v[m.key]);
          if (lv < 0) return null;
          return (
            <div key={m.key} className="rounded-2xl bg-white p-2.5 ring-2 ring-cream-dark">
              <div className="flex items-center justify-between">
                <span className="font-display font-extrabold">{m.label}</span>
                <span className="flex gap-0.5" aria-label={LEVEL_WORD[lv]}>
                  {[1, 2, 3].map((i) => (
                    <span key={i} className="size-3 rounded-full" style={{ background: i <= lv ? m.color : '#f0e4d2' }} />
                  ))}
                </span>
              </div>
              <div className="text-xs text-bark-soft">{m.kid}</div>
              <div className="text-xs font-bold">{LEVEL_WORD[lv]}</div>
            </div>
          );
        })}
      </div>

      <button type="button" onClick={() => setGrownUps((g) => !g)} className="self-start text-sm font-bold text-bark-soft underline underline-offset-4">
        {grownUps ? 'Hide grown-up details' : 'For grown-ups: numbers & sources'}
      </button>

      {grownUps && (
        <div className="rounded-2xl bg-white p-3 text-sm ring-2 ring-cream-dark">
          <p className="mb-2 font-semibold">{food.fact}</p>
          <table className="w-full">
            <caption className="mb-1 text-left text-xs text-bark-soft">Per 100 g · Serving: {food.serving.text}</caption>
            <tbody>
              {(Object.entries(v) as [NutrientKey, number][]).map(([k, val]) => (
                <tr key={k} className="border-t border-cream-dark">
                  <td className="py-1">{NUTRIENTS[k]?.label ?? k}</td>
                  <td className="py-1 text-right font-bold">{formatAmount(val, NUTRIENTS[k]?.unit ?? '')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {food.nutrition.note && <p className="mt-2 text-xs text-bark-soft">{food.nutrition.note}</p>}
          <p className="mt-2 text-xs text-bark-soft">
            Source:{' '}
            <a className="underline" href={src?.url} target="_blank" rel="noreferrer">
              {src?.title}
            </a>
            {food.nutrition.source.fdcId ? ` · FDC ID ${food.nutrition.source.fdcId}` : ''} – {food.nutrition.source.description}
          </p>
          {rule && (
            <p className="mt-2 text-xs text-bark-soft">
              Feeding rule for {animal!.species.toLowerCase()}: {rule.why}{' '}
              {rule.sources.map((s) => (
                <a key={s} className="mr-1 underline" href={sources[s]?.url} target="_blank" rel="noreferrer">
                  [{sources[s]?.title}]
                </a>
              ))}
            </p>
          )}
          <p className="mt-2 text-xs italic text-bark-soft">{disclaimer}</p>
        </div>
      )}
    </div>
  );
}
