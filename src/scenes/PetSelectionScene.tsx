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
    <div className="screen-in flex h-full flex-col bg-cream safe-top safe-bottom">
      <header className="flex items-center justify-between px-4">
        <div className="flex items-center gap-1.5 rounded-full bg-white/80 px-3 py-1.5 font-display font-black shadow-pop" aria-label={`${stars} stars`}>
          <Icon.Star size={22} /> {stars}
        </div>
        <h1 className="hidden text-center text-3xl leading-none font-black tracking-tight land:block">
          <span className="text-leaf-dark">Feed</span> <span className="text-coral">&amp;</span> <span className="text-sky">Learn</span>
        </h1>
        <IconButton label="Settings" onClick={() => openSettings(true)}>
          <Icon.Gear />
        </IconButton>
      </header>

      <div className="pet-layout mx-auto w-full max-w-lg land:max-w-4xl">
        <div className="pet-info px-3">
          <h1 className="mt-1 text-center text-4xl leading-none font-black tracking-tight short:text-3xl sm:text-5xl land:hidden">
            <span className="text-leaf-dark">Feed</span> <span className="text-coral">&amp;</span> <span className="text-sky">Learn</span>
          </h1>
          {animal && (
            <div className="pop-in mx-auto mt-3 max-w-[95%] rounded-[2rem] bg-white px-5 py-2.5 text-center shadow-soft short:mt-2 short:py-2" key={animal.id}>
              <p className="text-lg font-bold short:text-base">{animal.intro}</p>
            </div>
          )}
        </div>

        <div className="pet-stage relative h-full min-h-0 w-full">
          {animal ? (
            <PetPreview animal={animal} mood="select" className="absolute inset-0" />
          ) : (
            <div className="grid h-full place-items-center px-6 text-center">
              <div className="bob flex items-center gap-2 rounded-3xl bg-white px-5 py-3 shadow-soft">
                <p className="text-xl font-extrabold">Pick a pet to feed!</p>
              </div>
            </div>
          )}
        </div>

        <div className="pet-cards grid w-full grid-cols-4 gap-2 px-3 sm:gap-3">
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

        <div className="pet-btn mt-4 w-full px-4 short:mt-3">
          <Button className="w-full" disabled={!animal} sound="select" onClick={() => go('foods')}>
            {animal ? `Feed ${animal.name}!` : 'Choose a pet'}
          </Button>
        </div>
      </div>
    </div>
  );
}
