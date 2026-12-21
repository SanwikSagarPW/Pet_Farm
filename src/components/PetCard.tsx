import type { Animal } from '../game/types';
import { Thumb } from './Thumb';

export function PetCard({ animal, selected, onSelect }: { animal: Animal; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`press flex flex-col items-center rounded-3xl p-1.5 pb-2.5 sm:p-2 sm:pb-3 shadow-soft transition-all ${selected ? 'bg-white ring-4 -translate-y-1.5' : 'bg-white/80'}`}
      style={{ ['--tw-ring-color' as string]: animal.color }}
    >
      <div className="grid w-full place-items-center rounded-3xl" style={{ background: `${animal.color}33` }}>
        <Thumb kind="pet" id={animal.id} color={animal.color} alt={`${animal.name} the ${animal.species}`} className="size-16 sm:size-24 short:size-14" />
      </div>
      <span className="mt-1 text-base font-black sm:text-xl short:mt-0 short:text-base">{animal.name}</span>
      <span className="text-[11px] leading-tight font-semibold text-bark-soft sm:text-xs">{animal.species}</span>
    </button>
  );
}
