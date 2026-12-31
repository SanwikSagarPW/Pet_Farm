import { useEffect, useState, type ReactNode } from 'react';
import { detectAR, type ARMode } from '../ar/capabilities';
import { visionAllowed } from '../ar/vision';
import { Backdrop } from '../components/Backdrop';
import { Button, IconButton } from '../components/Button';
import { Icon } from '../components/Icons';
import { BadgePicture, BehindPhonePicture, FeedPicture, PickPicture, PinchCloseUp, PinchPicture, PlacePicture, Stage, StarsPicture, TutorialLine, type Line } from '../components/TutorialPictures';
import { loadHands } from '../components/TutorialHands';
import type { Animal } from '../game/types';

interface Step {
  title: string;
  lines: Line[];
  picture: ReactNode;
}

function getSteps(animal: Animal, mode?: ARMode): Step[] {
  const placing = mode !== 'camera';
  const { name } = animal;
  // The times say when the picture shows each line: its taps are at 0.3 and 0.65.
  const line = (text: string, from: number, to: number): Line => ({ text, from, to });
  return [
    { title: 'Pick a pet', lines: [line('Tap a pet', 0, 0.45), line('Tap Play', 0.45, 1)], picture: <PickPicture animal={animal} /> },
    {
      title: `What can ${name} eat?`,
      lines: [line('Green: yes!', 0, 1 / 3), line('Yellow: a little', 1 / 3, 2 / 3), line('Red: no!', 2 / 3, 1)],
      picture: <BadgePicture animal={animal} />,
    },
    {
      title: `Bring ${name} home`,
      lines: placing
        ? [line('Tap Allow', 0, 0.36), line('Point phone at floor', 0.36, 0.56), line('Tap Put pet here', 0.56, 1)]
        : [line('Tap Allow', 0, 0.66), line(`Here is ${name}!`, 0.66, 1)],
      picture: <PlacePicture animal={animal} placing={placing} />,
    },
    { title: `Feed ${name}`, lines: [line('Tap a food', 0, 0.48), line('Tap it again', 0.48, 1)], picture: <FeedPicture animal={animal} /> },
    ...(visionAllowed()
      ? [
          { title: 'Or use your hand', lines: [line('Hold the phone', 0, 0.3), line('Other hand behind it', 0.3, 1)], picture: <BehindPhonePicture /> },
          { title: 'Learn to pinch', lines: [line('Open your fingers', 0, 0.42), line('Touch finger to thumb', 0.42, 1)], picture: <PinchCloseUp /> },
          {
            title: 'Pinch in the air',
            lines: [line('Pinch a food', 0, 0.35), line('Open your fingers', 0.35, 0.55), line('Pinch again to feed', 0.55, 1)],
            picture: <PinchPicture animal={animal} />,
          },
        ]
      : []),
    { title: 'Win 3 stars', lines: [line('Feed your pet', 0, 0.3), line('Pick a good food', 0.3, 0.55), line('Answer a question', 0.55, 1)], picture: <StarsPicture animal={animal} /> },
  ];
}

/** How to play, one moving picture at a time. Opens by itself the first time, later from Help. */
export function TutorialScene({ animal, onDone }: { animal: Animal; onDone: () => void }) {
  const [mode, setMode] = useState<ARMode>();
  const [index, setIndex] = useState(0);
  useEffect(() => {
    loadHands();
    void detectAR().then((s) => setMode(s.modes[0]));
  }, []);

  const steps = getSteps(animal, mode);
  const step = steps[index];
  const last = index === steps.length - 1;

  return (
    <div className="room h-full">
      <Backdrop home={animal.home} dim />
      <div className="mx-auto flex h-full max-w-5xl flex-col gap-3 px-4 safe-top safe-bottom short:gap-2">
        <header className="flex shrink-0 items-center justify-between gap-2">
          <h1 className="text-2xl leading-tight font-black short:text-xl">How to play</h1>
          <Button size="md" variant="secondary" className="min-h-12! px-5! text-lg!" onClick={onDone}>
            Skip
          </Button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col justify-evenly gap-3 short:gap-2 side:flex-row side:items-stretch side:gap-4">
          <div key={`${index}${mode}`} className="panel screen-in max-h-[76vw] min-h-0 flex-1 rounded-[1.75rem] p-2 side:max-h-none side:flex-[1.3]">
            <Stage label={`${step.title}. ${step.lines.map((l) => l.text).join('. ')}`}>{step.picture}</Stage>
          </div>

          <div className="flex shrink-0 flex-col gap-3 short:gap-2 side:min-w-0 side:flex-1 side:shrink side:justify-center">
            <div aria-live="polite" className="mx-auto w-full max-w-md">
              <h2 className="mb-2 text-center text-3xl leading-tight font-black text-gold-light short:mb-1 short:text-xl">
                {step.title}
              </h2>
              <div key={`${index}${mode}`} className="flex flex-col gap-2 short:gap-1">
                {step.lines.map((l, i) => (
                  <TutorialLine key={l.text} n={i + 1} line={l} />
                ))}
              </div>
            </div>
            <div aria-hidden className="flex justify-center gap-2">
              {steps.map((s, i) => (
                <span key={s.title} className={`h-3 rounded-full transition-all ${i === index ? 'w-8 bg-gold' : i < index ? 'w-3 bg-gold-light' : 'w-3 bg-line'}`} />
              ))}
            </div>
            <div className="mx-auto flex w-full max-w-md items-center gap-3">
              {index > 0 && (
                <IconButton label="Back" onClick={() => setIndex(index - 1)}>
                  <Icon.Back />
                </IconButton>
              )}
              <Button className="min-w-0 flex-1" sound="select" onClick={last ? onDone : () => setIndex(index + 1)}>
                {last ? "Let's play!" : 'Next'}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
