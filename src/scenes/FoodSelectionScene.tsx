import { useCallback } from 'react';
import { audio } from '../audio/AudioEngine';
import { Button, IconButton } from '../components/Button';
import { FoodCard } from '../components/FoodCard';
import { Icon } from '../components/Icons';
import { NutritionPanel } from '../components/NutritionPanel';
import { Thumb } from '../components/Thumb';
import { foods, getAnimal, getFood } from '../game/content';
import { useGame } from '../game/store';

export function FoodSelectionScene() {
  const animal = getAnimal(useGame((s) => s.animalId) ?? '');
  const foodId = useGame((s) => s.foodId);
  const selectFood = useGame((s) => s.selectFood);
  const go = useGame((s) => s.go);
  const food = foodId ? getFood(foodId) : undefined;

  const onSelect = useCallback(
    (id: string) => {
      audio.play('select');
      selectFood(id);
    },
    [selectFood],
  );

  if (!animal) return null;
  const tip = `${animal.dietTip}`;

  return (
    <div className="screen-in flex h-full flex-col bg-cream safe-top">
      <header className="flex items-center gap-3 px-4 pb-3">
        <IconButton label="Back to pets" onClick={() => go('pets')}>
          <Icon.Back />
        </IconButton>
        <div className="flex flex-1 items-center gap-2 rounded-3xl bg-white p-1.5 pr-3 shadow-pop">
          <Thumb kind="pet" id={animal.id} alt={animal.name} className="size-12 rounded-2xl" color={animal.color} />
          <div className="min-w-0 flex-1">
            <div className="font-display text-lg leading-tight font-black">{animal.name}’s food</div>
            <div className="truncate text-sm text-bark-soft">{tip}</div>
          </div>
        </div>
      </header>

      <div className={`no-scrollbar flex-1 overflow-y-auto px-4 ${food ? 'pb-[52vh]' : 'pb-28'}`}>
        <h2 className="mb-3 text-xl font-black">Tap a food to learn about it</h2>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
          {foods.map((f) => (
            <FoodCard key={f.id} food={f} animalId={animal.id} selected={f.id === foodId} onSelect={onSelect} />
          ))}
        </div>
      </div>

      {food ? (
        <section key={food.id} className="sheet-in fixed inset-x-0 bottom-0 z-20 mx-auto flex max-h-[50vh] max-w-lg flex-col rounded-t-[2rem] bg-white shadow-[0_-8px_30px_rgba(81,70,61,0.15)]">
          <div className="flex items-center gap-3 px-5 pt-4">
            <Thumb kind="food" id={food.id} alt={food.name} className="size-14" color={food.color} />
            <div className="flex-1">
              <h3 className="text-2xl leading-tight font-black">{food.name}</h3>
              <span className="text-sm font-semibold text-bark-soft">{food.category}</span>
            </div>
            <IconButton label="Close" onClick={() => selectFood(undefined)}>
              <Icon.Close />
            </IconButton>
          </div>
          <div className="no-scrollbar overflow-y-auto px-5 py-3">
            <NutritionPanel food={food} animal={animal} />
          </div>
          <div className="px-5 pt-1 safe-bottom">
            <Button className="w-full" sound="select" onClick={() => go('feeding')}>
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
