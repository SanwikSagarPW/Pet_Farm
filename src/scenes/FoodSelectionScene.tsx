import { useCallback, useEffect, useState } from 'react';
import { vision } from '../ar/vision';
import { audio } from '../audio/AudioEngine';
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
    <div className="screen-in flex h-full flex-col bg-cream safe-top">
      <header className="flex items-center gap-3 px-4 pb-3">
        <IconButton label="Back to pets" onClick={() => go('pets')}>
          <Icon.Back />
        </IconButton>
        <div className="flex flex-1 items-center gap-2 rounded-3xl bg-white p-1.5 pr-3 shadow-pop">
          <Thumb kind="pet" id={animal.id} alt={animal.name} className="size-12 rounded-3xl" color={animal.color} />
          <div className="min-w-0 flex-1">
            <div className="font-display text-lg leading-tight font-black">{animal.name}’s food</div>
            <div className="truncate text-sm text-bark-soft">{tip}</div>
          </div>
        </div>
      </header>

      <div className={`no-scrollbar smooth-scroll flex-1 overflow-y-auto px-4 ${food ? 'pb-[46vh]' : 'pb-28'}`}>
        <h2 className="mb-3 text-2xl font-black">What will {animal.name} eat?</h2>
        <div className="mx-auto grid max-w-5xl grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6 land:grid-cols-5">
          {foods.map((f) => (
            <FoodCard key={f.id} food={f} animalId={animal.id} selected={f.id === foodId} onSelect={onSelect} />
          ))}
        </div>
      </div>

      {food ? (
        <section key={food.id} className="sheet-in fixed inset-x-0 bottom-0 z-20 mx-auto flex max-h-[62dvh] max-w-lg flex-col overflow-y-auto rounded-t-[2.5rem] land:max-h-[92dvh] bg-white shadow-[0_-10px_40px_rgba(81,70,61,0.18)]">
          <div className="flex items-center gap-3 px-5 pt-5">
            <Thumb kind="food" id={food.id} alt={food.name} className="size-20" color={food.color} />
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
          <Button className="w-full" variant="secondary" onClick={() => go('feeding')}>
            Go to {animal.name}
          </Button>
        </div>
      )}
    </div>
  );
}
