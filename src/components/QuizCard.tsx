import { useEffect } from 'react';
import { audio } from '../audio/AudioEngine';
import type { Question } from '../game/types';
import { Button } from './Button';
import { BottomPanel } from './Fit';
import { Icon } from './Icons';
import { Thumb } from './Thumb';

const LETTERS = ['A', 'B', 'C', 'D'];

export function QuizCard({ question, answer, onAnswer, onDone }: { question: Question; answer?: number; onAnswer: (i: number) => void; onDone: () => void }) {
  const answered = answer !== undefined;
  const correct = answered && answer === question.answer;

  useEffect(() => {
    if (!answered) return;
    audio.play(correct ? 'correct' : 'wrong');
  }, [answered, correct, question.explain]);

  return (
    <BottomPanel data-ui role="dialog" className="quiz-layout">
      <div>
        <div className="mb-1 flex items-center gap-2 text-sm font-black text-sky uppercase">
          <Icon.Star size={18} /> Quick question
        </div>
        <h2 className="text-2xl leading-tight font-black">{question.question}</h2>
      </div>
      <div className="quiz-options flex flex-col gap-2.5 short:gap-2">
        {question.options.map((o, i) => {
          const isRight = i === question.answer;
          const picked = answer === i;
          const style = !answered ? 'tile' : isRight ? 'tile border-leaf! bg-none! bg-[#2f8a52]!' : picked ? 'tile border-coral! bg-none! bg-[#a8434a]!' : 'tile opacity-60';
          return (
            <button
              key={i}
              type="button"
              disabled={answered}
              onClick={() => {
                audio.play('tap');
                onAnswer(i);
              }}
              className={`press flex min-h-16 items-center short:min-h-14 gap-3 px-4 text-left text-xl font-extrabold ${style} ${picked && !isRight ? 'wiggle' : ''}`}
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-gold font-display text-base text-cocoa">{LETTERS[i]}</span>
              {o.foodId && <Thumb kind="food" id={o.foodId} alt="" className="size-12" />}
              <span className="flex-1 font-display">{o.text}</span>
              {answered && isRight && <Icon.Check size={28} />}
            </button>
          );
        })}
      </div>
      {answered && (
        <div className="pop-in">
          <p className="rounded-3xl bg-gold/20 p-3 text-lg font-semibold">
            <b className="font-display font-black">{correct ? 'Yes! Well done! ' : 'Good try! '}</b>
            {question.explain}
          </p>
          <Button className="mt-4 w-full short:mt-3" sound="reward" onClick={onDone} icon={<Icon.Star size={26} style={{ color: '#fff' }} />}>
            See my stars
          </Button>
        </div>
      )}
    </BottomPanel>
  );
}
