import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { onFrame, ORDER, pumpFromXR } from '../frameLoop';
import { perf, stepDown } from '../quality';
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

  useEffect(
    () =>
      onFrame(ORDER.render, (now) => {
        const s = get();
        if (!s.gl.xr.isPresenting) s.advance(now / 1000);
      }),
    [get],
  );

  useFrame(({ gl, setDpr }) => {
    const inXR = gl.xr.isPresenting;
    if (inXR) pumpFromXR();
    const now = performance.now();
    const dt = now - last.current;
    last.current = now;
    if (now < settleUntil.current || dt > 400) return;
    const list = samples.current;
    if (list.push(dt) < 50) return;
    // The middle value ignores the odd hiccup and only reacts to a lasting slowdown.
    const typical = list.sort((a, b) => a - b)[25];
    list.length = 0;
    // ARCore runs at 30 fps on many phones, so that is on target there.
    const target = 1000 / (inXR ? 30 : perf.fps);
    if (typical < target * 1.3 || !stepDown()) return;
    settleUntil.current = now + 1000;
    if (!inXR) setDpr(perf.dpr);
    applyFurDetail();
  });
  return null;
}