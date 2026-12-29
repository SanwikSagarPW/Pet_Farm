import { Canvas, type RootState } from '@react-three/fiber';
import { useCallback, useEffect, useRef, useState } from 'react';
import type * as THREE from 'three';
import { useAR } from '../ar/arStore';
import { cameraErrorMessage, startCamera, stopCamera } from '../ar/camera';
import { startHandFocus } from '../ar/focus';
import { detectAR, MODE_INFO, type ARMode, type ARSupport } from '../ar/capabilities';
import { requestOrientationPermission, startOrientation, waitForOrientation, type OrientationTracker } from '../ar/orientation';
import { startHandInput } from '../ar/handInput';
import { vision, visionAllowed } from '../ar/vision';
import { startWebXR, type XRHandles } from '../ar/webxr';
import { audio } from '../audio/AudioEngine';
import { Backdrop } from '../components/Backdrop';
import { Button, IconButton } from '../components/Button';
import { FeedbackPanel } from '../components/FeedbackPanel';
import { FoodTray } from '../components/FoodTray';
import { HandCursor } from '../components/HandCursor';
import { HandTips } from '../components/HandTips';
import { Icon } from '../components/Icons';
import { MoodBar, PetBadge } from '../components/PetHud';
import { ErrorBoundary } from '../components/LoadingScreen';
import { QuizCard } from '../components/QuizCard';
import { getAnimal, getFood } from '../game/content';
import { useGame } from '../game/store';
import type { Animal } from '../game/types';
import { CameraRig, SurfaceRig, WebXRRig } from '../three/ARRigs';
import { dragBus } from '../three/dragBus';
import { Lights } from '../three/Environment';
import { FeedingWorld } from '../three/FeedingWorld';
import { Occluder } from '../three/Occluder';
import { setCardsStill } from '../three/liveViews';
import { PerfGovernor } from '../three/PerfGovernor';
import { perf } from '../quality';
import { setModelRenderer } from '../three/models';
import { useContextRecovery } from '../three/useContextRecovery';

interface SceneProps {
  animal: Animal;
  mode: ARMode | null;
  xr: XRHandles | null;
  orientation: React.RefObject<OrientationTracker | null>;
  video: React.RefObject<HTMLVideoElement | null>;
  surface: React.RefObject<HTMLDivElement | null>;
  dropRing: React.RefObject<HTMLDivElement | null>;
  petHeight: number;
  onPetHeight: (h: number) => void;
  placed: boolean;
}

function SceneContent({ animal, mode, xr, orientation, video, surface, dropRing, petHeight, onPetHeight, placed }: SceneProps) {
  const world = (interactive: boolean) => <FeedingWorld animal={animal} surface={surface} dropRing={dropRing} interactive={interactive} onPetHeight={onPetHeight} />;
  if (mode === 'webxr' && xr)
    return (
      <WebXRRig xr={xr} petHeight={petHeight} realHeightM={animal.realHeightM}>
        {world(placed)}
      </WebXRRig>
    );
  if (mode === 'surface')
    return (
      <SurfaceRig orientation={orientation} video={video} petHeight={petHeight} realHeightM={animal.realHeightM}>
        {world(placed)}
      </SurfaceRig>
    );
  if (mode === 'camera') return <CameraRig petHeight={petHeight}>{world(true)}</CameraRig>;
  return null;
}

export function FeedingScene() {
  const animal = getAnimal(useGame((s) => s.animalId) ?? '');
  const foodId = useGame((s) => s.foodId);
  const phase = useGame((s) => s.phase);
  const reactionDone = useGame((s) => s.reactionDone);
  const round = useGame((s) => s.round);
  const { go, closeFeedback, answerQuiz, finishRound } = useGame.getState();
  const food = foodId ? getFood(foodId) : undefined;

  const ar = useAR();
  const surface = useRef<HTMLDivElement>(null);
  const dropRing = useRef<HTMLDivElement>(null);
  const [controls, setControls] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stopHands = useRef<(() => void) | null>(null);
  const [handsOn, setHandsOn] = useState(false);
  const [handsLoading, setHandsLoading] = useState(false);
  const gl = useRef<THREE.WebGLRenderer | null>(null);
  const orientation = useRef<OrientationTracker | null>(null);
  const [xr, setXr] = useState<XRHandles | null>(null);
  const [support, setSupport] = useState<ARSupport | null>(null);
  const [petHeight, setPetHeight] = useState(1);
  const busy = useRef(false);
  // Always the same function, so the 18 basket cards aren't redrawn with every hint.
  const pickFood = useCallback((id: string) => {
    if (!useAR.getState().carry) dragBus.give(id);
  }, []);
  const [canvasKey, onCanvasCreated] = useContextRecovery(
    useCallback(({ gl: renderer }: RootState) => {
      gl.current = renderer;
      renderer.setClearColor(0x000000, 0);
      setModelRenderer(renderer);
    }, []),
  );

  const stopAR = useCallback(async () => {
    const { mode } = useAR.getState();
    if (!mode) return;
    useAR.getState().reset();
    orientation.current?.stop();
    orientation.current = null;
    stopHands.current?.();
    stopHands.current = null;
    vision.stop();
    setHandsOn(false);
    setXr((h) => {
      void h?.end();
      return null;
    });
    stopCamera(video.current);
  }, []);

  useEffect(() => () => void stopAR(), [stopAR]);

  // Leave the GPU to the pet while it is on screen here.
  useEffect(() => {
    setCardsStill(true);
    return () => setCardsStill(false);
  }, []);

  /** Tries one AR mode. Returns null on success or a kid-friendly error message. */
  const tryMode = async (mode: ARMode, motionAllowed: Promise<boolean> | null): Promise<string | null> => {
    await stopAR();
    useAR.getState().set({ mode, status: 'starting', message: mode === 'webxr' ? 'Starting AR…' : 'Opening the camera…', placed: mode === 'camera' });
    let xrHandle: XRHandles | null = null;
    try {
      if (mode === 'webxr') {
        // The canvas is created a moment after the scene mounts.
        for (let i = 0; i < 20 && (!gl.current || !surface.current); i++) await new Promise((r) => setTimeout(r, 100));
        if (!gl.current || !surface.current) throw new Error('renderer not ready');
        const h = await startWebXR(gl.current, surface.current);
        xrHandle = h;
        h.session.addEventListener('end', () => {
          if (useAR.getState().mode === 'webxr') void stopAR();
        }, { once: true });
        setXr(h);
      } else {
        await startCamera(video.current!);
        if (mode === 'surface') {
          await motionAllowed;
          // Trust real sensor data rather than the permission answer (browsers differ here).
          const tracker = startOrientation();
          if (await waitForOrientation(tracker)) {
            orientation.current = tracker;
          } else {
            tracker.stop();
            useAR.getState().set({ mode: 'camera', placed: true });
          }
        }
      }
      useAR.getState().set({ status: 'running', message: '' });
      // Real hands play with the pet, and people stay in front of it (on-device vision).
      const canSee = mode === 'webxr' ? !!xrHandle?.cameraAccess : true;
      if (canSee && visionAllowed()) {
        const startVision = () => {
          setHandsLoading(true);
          (mode === 'webxr' ? vision.startXR() : vision.startVideo(video.current!))
            .then(() => {
              if (!useAR.getState().mode) return vision.stop();
              stopHands.current?.();
              const stopInput = startHandInput();
              // In full AR the phone's AR system owns the camera and its focus.
              const stopFocus = mode === 'webxr' ? null : startHandFocus(video.current!);
              stopHands.current = () => {
                stopInput();
                stopFocus?.();
              };
              setHandsOn(true);
            })
            .catch((e) => {
              console.warn('Hand tracking unavailable', e);
              // Offline or a dropped connection: try again as soon as the network is back.
              if (!navigator.onLine) window.addEventListener('online', () => useAR.getState().mode && startVision(), { once: true });
            })
            .finally(() => setHandsLoading(false));
        };
        startVision();
      }
      return null;
    } catch (e) {
      console.warn(`AR mode ${mode} failed`, e);
      orientation.current?.stop();
      orientation.current = null;
      stopCamera(video.current);
      setXr((h) => {
        void h?.end();
        return null;
      });
      useAR.getState().set({ mode: null, status: 'off' });
      return mode === 'webxr' ? "AR couldn't start on this device." : cameraErrorMessage(e);
    }
  };

  /** Starts the best AR mode for this device, falling back to simpler ones if it fails. */
  const launch = async (modes: ARMode[]) => {
    if (busy.current || !modes.length) return;
    busy.current = true;
    // iOS only shows the motion-sensor permission prompt if asked straight from the tap.
    const motionAllowed = modes.includes('surface') ? requestOrientationPermission() : null;
    let error: string | null = null;
    for (const m of modes) {
      error = await tryMode(m, motionAllowed);
      if (!error) break;
    }
    if (error) useAR.getState().set({ mode: null, status: 'error', message: error });
    busy.current = false;
  };

  // Work out what this device can do, and start AR by itself whenever the browser allows it.
  useEffect(() => {
    let cancelled = false;
    detectAR().then((s) => {
      if (cancelled) return;
      setSupport(s);
      const active = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive;
      if (s.modes.length && (!s.needsGesture || active)) void launch(s.modes);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!animal) return null;
  const inAR = !!ar.mode && ar.status !== 'error';
  const videoOn = ar.mode === 'surface' || ar.mode === 'camera';
  const needsPlacing = (ar.mode === 'webxr' || ar.mode === 'surface') && !ar.placed;
  const showFeedback = phase === 'feedback' && reactionDone && round.outcome;
  const showQuiz = phase === 'quiz' && round.question;
  const playing = ar.status === 'running' && !needsPlacing && phase === 'feeding';
  const dragging = ar.carry && ar.carry !== 'flying';

  const hudOn = ar.status === 'running' && !needsPlacing;

  let hint = '';
  if (ar.status === 'starting') hint = ar.message || 'Starting…';
  else if (ar.mode === 'webxr' && !ar.placed) hint = ar.surfaceFound ? 'Found it! Tap “Put pet here”.' : 'Move your phone slowly to find the floor.';
  else if (ar.mode === 'surface' && !ar.placed) hint = ar.surfaceFound ? 'Found a spot! Tap “Put pet here”.' : 'Point your phone down at the floor or a table.';
  else if (playing) {
    if (dragging) hint = 'Let go!';
    else if (ar.carry === 'flying') hint = `Here you go, ${animal.name}!`;
    else if (food && round.attempts[round.attempts.length - 1]?.foodId === food.id) hint = 'Try another food!';
    else if (food) hint = handsOn ? 'Pinch or tap to feed!' : 'Tap again to feed!';
    else hint = handsOn ? 'Pinch a food!' : 'Tap a food!';
  }

  return (
    <div className={`screen-in relative h-full overflow-hidden ${videoOn ? 'bg-black' : inAR ? '' : 'room'}`}>
      {!videoOn && !inAR && <Backdrop home={animal.home} />}
      <video ref={video} className={`absolute inset-0 size-full object-cover ${videoOn ? '' : 'hidden'}`} playsInline muted />

      <ErrorBoundary
        fallback={(reset) => (
          <div className="absolute inset-0 grid place-items-center p-6 text-center">
            <div className="panel rounded-3xl p-5">
              <p className="mb-3 text-lg font-bold">Oops, the 3D view had a hiccup.</p>
              <Button onClick={reset}>Try again</Button>
            </div>
          </div>
        )}
      >
        <Canvas
          flat
          key={canvasKey}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          dpr={perf.dpr}
          frameloop={ar.mode === 'webxr' ? 'always' : 'never'}
          camera={{ fov: 42, near: 0.05, far: 60 }}
          gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
          onCreated={onCanvasCreated}
        >
          <PerfGovernor />
          <Lights />
          <Occluder />
          <SceneContent
            key={`${ar.mode ?? 'none'}-${xr ? 'x' : ''}`}
            animal={animal}
            mode={ar.status === 'running' || ar.mode === 'camera' ? ar.mode : null}
            xr={xr}
            orientation={orientation}
            video={video}
            surface={surface}
            dropRing={dropRing}
            petHeight={petHeight}
            onPetHeight={setPetHeight}
            placed={ar.placed}
          />
        </Canvas>
      </ErrorBoundary>

      {/* Touch layer + all UI. Also the WebXR DOM-overlay root, so the same UI shows in AR. */}
      <div ref={surface} className="absolute inset-0 flex flex-col" style={{ touchAction: 'none' }}>
        <header data-ui className="pointer-events-auto flex shrink-0 items-center gap-2 px-3 safe-top">
          <IconButton label="Back to foods" disabled={!!ar.carry || (phase === 'feedback' && !reactionDone)} onClick={() => go('foods')}>
            <Icon.Back />
          </IconButton>
          <PetBadge animal={animal} />
          <div className="flex min-w-0 flex-1 justify-end">
            {hudOn ? (
              <MoodBar className="hidden land:flex" />
            ) : (
              inAR && ar.mode && <span className="panel rounded-2xl px-3 py-1.5 text-center font-display leading-tight font-black">{MODE_INFO[ar.mode].title}</span>
            )}
          </div>
          {playing && (
            <IconButton label={controls ? 'Close pet controls' : 'Pet controls'} aria-expanded={controls} disabled={!!ar.carry} onClick={() => setControls(!controls)}>
              {controls ? <Icon.Close /> : <Icon.Gear />}
            </IconButton>
          )}
        </header>
        {hudOn && <MoodBar className="pointer-events-none mx-auto mt-2 max-w-[94%] land:hidden" />}

        {!inAR && ar.status !== 'starting' && (
          <div className="pointer-events-auto pop-in mx-auto mt-6 flex max-w-sm flex-col items-center gap-3 panel rounded-3xl p-6 text-center">
            {!support && <p className="text-lg font-extrabold">Checking your device…</p>}
            {support && !support.modes.length && (
              <p className="text-lg font-extrabold">{support.secure ? 'This device has no camera for AR.' : 'AR needs a secure (https://) link.'}</p>
            )}
            {support && support.modes.length > 0 && (
              <>
                <p className="text-xl font-extrabold">{ar.status === 'error' ? ar.message : `Ready to see ${animal.name} in your room?`}</p>
                <Button
                  onClick={() => {
                    useAR.getState().reset();
                    void launch(support.modes);
                  }}
                  sound="select"
                >
                  {ar.status === 'error' ? 'Try again' : 'Start AR'}
                </Button>
              </>
            )}
          </div>
        )}

        {hint && !playing && !showFeedback && !showQuiz && (
          <div key={hint} data-ui className="pointer-events-auto pop-in mx-auto mt-3 flex max-w-[92%] items-center panel gap-2 rounded-3xl px-4 py-2">
            <p className="text-lg font-extrabold">{hint}</p>
          </div>
        )}
        {handsOn && playing && controls && !ar.carry && <HandTips pet={animal.name} />}
        {ar.mode === 'webxr' && xr && !xr.cameraAccess && support?.camera && !ar.carry && phase === 'feeding' && (
          <Button className="mx-auto mt-2" size="md" onClick={async () => {
            await xr.end();
            await launch(['camera']);
          }}>Use hand play</Button>
        )}
        {handsLoading && !handsOn && inAR && ar.status === 'running' && (
          <p className="pop-in pointer-events-none mx-auto mt-2 panel rounded-full px-4 py-1 text-sm font-bold">Getting hand magic ready… touch works too!</p>
        )}

        <div className="relative flex-1">
          {playing && food && !ar.carry && !controls && (
            <Button size="md" className="absolute top-2 left-1/2 -translate-x-1/2 short:top-1 land:left-3 land:translate-x-0" onClick={dragBus.feed}>
              Feed {animal.name}
            </Button>
          )}
          <div ref={dropRing} aria-hidden className={`pointer-events-none absolute top-0 left-0 rounded-full border-[5px] shadow-pop ${dragging ? '' : 'hidden'} ${ar.carry === 'ready' ? 'border-leaf bg-leaf/40' : 'border-dashed border-gold-light bg-gold/25'}`}>
            <span className="absolute -top-3 left-1/2 -translate-x-1/2 panel rounded-full px-3 py-1 font-display font-black">
              {ar.carry === 'ready' ? <Icon.Check className="text-leaf" /> : 'Bowl'}
            </span>
          </div>
        </div>

        {/* AR controls */}
        {inAR && ar.status === 'running' && needsPlacing && (
          <div data-ui className="pointer-events-auto mx-auto mb-2 flex flex-wrap items-center justify-center gap-2 px-3">
                {ar.mode === 'surface' && (
                  <div className="panel flex rounded-full p-1" role="group" aria-label="Where is your pet?">
                    {(['floor', 'table'] as const).map((h) => (
                      <button
                        key={h}
                        type="button"
                        aria-pressed={ar.surfaceHeight === h}
                        onClick={() => {
                          audio.play('tap');
                          useAR.getState().set({ surfaceHeight: h });
                        }}
                        className={`press rounded-full px-4 py-2 font-display font-extrabold capitalize ${ar.surfaceHeight === h ? 'bg-gold text-cocoa' : ''}`}
                      >
                        {h}
                      </button>
                    ))}
                  </div>
                )}
                <Button disabled={!ar.surfaceFound} onClick={() => useAR.getState().requestPlace()} sound="select">
                  Put pet here
                </Button>
          </div>
        )}

        {playing && controls && !ar.carry && (
          <div data-ui className={`pointer-events-auto absolute top-1/2 right-3 z-10 grid -translate-y-1/2 grid-cols-2 gap-1.5 short:top-17 short:translate-y-0 short:grid-cols-3 panel rounded-3xl p-2 ${ar.mode === 'camera' ? 'land:grid-cols-5' : 'land:grid-cols-6'}`}>
                <IconButton label="Turn left" className="size-12!" onClick={() => useAR.getState().set({ rotation: ar.rotation - 30 })}>
                  <Icon.Rotate style={{ transform: 'scaleX(-1)' }} />
                </IconButton>
                <IconButton label="Turn right" className="size-12!" onClick={() => useAR.getState().set({ rotation: ar.rotation + 30 })}>
                  <Icon.Rotate />
                </IconButton>
                <IconButton label="Smaller" className="size-12!" onClick={() => useAR.getState().set({ sizeBoost: Math.max(0.5, ar.sizeBoost / 1.25) })}>
                  <Icon.Minus />
                </IconButton>
                <IconButton label="Bigger" className="size-12!" onClick={() => useAR.getState().set({ sizeBoost: Math.min(4, ar.sizeBoost * 1.25) })}>
                  <Icon.Plus />
                </IconButton>
                {(ar.mode === 'webxr' || ar.mode === 'surface') && (
                  <IconButton label="Move pet" className="size-12!" onClick={() => {
                    setControls(false);
                    useAR.getState().set({ placed: false });
                  }}>
                    <Icon.Move />
                  </IconButton>
                )}
                {ar.mode === 'camera' &&
                  (['left', 'up', 'down', 'right'] as const).map((d) => (
                    <IconButton
                      key={d}
                      label={`Move ${d}`}
                      className="size-12!"
                      onClick={() => {
                        const o = ar.offset;
                        const step = 0.2;
                        useAR.getState().set({ offset: { x: o.x + (d === 'left' ? -step : d === 'right' ? step : 0), z: o.z + (d === 'up' ? -step : d === 'down' ? step : 0) } });
                      }}
                    >
                      <Icon.Arrow dir={d} />
                    </IconButton>
                  ))}
                <IconButton label="Reset" className="size-12!" onClick={() => useAR.getState().set({ rotation: 0, sizeBoost: 1, offset: { x: 0, z: 0 } })}>
                  <Icon.Reset />
                </IconButton>
          </div>
        )}

        {showFeedback || showQuiz ? (
          <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-end">
            {showFeedback && round.outcome && <FeedbackPanel outcome={round.outcome} onNext={closeFeedback} />}
            {showQuiz && round.question && <QuizCard question={round.question} answer={round.answer} onAnswer={answerQuiz} onDone={finishRound} />}
          </div>
        ) : playing && (
          <FoodTray
            animalId={animal.id}
            selectedId={foodId}
            disabled={ar.carry === 'flying'}
            onSelect={pickFood}
            ready={ar.carry === 'ready'}
            status={hint}
          />
        )}
        {/* Inside the overlay root so it also shows during WebXR. */}
        {handsOn && <HandCursor />}
      </div>
    </div>
  );
}
