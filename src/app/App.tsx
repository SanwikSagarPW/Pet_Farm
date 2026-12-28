import { lazy, Suspense, useEffect, useState } from 'react';
import { detectAR, type ARSupport } from '../ar/capabilities';
import { audio } from '../audio/AudioEngine';
import { Backdrop } from '../components/Backdrop';
import { LoadingScreen } from '../components/LoadingScreen';
import { SettingsSheet } from '../components/SettingsSheet';
import { useGame } from '../game/store';
import { PetSelectionScene } from '../scenes/PetSelectionScene';
import { hasWebGL2 } from '../utils/support';

function BlockedScreen({ title, text }: { title: string; text: string }) {
  return (
    <main className="app-height room grid place-items-center p-6 text-center">
      <Backdrop />
      <div className="panel max-w-sm rounded-3xl p-6">
        <h1 className="mb-2 text-3xl font-black">Feed &amp; Learn</h1>
        <p className="text-lg font-semibold">{title}</p>
        <p className="mt-3 text-sm text-mist">{text}</p>
      </div>
    </main>
  );
}
// Screens after the first one are split into their own chunks and loaded on demand.
const FoodSelectionScene = lazy(() => import('../scenes/FoodSelectionScene').then((m) => ({ default: m.FoodSelectionScene })));
const FeedingScene = lazy(() => import('../scenes/FeedingScene').then((m) => ({ default: m.FeedingScene })));
const ResultsScene = lazy(() => import('../scenes/ResultsScene').then((m) => ({ default: m.ResultsScene })));

export function App() {
  const screen = useGame((s) => s.screen);
  const settings = useGame((s) => s.settings);
  const settingsOpen = useGame((s) => s.settingsOpen);
  const hasAnimal = useGame((s) => !!s.animalId);
  const [webgl] = useState(hasWebGL2);
  const [support, setSupport] = useState<ARSupport | null>(null);

  useEffect(() => {
    detectAR().then(setSupport);
  }, []);

  useEffect(() => {
    audio.setVolumes(settings.music, settings.sfx);
  }, [settings]);

  // Browsers only allow sound after the first tap (older iOS needs touchend/click, not pointerdown).
  useEffect(() => {
    const unlock = () => audio.unlock();
    const events = ['pointerdown', 'touchend', 'click', 'keydown'];
    events.forEach((e) => window.addEventListener(e, unlock, { passive: true }));
    const onVis = () => audio.suspend(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      events.forEach((e) => window.removeEventListener(e, unlock));
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Preload the next screens while the child picks a pet.
  useEffect(() => {
    const t = setTimeout(() => {
      void import('../scenes/FoodSelectionScene');
      void import('../scenes/FeedingScene');
      void import('../scenes/ResultsScene');
    }, 1500);
    return () => clearTimeout(t);
  }, []);

  const current = !hasAnimal ? 'pets' : screen;

  if (!webgl) return <BlockedScreen title="This browser can’t show the 3D pets." text="Please update your browser, or open the game in a recent Chrome, Safari (iOS 15 or newer), Firefox, Edge or Samsung Internet." />;
  if (!support) return <LoadingScreen />;
  if (!support.modes.length)
    return (
      <BlockedScreen
        title="Feed & Learn needs AR."
        text={support.secure ? 'Open the game on a phone or tablet with a camera, in a recent Chrome (Android) or Safari (iPhone/iPad).' : 'AR and the camera need a secure (https://) link. Ask a grown-up to open the game with https.'}
      />
    );

  return (
    <main className="app-height mx-auto w-full overflow-hidden">
      <Suspense fallback={<LoadingScreen />}>
        {current === 'pets' && <PetSelectionScene />}
        {current === 'foods' && <FoodSelectionScene />}
        {current === 'feeding' && <FeedingScene />}
        {current === 'results' && <ResultsScene />}
      </Suspense>
      {settingsOpen && <SettingsSheet />}
    </main>
  );
}
