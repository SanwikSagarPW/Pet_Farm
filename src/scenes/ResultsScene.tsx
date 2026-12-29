import { useEffect, useMemo } from 'react';
import { audio } from '../audio/AudioEngine';
import { Backdrop } from '../components/Backdrop';
import { Button } from '../components/Button';
import { ClassBadge } from '../components/ClassBadge';
import { Fit } from '../components/Fit';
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
    <div className="room h-full">
      <Backdrop home={animal.home} />
      <div className="screen-in mx-auto flex h-full max-w-[90rem] flex-col items-center safe-top safe-bottom wide:flex-row wide:gap-4 wide:px-4">
        <div className="relative min-h-0 w-full max-w-2xl flex-1 wide:h-full wide:max-w-none">
          <PetPreview animal={animal} mood="happy" cheer className="absolute inset-0" />
        </div>
        <Fit share={0.8} grow={440} className="w-full max-w-2xl wide:w-1/2 land:w-[60%]! land:max-w-xl!">
          <div className="flex flex-col gap-3 px-4 short:gap-2 wide:px-0">
            <h1 className="text-center text-3xl leading-tight font-black short:text-2xl [text-shadow:0_3px_0_#2b2358,0_0_14px_#2b2358]">{message}</h1>

            <div className="panel rounded-[1.75rem] px-3 pt-4 pb-3 short:pt-2 short:pb-1.5">
              <StarRow earned={earned} labels={['Fed a pet', 'Good food', 'Smart answer']} />
            </div>

            <div className="panel rounded-[1.75rem] p-4 short:px-3 short:py-2">
              {tried.length > 0 && (
                <ul aria-label="Foods you tried" className="mb-3 flex flex-wrap gap-2 short:mb-2 short:gap-1">
                  {tried.map((a) => {
                    const f = getFood(a.foodId);
                    return (
                      f && (
                        <li key={a.foodId} className="inset flex items-center gap-1.5 rounded-full py-1 pr-1.5 pl-2 short:py-0.5">
                          <Thumb kind="food" id={f.id} alt="" color={f.color} className="size-8" />
                          <span className="font-display font-extrabold">{f.name}</span>
                          <span className="short:hidden"><ClassBadge cls={a.cls} size="sm" /></span>
                          <span className="hidden size-6 place-items-center short:grid"><span className="scale-[0.65]"><ClassBadge cls={a.cls} size="dot" /></span></span>
                        </li>
                      )
                    );
                  })}
                </ul>
              )}
              {facts.length > 0 && (
                <>
                  <h2 className="mb-1 text-lg leading-tight font-black">You learned</h2>
                  <ul className="flex flex-col gap-1.5">
                    {facts.map((f, i) => (
                      <li key={f} className={`flex gap-2 leading-snug font-semibold ${i > 1 ? 'tiny:hidden' : ''}`}>
                        <Icon.Check size={20} className="text-leaf" />
                        {f}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>

            <div className="panel mx-auto flex w-fit justify-center gap-4 rounded-full px-4 py-1.5 text-sm font-bold short:hidden">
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

            <div className="flex flex-col gap-3 pb-1.5 short:gap-2 land:flex-row land:gap-2">
              <Button className="land:flex-1 land:px-3 land:text-lg" onClick={newRoundSamePet} sound="select">
                Feed {animal.name} again
              </Button>
              <Button className="land:flex-1 land:px-3 land:text-lg" size="md" variant="secondary" onClick={choosePet}>
                Choose another pet
              </Button>
            </div>
          </div>
        </Fit>
      </div>
    </div>
  );
}
