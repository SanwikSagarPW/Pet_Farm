import { lazy, Suspense, useState } from 'react';
import { AwardsSheet } from '../components/AwardsSheet';
import { Backdrop } from '../components/Backdrop';
import { Button, IconButton } from '../components/Button';
import { Icon } from '../components/Icons';
import { LoadingScreen } from '../components/LoadingScreen';
import { Logo } from '../components/Logo';
import { PetCard } from '../components/PetCard';
import { Counter } from '../components/Tiles';
import { audio } from '../audio/AudioEngine';
import { animals, foods, getAnimal } from '../game/content';
import { useGame } from '../game/store';
import { PetPreview } from '../three/PetPreview';

const TutorialScene = lazy(() => import('./TutorialScene').then((m) => ({ default: m.TutorialScene })));

export function PetSelectionScene() {
  const animalId = useGame((s) => s.animalId);
  const selectAnimal = useGame((s) => s.selectAnimal);
  const go = useGame((s) => s.go);
  const stars = useGame((s) => s.progress.stars);
  const found = useGame((s) => s.progress.foods.length);
  const settingsOpen = useGame((s) => s.settingsOpen);
  const openSettings = useGame((s) => s.openSettings);
  const setSettings = useGame((s) => s.setSettings);
  const [awardsOpen, setAwardsOpen] = useState(false);
  // Opens by itself for new players only, not for children who already finished a game.
  const [helpOpen, setHelpOpen] = useState(() => {
    const { settings, progress } = useGame.getState();
    return !settings.tutorialSeen && !progress.challenges;
  });
  // A pet is always on show, but it only counts as picked (and starts the big downloads) once the child does something.
  const animal = getAnimal(animalId ?? '') ?? animals[0];

  const step = (by: number) => selectAnimal(animals[(animals.indexOf(animal) + by + animals.length) % animals.length].id);

  if (helpOpen)
    return (
      <Suspense fallback={<LoadingScreen />}>
        <TutorialScene
          animal={animal}
          onDone={() => {
            setSettings({ tutorialSeen: true });
            setHelpOpen(false);
          }}
        />
      </Suspense>
    );

  const tabs = [
    { label: 'Home', icon: Icon.Home, active: !awardsOpen && !settingsOpen, open: () => undefined },
    { label: 'Help', icon: Icon.Help, active: false, open: () => setHelpOpen(true) },
    { label: 'Awards', icon: Icon.Trophy, active: awardsOpen, open: () => setAwardsOpen(true) },
    { label: 'Settings', icon: Icon.Gear, active: settingsOpen, open: () => openSettings(true) },
  ];

  return (
    <div className="room h-full">
      <Backdrop home={animal.home} />
      <div className="screen-in flex h-full flex-col safe-top safe-bottom">
        <header className="mx-auto flex w-full max-w-4xl items-center justify-between px-4 side:max-w-none land:justify-start land:gap-2">
          <Counter icon={<Icon.Star size={26} />} label={`${stars} stars`}>
            {stars}
          </Counter>
          <Counter icon={<Icon.Cutlery size={22} className="ml-1 text-sky" />} label={`${found} of ${foods.length} foods found`}>
            {found}/{foods.length}
          </Counter>
        </header>

        <div className="pet-layout mx-auto w-full max-w-lg side:max-w-5xl">
          <div className="pet-info px-3 text-center side:self-end side:pb-5 land:pb-3">
            <Logo className="mx-auto -mt-2 h-34 short:-mt-6 short:h-17 side:mt-0 side:mb-3 side:h-36 land:hidden" />
            <div className="panel pop-in mx-auto mt-1 w-fit max-w-full rounded-2xl px-5 py-1.5" key={animal.id}>
              <div className="flex items-center justify-center gap-2.5">
                <h2 className="text-2xl leading-tight font-black short:text-xl">{animal.name}</h2>
                <span className="inset flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-sm font-bold">
                  <span className="size-3 rounded-full" style={{ background: animal.color }} />
                  {animal.species}
                </span>
              </div>
              <p className="text-sm font-semibold text-mist tiny:hidden">{animal.intro}</p>
            </div>
          </div>

          <div className="pet-stage relative h-full min-h-0 w-full">
            <PetPreview animal={animal} mood="select" className="absolute inset-0" />
            <IconButton label="Previous pet" className="absolute! top-1/2 left-3 -translate-y-1/2" onClick={() => step(-1)}>
              <Icon.Back />
            </IconButton>
            <IconButton label="Next pet" className="absolute! top-1/2 right-3 -translate-y-1/2" onClick={() => step(1)}>
              <Icon.Back style={{ transform: 'scaleX(-1)' }} />
            </IconButton>
          </div>

          <div className="pet-cards mx-auto grid w-full max-w-md grid-cols-4 gap-2.5 px-4">
            {animals.map((a) => (
              <PetCard key={a.id} animal={a} selected={a.id === animal.id} onSelect={() => selectAnimal(a.id)} />
            ))}
          </div>

          <div className="pet-btn mt-4 w-full px-4 text-center short:mt-2.5">
            <Button
              className="w-full max-w-72 text-3xl!"
              sound="select"
              icon={<Icon.Play size={30} className="text-white" />}
              onClick={() => {
                selectAnimal(animal.id);
                go('foods');
              }}
            >
              Play
            </Button>
          </div>
        </div>

        <nav aria-label="Main" className="mx-auto mt-4 w-full max-w-md px-4 short:mt-2.5">
          <div className="panel grid grid-cols-4 rounded-3xl">
            {tabs.map((t) => (
              <button
                key={t.label}
                type="button"
                aria-current={t.active ? 'page' : undefined}
                onClick={() => {
                  audio.play('tap');
                  t.open();
                }}
                className={`press -m-0.5 flex flex-col items-center rounded-3xl border-2 py-1.5 text-sm font-extrabold land:flex-row land:justify-center land:gap-2 short:py-1 ${t.active ? 'border-gold bg-gold/15 text-gold-light' : 'border-transparent text-mist'}`}
              >
                <t.icon size={28} className={t.active ? 'text-gold' : ''} />
                {t.label}
              </button>
            ))}
          </div>
        </nav>
      </div>
      {awardsOpen && <AwardsSheet onClose={() => setAwardsOpen(false)} />}
    </div>
  );
}
