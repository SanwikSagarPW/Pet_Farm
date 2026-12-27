import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { useAR } from '../ar/arStore';
import { vision } from '../ar/vision';
import { onFrame, ORDER, pumpFromXR } from '../frameLoop';
import { perf, stepDown } from '../quality';
import { countFrame, hideStats, statsOn } from '../stats';
import { calm, stir } from './pace';
import { applyFurDetail } from './toon';

/**
 * Renders a <Canvas frameloop="never"> from the shared frame loop, and lowers the quality one
 * step at a time while frames keep arriving late. It never steps back up, so the picture
 * doesn't flip between settings. In WebXR the phone's AR clock drives everything instead.
 */
export function PerfGovernor() {
  const get = useThree((s) => s.get);
  const samples = useRef<number[]>([]);
  const last = useRef(0);
  const settleUntil = useRef(performance.now() + 4000); // loading and shader compiling don't count

  useEffect(() => {
    get().gl.debug.checkShaderErrors = import.meta.env.DEV; // reading the log back stalls the page
  }, [get]);

  /** Drawing every other frame on purpose, which must not be mistaken for a slow device. */
  const halved = useRef(false);
  const skip = useRef(false);

  useEffect(() => {
    const stopDrawing = onFrame(ORDER.render, (now) => {
      const s = get();
      if (s.gl.xr.isPresenting) return;
      // Only in Camera Play: in the other AR modes the picture has to follow the phone.
      halved.current = perf.fps > 30 && useAR.getState().mode === 'camera' && calm(now);
      if (halved.current && (skip.current = !skip.current)) return;
      s.advance(now / 1000);
    });
    const touched = () => stir(2500);
    window.addEventListener('pointerdown', touched, true);
    return () => {
      stopDrawing();
      window.removeEventListener('pointerdown', touched, true);
    };
  }, [get]);

  useEffect(() => {
    if (!statsOn) return;
    const { scene } = get();
    scene.onAfterRender = (renderer) => countFrame(renderer);
    return () => {
      scene.onAfterRender = () => undefined;
      hideStats();
    };
  }, [get]);

  useFrame(({ gl, setDpr }) => {
    const inXR = gl.xr.isPresenting;
    if (inXR) {
      const cam = gl.xr.getCamera();
      if (cam.cameras[0]) vision.frameXR(cam.quaternion, cam.cameras[0].projectionMatrix);
      pumpFromXR();
    }
    const now = performance.now();
    const dt = now - last.current;
    last.current = now;
    if (now < settleUntil.current || dt > 400 || halved.current) return;
    const list = samples.current;
    if (list.push(dt) < 50) return;
    // The middle value ignores the odd hiccup and only reacts to a lasting slowdown.
    const typical = list.sort((a, b) => a - b)[25];
    list.length = 0;
    // ARCore runs at 30 fps on many phones, so that is on target there.
    const target = 1000 / (inXR ? 30 : perf.fps);
    if (typical < target * 1.3 || !stepDown(inXR)) return;
    settleUntil.current = now + 1000;
    if (!inXR) setDpr(perf.dpr);
    applyFurDetail();
  });
  return null;
}