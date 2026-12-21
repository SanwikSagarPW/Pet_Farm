import { Button } from '../components/Button';
import { Icon } from '../components/Icons';
import { IconButton } from '../components/Button';
import { PetCard } from '../components/PetCard';
import { animals, getAnimal } from '../game/content';
import { useGame } from '../game/store';
import { PetPreview } from '../three/PetPreview';

export function PetSelectionScene() {
  const animalId = useGame((s) => s.animalId);
  const selectAnimal = useGame((s) => s.selectAnimal);
  const go = useGame((s) => s.go);
  const stars = useGame((s) => s.progress.stars);
  const openSettings = useGame((s) => s.openSettings);
  const animal = animalId ? getAnimal(animalId) : undefined;

  return (
    <div className="screen-in flex h-full flex-col sky-bg safe-top safe-bottom">
      <header className="flex items-center justify-between px-4">
        <div className="flex items-center gap-1.5 rounded-full bg-white/80 px-3 py-1.5 font-display font-black shadow-pop" aria-label={`${stars} stars`}>
          <Icon.Star size={22} /> {stars}
        </div>
        <IconButton label="Settings" onClick={() => openSettings(true)}>
          <Icon.Gear />
        </IconButton>
      </header>

      <h1 className="mt-1 text-center text-4xl leading-none font-black tracking-tight sm:text-5xl">
        <span className="text-leaf-dark">Feed</span> <span className="text-coral">&amp;</span> <span className="text-sky">Learn</span>
      </h1>

      <div className="relative mx-auto w-full max-w-lg flex-1 min-h-48">
        {animal ? (
          <>
            <PetPreview animal={animal} mood="select" className="absolute inset-0" />
            <div className="pop-in absolute top-2 left-1/2 flex max-w-[90%] -translate-x-1/2 items-center gap-2 rounded-3xl bg-white px-4 py-2 shadow-soft" key={animal.id}>
              <p className="text-lg font-bold">{animal.intro}</p>
            </div>
          </>
        ) : (
          <div className="grid h-full place-items-center px-6 text-center">
            <div className="bob flex items-center gap-2 rounded-3xl bg-white px-5 py-3 shadow-soft">
              <p className="text-xl font-extrabold">Pick a pet to feed!</p>
            </div>
          </div>
        )}
      </div>

      <div className="mx-auto grid w-full max-w-lg grid-cols-4 gap-2 px-3 sm:gap-3">
        {animals.map((a) => (
          <PetCard
            key={a.id}
            animal={a}
            selected={a.id === animalId}
            onSelect={() => {
              selectAnimal(a.id);
            }}
          />
        ))}
      </div>

      <div className="mx-auto mt-4 w-full max-w-lg px-4">
        <Button className="w-full" disabled={!animal} sound="select" onClick={() => go('foods')}>
          {animal ? `Feed ${animal.name}!` : 'Choose a pet'}
        </Button>
      </div>
    </div>
  );
}
