import { useCallback, useEffect, useState } from 'react';
import { vision } from '../ar/vision';
import { audio } from '../audio/AudioEngine';
import { Backdrop } from '../components/Backdrop';
import { Button, IconButton } from '../components/Button';
import { ClassBadge } from '../components/ClassBadge';
import { FoodCard } from '../components/FoodCard';
import { Icon } from '../components/Icons';
import { NutritionPanel } from '../components/NutritionPanel';
import { Thumb } from '../components/Thumb';
import { foods, getAnimal, getFood, getRule } from '../game/content';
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
      <header className="mx-auto flex w-full max-w-5xl items-center gap-3 px-4 pb-3">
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
      </header>

      <div className={`screen-in no-scrollbar smooth-scroll flex-1 overflow-y-auto px-4 ${food ? 'pb-[46vh]' : 'pb-28'}`}>
        <h2 className="mx-auto mb-3 max-w-5xl text-2xl font-black">What will {animal.name} eat?</h2>
        <div className="mx-auto grid max-w-5xl grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6 land:grid-cols-5">
          {foods.map((f) => (
            <FoodCard key={f.id} food={f} animalId={animal.id} selected={f.id === foodId} onSelect={onSelect} />
          ))}
        </div>
      </div>

      {food ? (
        <section key={food.id} className="panel sheet-in no-scrollbar fixed inset-x-0 bottom-0 z-20 mx-auto flex max-h-[62dvh] max-w-lg flex-col overflow-y-auto rounded-t-[2rem] land:max-h-[92dvh]">
          <div className="flex items-center gap-3 px-5 pt-5">
            <div className="tile tile-on shrink-0">
              <Thumb kind="food" id={food.id} alt={food.name} className="size-20" color={food.color} />
            </div>
            <div className="flex-1">
              <h3 className="text-3xl leading-tight font-black">{food.name}</h3>
              <ClassBadge cls={getRule(animal.id, food.id).class} />
            </div>
            <IconButton label="Close" onClick={() => selectFood(undefined)}>
              <Icon.Close />
            </IconButton>
          </div>
          <p className="px-5 pt-3 text-xl leading-snug font-semibold">{food.kidFact}</p>
          {more && (
            <div className="no-scrollbar mt-2 overflow-y-auto px-5 py-2">
              <NutritionPanel food={food} animal={animal} />
            </div>
          )}
          <div className="flex gap-3 px-5 pt-3 safe-bottom">
            <Button className="min-w-[6rem] short:min-w-0" variant="secondary" size="md" sound="tap" onClick={() => setMore((m) => !m)}>
              {more ? 'Less' : 'More'}
            </Button>
            <Button className="flex-1" sound="select" onClick={() => go('feeding')}>
              Feed {animal.name}!
            </Button>
          </div>
        </section>
      ) : (
        <div className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-lg px-4 safe-bottom">
          <Button className="w-full" onClick={() => go('feeding')}>
            Go to {animal.name}
          </Button>
        </div>
      )}
    </div>
  );
}
