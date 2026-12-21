import { memo } from 'react';
import { getRule } from '../game/content';
import type { Food } from '../game/types';
import { ClassBadge } from './ClassBadge';
import { Thumb } from './Thumb';

interface Props {
  food: Food;
  animalId: string;
  selected: boolean;
  onSelect: (id: string) => void;
}

export const FoodCard = memo(function FoodCard({ food, animalId, selected, onSelect }: Props) {
  const rule = getRule(animalId, food.id);
  return (
    <button
      type="button"
      onClick={() => onSelect(food.id)}
      aria-pressed={selected}
      className={`press relative flex flex-col items-center rounded-3xl bg-white p-2 pb-3 text-center shadow-soft outline-none ${
        selected ? 'ring-4 ring-leaf -translate-y-1' : 'ring-0'
      }`}
    >
      <Thumb kind="food" id={food.id} color={food.color} alt={food.name} className="size-20 sm:size-24" />
      <span className="mt-1 text-lg leading-tight font-extrabold">{food.name}</span>
      <span className="mb-1.5 text-xs font-semibold text-bark-soft">{food.category}</span>
      <ClassBadge cls={rule.class} size="sm" />
    </button>
  );
});
