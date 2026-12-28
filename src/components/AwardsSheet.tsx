import { getAwards, getLevel } from '../game/awards';
import { useGame } from '../game/store';
import { Icon } from './Icons';
import { Sheet } from './Sheet';
import { Meter } from './Tiles';

export function AwardsSheet({ onClose }: { onClose: () => void }) {
  const progress = useGame((s) => s.progress);
  const { level, part } = getLevel(progress.stars);
  return (
    <Sheet title="Awards" onClose={onClose}>
      <div className="inset mb-3 flex items-center gap-3 rounded-3xl p-3">
        <Icon.Star size={44} />
        <div className="flex-1">
          <div className="mb-1 flex justify-between font-display font-black">
            <span>Level {level}</span>
            <span>{progress.stars} stars</span>
          </div>
          <Meter part={part} color="#ffb52e" label="Next level" />
        </div>
      </div>
      <ul className="flex flex-col gap-2">
        {getAwards(progress).map((a) => {
          const done = a.have >= a.goal;
          return (
            <li key={a.id} className={`tile flex items-center gap-3 p-2.5 ${done ? 'tile-on' : ''}`}>
              <span className={`grid size-12 shrink-0 place-items-center rounded-full ${done ? 'bg-gold text-cocoa' : 'inset text-line'}`}>
                <Icon.Trophy size={28} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex justify-between gap-2 font-display leading-tight font-black">
                  <span>{a.title}</span>
                  <span>{done ? 'Done!' : `${a.have}/${a.goal}`}</span>
                </div>
                <p className="mb-1 text-sm text-mist">{a.text}</p>
                <Meter part={a.have / a.goal} color={done ? '#ffb52e' : '#79d96f'} label={a.title} className="h-2.5" />
              </div>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
