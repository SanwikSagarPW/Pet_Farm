import { useEffect } from 'react';
import { audio } from '../audio/AudioEngine';
import { Icon } from './Icons';

/** The three stars of a round: the middle one is bigger and higher, like on a podium. */
export function StarRow({ earned, labels }: { earned: boolean[]; labels: string[] }) {
  useEffect(() => {
    const timers = earned.map((on, i) => (on ? setTimeout(() => audio.play('star'), 350 + i * 380) : undefined));
    return () => timers.forEach((t) => t && clearTimeout(t));
  }, [earned]);
  return (
    <ul className="flex items-end justify-center">
      {earned.map((on, i) => (
        <li key={i} className={`flex max-w-32 min-w-0 flex-1 flex-col items-center text-center ${i === 1 ? '-translate-y-2 short:-translate-y-1' : ''}`}>
          <div className="star-pop" style={{ animationDelay: `${350 + i * 380}ms` }}>
            <div className={on ? 'star-glow' : ''}>
              <Icon.Star size={i === 1 ? 104 : 80} filled={on} style={on ? { color: '#ffc93c' } : { color: '#5b548f' }} className={i === 1 ? 'short:size-17! tiny:size-13!' : 'short:size-13! tiny:size-10!'} />
            </div>
          </div>
          <span className={`-mt-1 text-sm leading-tight font-extrabold short:text-xs ${on ? 'text-gold-light' : 'text-mist'}`}>{labels[i]}</span>
        </li>
      ))}
    </ul>
  );
}
