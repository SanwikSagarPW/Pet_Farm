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
  /** Picture and text size in px. */
  thumb: number;
  font: number;
}

export const FoodCard = memo(function FoodCard({ food, animalId, selected, onSelect, thumb, font }: Props) {
  const rule = getRule(animalId, food.id);
  return (
    <button type="button" onClick={() => onSelect(food.id)} aria-pressed={selected} className={`press tile relative flex min-w-0 flex-col items-center justify-center text-center ${selected ? 'tile-on' : ''}`}>
      <Thumb kind="food" id={food.id} color={food.color} alt={food.name} className="shrink-0" style={{ width: thumb, height: thumb }} />
      <span className="font-extrabold" style={{ fontSize: font, lineHeight: 1.1 }}>
        {food.name}
      </span>
      <span className="absolute top-0.5 right-0.5 origin-top-right" style={{ transform: `scale(${Math.min(1, Math.max(0.5, thumb / 95))})` }}>
        <ClassBadge cls={rule.class} size="dot" />
      </span>
      {selected && <SelectedBadge />}
    </button>
  );
});
