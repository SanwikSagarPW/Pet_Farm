import type { Animal } from '../game/types';
import { SelectedBadge } from './Tiles';
import { Thumb } from './Thumb';

export function PetCard({ animal, selected, onSelect }: { animal: Animal; selected: boolean; onSelect: () => void }) {
  return (
    <button type="button" onClick={onSelect} aria-pressed={selected} className={`press tile relative flex flex-col items-center p-1 pb-1.5 ${selected ? 'tile-on' : ''}`}>
      <Thumb kind="pet" id={animal.id} color={animal.color} alt={`${animal.name} the ${animal.species}`} className="size-16 sm:size-20 short:size-12" />
      <span className="text-sm leading-tight font-black sm:text-base">{animal.name}</span>
      {selected && <SelectedBadge />}
    </button>
  );
}
