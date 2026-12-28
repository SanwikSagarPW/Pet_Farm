import { memo } from 'react';
import { getRule } from '../game/content';
import type { Food } from '../game/types';
import { ClassBadge } from './ClassBadge';
import { SelectedBadge } from './Tiles';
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
    <button type="button" onClick={() => onSelect(food.id)} aria-pressed={selected} className={`press tile relative flex flex-col items-center p-1.5 pb-2.5 text-center ${selected ? 'tile-on' : ''}`}>
      <Thumb kind="food" id={food.id} color={food.color} alt={food.name} className="size-22 sm:size-28" />
      <span className="mt-1 text-lg leading-tight font-extrabold">{food.name}</span>
      <span className="absolute top-1.5 right-1.5">
        <ClassBadge cls={rule.class} size="dot" />
      </span>
      {selected && <SelectedBadge />}
    </button>
  );
});
