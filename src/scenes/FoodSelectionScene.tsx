import { useCallback, useEffect, useState } from 'react';
import { vision } from '../ar/vision';
import { audio } from '../audio/AudioEngine';
import { Backdrop } from '../components/Backdrop';
import { Button, IconButton } from '../components/Button';
import { ClassBadge } from '../components/ClassBadge';
import { BottomPanel } from '../components/Fit';
import { FoodGrid } from '../components/FoodGrid';
import { Icon } from '../components/Icons';
import { NutritionPanel } from '../components/NutritionPanel';
import { Thumb } from '../components/Thumb';
import { getAnimal, getFood, getRule } from '../game/content';
import { useGame } from '../game/store';

export function FoodSelectionScene() {
  const animal = getAnimal(useGame((s) => s.animalId) ?? '');
  const foodId = useGame((s) => s.foodId);
  const selectFood = useGame((s) => s.selectFood);
  const go = useGame((s) => s.go);
  const food = foodId ? getFood(foodId) : undefined;
  const [more, setMore] = useState(false);

  const onSelect = useCallback(
    (id: string) => {
      audio.play('select');
      setMore(false);
      selectFood(id);
    },
    [selectFood],
  );

  // Hands are needed on the next screen: load them while the child is choosing.
  useEffect(() => {
    const t = setTimeout(() => vision.prewarm(), 500);
    return () => clearTimeout(t);
  }, []);

  if (!animal) return null;
  const tip = animal.dietTip;

  return (
    <div className="room flex h-full flex-col safe-top">
      <Backdrop home={animal.home} dim />
      <header className="mx-auto flex w-full max-w-6xl items-center gap-3 px-4 pb-3 short:pb-2">
        <IconButton label="Back to pets" onClick={() => go('pets')}>
          <Icon.Back />
        </IconButton>
        <div className="panel flex min-w-0 flex-1 items-center gap-2 rounded-3xl p-1 pr-3">
          <Thumb kind="pet" id={animal.id} alt={animal.name} className="size-12" color={animal.color} />
          <div className="min-w-0 flex-1">
            <div className="font-display text-lg leading-tight font-black">{animal.name}’s food</div>
            <div className="truncate text-sm text-mist">{tip}</div>
          </div>
        </div>
        <div className="hidden land:block">
          <Button size="md" onClick={() => go('feeding')}>
            Go to {animal.name}
          </Button>
        </div>
      </header>

      <div className="screen-in mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col px-3 safe-bottom">
        <h2 className="mb-2 px-1 text-2xl font-black short:text-xl land:hidden">What will {animal.name} eat?</h2>
        <FoodGrid animalId={animal.id} selectedId={foodId} onSelect={onSelect} />
        <div className="mx-auto mt-4 w-full max-w-lg pb-1 short:mt-3 land:hidden">
          <Button className="w-full" onClick={() => go('feeding')}>
            Go to {animal.name}
          </Button>
        </div>
      </div>

      {food && (
        <div className="pointer-events-none fixed inset-0 z-20 flex flex-col items-center justify-end">
          <BottomPanel key={food.id} role="dialog" aria-label={food.name}>
            <div className="flex items-center gap-3">
              <div className="tile tile-on shrink-0">
                <Thumb kind="food" id={food.id} alt={food.name} className={more ? 'size-14' : 'size-20 short:size-14'} color={food.color} />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className={`leading-tight font-black ${more ? 'text-2xl' : 'text-3xl short:text-2xl'}`}>{food.name}</h3>
                <ClassBadge cls={getRule(animal.id, food.id).class} />
              </div>
              <IconButton label="Close" onClick={() => selectFood(undefined)}>
                <Icon.Close />
              </IconButton>
            </div>
            <div className="py-3 land:py-2">{more ? <NutritionPanel food={food} animal={animal} /> : <p className="text-xl leading-snug font-semibold">{food.kidFact}</p>}</div>
            <div className="flex gap-3">
              <Button className="min-w-[6rem] short:min-w-0 short:px-4" variant="secondary" size="md" sound="tap" onClick={() => setMore((m) => !m)}>
                {more ? 'Less' : 'More'}
              </Button>
              <Button className="min-w-0 flex-1 px-3" sound="select" onClick={() => go('feeding')}>
                Feed {animal.name}!
              </Button>
            </div>
          </BottomPanel>
        </div>
      )}
    </div>
  );
}
