import { useEffect, useMemo } from 'react';
import { audio } from '../audio/AudioEngine';
import { Backdrop } from '../components/Backdrop';
import { Button } from '../components/Button';
import { ClassBadge } from '../components/ClassBadge';
import { Icon } from '../components/Icons';
import { StarRow } from '../components/StarRow';
import { Thumb } from '../components/Thumb';
import { animals, foods, getAnimal, getFood, getRule } from '../game/content';
import { countStars } from '../game/LearningSystem';
import { useGame } from '../game/store';
import { PetPreview } from '../three/PetPreview';

const MESSAGES = ['Good try! Let’s learn more together.', 'Nice job!', 'Great job!', 'Amazing! You’re a super pet carer!'];

export function ResultsScene() {
  const animal = getAnimal(useGame((s) => s.animalId) ?? '');
  const round = useGame((s) => s.round);
  const progress = useGame((s) => s.progress);
  const { newRoundSamePet, choosePet } = useGame.getState();

  const stars = countStars(round.stars);
  const earned = useMemo(() => [round.stars.completed, round.stars.goodChoice, round.stars.quizCorrect], [round.stars]);
  const message = MESSAGES[stars];

  const facts = useMemo(() => {
    const list: string[] = [];
    if (round.eaten) list.push(round.eaten.rule.why);
    for (const a of round.attempts) if (a.cls === 'UNSAFE' && animal) list.push(getRule(animal.id, a.foodId).why);
    if (round.question) list.push(round.question.explain);
    return [...new Set(list)].slice(0, 3);
  }, [round, animal]);

  useEffect(() => {
    audio.play('reward');
    if (stars >= 2) setTimeout(() => audio.play('cheer'), 500);
  }, [message, stars]);

  if (!animal) return null;
  const tried = [...new Map(round.attempts.map((a) => [a.foodId, a])).values()];

  return (
    <div className="room h-full"><Backdrop home={animal.home} /><div className="screen-in no-scrollbar flex h-full flex-col overflow-y-auto safe-top safe-bottom">
      <div className="relative mx-auto h-[30vh] min-h-44 w-full max-w-md shrink-0">
        <PetPreview animal={animal} mood="happy" cheer className="absolute inset-0" />
      </div>
      <div className="mx-auto w-full max-w-md px-4">
        <div className="flex items-center justify-center gap-2">
          <h1 className="text-center text-3xl leading-tight font-black [text-shadow:0_3px_0_#2b2358,0_0_14px_#2b2358]">{message}</h1>
        </div>

        <div className="mt-3 panel rounded-[1.75rem] p-4">
          <StarRow earned={earned} labels={['Fed a pet', 'Good food', 'Smart answer']} />
        </div>

        {tried.length > 0 && (
          <section className="mt-3 panel rounded-[1.75rem] p-4">
            <h2 className="mb-2 text-lg font-black">Foods you tried</h2>
            <ul className="flex flex-col gap-2">
              {tried.map((a) => {
                const f = getFood(a.foodId);
                return (
                  f && (
                    <li key={a.foodId} className="flex items-center gap-3">
                      <Thumb kind="food" id={f.id} alt="" color={f.color} className="size-11" />
                      <span className="flex-1 font-display text-lg font-extrabold">{f.name}</span>
                      <ClassBadge cls={a.cls} size="sm" />
                    </li>
                  )
                );
              })}
            </ul>
          </section>
        )}

        {facts.length > 0 && (
          <section className="mt-3 panel rounded-[1.75rem] p-4">
            <h2 className="mb-2 text-lg font-black">You learned</h2>
            <ul className="flex flex-col gap-2">
              {facts.map((f) => (
                <li key={f} className="flex gap-2 text-base font-semibold">
                  <span className="mt-0.5 text-leaf">
                    <Icon.Check size={20} />
                  </span>
                  {f}
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="panel mx-auto mt-3 flex w-fit justify-center gap-4 rounded-full px-4 py-1.5 text-sm font-bold">
          <span className="flex items-center gap-1">
            <Icon.Star size={18} /> {progress.stars} total
          </span>
          <span>
            {progress.foods.length}/{foods.length} foods
          </span>
          <span>
            {progress.animals.length}/{animals.length} pets
          </span>
        </div>

        <div className="mt-4 flex flex-col gap-3 pb-4">
          <Button onClick={newRoundSamePet} sound="select">
            Feed {animal.name} again
          </Button>
          <Button variant="secondary" onClick={choosePet}>
            Choose another pet
          </Button>
        </div>
      </div>
    </div></div>
  );
}
