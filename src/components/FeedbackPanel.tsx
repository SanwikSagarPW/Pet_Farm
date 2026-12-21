import { useEffect } from 'react';
import { audio } from '../audio/AudioEngine';
import { classInfo } from '../game/content';
import type { FeedOutcome } from '../game/FeedingSystem';
import { Button } from './Button';
import { ClassBadge } from './ClassBadge';
import { Thumb } from './Thumb';

/** Gentle feedback after feeding. Unsafe food gets a calm warning – never anything scary. */
export function FeedbackPanel({ outcome, onNext }: { outcome: FeedOutcome; onNext: () => void }) {
  useEffect(() => {
    audio.play(outcome.tone === 'warning' ? 'warning' : outcome.tone === 'great' ? 'correct' : 'star');
    if (outcome.tone === 'great') setTimeout(() => audio.play('giggle'), 220);
  }, [outcome]);

  const color = classInfo[outcome.cls].color;
  return (
    <div data-ui className="pointer-events-auto sheet-in max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-[2rem] bg-white p-5 pb-6 shadow-soft safe-bottom sm:rounded-[2rem]" role="dialog" aria-live="polite">
      <div className="flex items-center gap-3">
        <div className="grid size-20 shrink-0 place-items-center rounded-3xl" style={{ background: `${color}33` }}>
          <Thumb kind="food" id={outcome.food.id} color={outcome.food.color} alt={outcome.food.name} className={`size-16 ${outcome.tone === 'warning' ? 'wiggle' : ''}`} />
        </div>
        <div className="flex-1">
          <h2 className="text-2xl leading-tight font-black" style={{ color }}>
            {outcome.title}
          </h2>
          <ClassBadge cls={outcome.cls} />
        </div>
      </div>
      <p className="mt-3 rounded-3xl bg-cream p-3 text-lg leading-snug font-semibold">
        <span className="font-display font-black">{outcome.animal.name}:</span> “{outcome.rule.say}”
      </p>
      <p className="mt-2 text-sm text-bark-soft">{outcome.rule.why}</p>
      <Button className="mt-4 w-full" variant={outcome.eaten ? 'primary' : 'coral'} onClick={onNext}>
        {outcome.eaten ? 'Next' : 'Try another food'}
      </Button>
    </div>
  );
}
