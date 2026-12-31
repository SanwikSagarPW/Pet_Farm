import { useAR } from '../ar/arStore';
import { getLevel } from '../game/awards';
import { useGame } from '../game/store';
import type { Animal } from '../game/types';
import { Icon } from './Icons';
import { Meter } from './Tiles';
import { Thumb } from './Thumb';

/** The pet's portrait with the child's level. */
export function PetBadge({ animal }: { animal: Animal }) {
  const { level, part } = getLevel(useGame((s) => s.progress.stars));
  return (
    <div className="flex min-w-0 items-center">
      <div className="z-10 size-15 shrink-0 overflow-hidden rounded-full border-[3px] border-[#6fc0ff] bg-panel-light shadow-pop short:size-12">
        <Thumb kind="pet" id={animal.id} alt={animal.name} color={animal.color} className="size-full" />
      </div>
      <div className="panel -ml-4 w-32 rounded-r-2xl border-l-0 py-1 pr-2.5 pl-6 short:w-28 short:py-0.5">
        <div className="font-display text-base leading-tight font-black">Lv. {level}</div>
        <Meter part={part} color="#ffb52e" label="Next level" className="h-3" />
      </div>
    </div>
  );
}

/** How the pet feels, from what is happening in this round. */
function useMood(): { icon: keyof typeof Icon; word: string; part: number; color: string } {
  const carrying = useAR((s) => !!s.carry);
  const outcome = useGame((s) => s.round.outcome);
  const reactionDone = useGame((s) => s.reactionDone);
  if (carrying) return { icon: 'Star', word: 'Excited', part: 0.75, color: '#ffc53d' };
  if (outcome && !reactionDone) return { icon: 'Cutlery', word: 'Tasting', part: 0.75, color: '#ffc53d' };
  if (outcome?.eaten) return { icon: 'Love', word: 'Happy', part: 1, color: '#79d96f' };
  return { icon: 'Bowl', word: 'Hungry', part: 0.4, color: '#ff9a5c' };
}

export function MoodBar({ className = '' }: { className?: string }) {
  const mood = useMood();
  const MoodIcon = Icon[mood.icon];
  return (
    <div className={`panel flex w-64 items-center gap-2 rounded-full py-1 pr-4 pl-1.5 ${className}`}>
      <span aria-hidden className="grid size-8 place-items-center rounded-full text-cocoa" style={{ background: mood.color }}>
        <MoodIcon size={20} style={{ color: 'currentColor' }} />
      </span>
      <div className="flex-1">
        <div className="flex justify-between font-display text-sm leading-tight font-extrabold">
          <span>Mood</span>
          <span className="text-gold-light">{mood.word}</span>
        </div>
        <Meter part={mood.part} color={mood.color} label={`Mood: ${mood.word}`} className="h-2.5" />
      </div>
    </div>
  );
}
