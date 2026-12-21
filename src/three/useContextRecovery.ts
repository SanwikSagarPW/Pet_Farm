import { useCallback, useState } from 'react';
import type { RootState } from '@react-three/fiber';

/**
 * Mobile browsers (especially iOS Safari) can drop the WebGL context when the app is
 * backgrounded or memory is low. This remounts the <Canvas> so the 3D view comes back
 * instead of staying blank.
 */
export function useContextRecovery(extra?: (state: RootState) => void): [number, (state: RootState) => void] {
  const [key, setKey] = useState(0);
  const onCreated = useCallback(
    (state: RootState) => {
      const canvas = state.gl.domElement;
      canvas.addEventListener(
        'webglcontextlost',
        (e) => {
          e.preventDefault();
          // Give the browser a moment, then rebuild the canvas with a fresh context.
          setTimeout(() => setKey((k) => k + 1), 300);
        },
        { once: true },
      );
      extra?.(state);
    },
    [extra],
  );
  return [key, onCreated];
}
