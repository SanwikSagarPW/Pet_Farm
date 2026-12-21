import { useEffect } from 'react';
import { audio } from '../audio/AudioEngine';
import { Icon } from './Icons';

export function StarRow({ earned, labels }: { earned: boolean[]; labels: string[] }) {
  useEffect(() => {
    const timers = earned.map((on, i) => (on ? setTimeout(() => audio.play('star'), 350 + i * 380) : undefined));
    return () => timers.forEach((t) => t && clearTimeout(t));
  }, [earned]);
  return (
    <div className="flex justify-center gap-3">
      {earned.map((on, i) => (
        <div key={i} className="flex w-24 flex-col items-center text-center">
          <div className="star-pop" style={{ animationDelay: `${350 + i * 380}ms` }}>
            <Icon.Star size={64} filled={on} className={on ? '' : 'text-cream-dark'} />
          </div>
          <span className={`mt-1 text-xs font-bold ${on ? '' : 'text-bark-soft'}`}>{labels[i]}</span>
        </div>
      ))}
    </div>
  );
}
