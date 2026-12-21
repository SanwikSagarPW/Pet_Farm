import type * as THREE from 'three';

/**
 * WebXR immersive-ar session with hit testing and (optional) anchors + DOM overlay.
 * Works on Android Chrome with ARCore. iOS Safari has no WebXR AR, so the game falls
 * back to image tracking there.
 */
export interface XRHandles {
  session: XRSession;
  hitSource: XRHitTestSource | null;
  end: () => Promise<void>;
}

export async function startWebXR(gl: THREE.WebGLRenderer, overlay: HTMLElement): Promise<XRHandles> {
  if (!navigator.xr) throw new Error('WebXR not available');
  const session = await navigator.xr.requestSession('immersive-ar', {
    requiredFeatures: ['hit-test'],
    // depth-sensing lets real people and objects hide the pet where the phone supports it.
    optionalFeatures: ['dom-overlay', 'anchors', 'light-estimation', 'depth-sensing'],
    depthSensing: { usagePreference: ['gpu-optimized', 'cpu-optimized'], dataFormatPreference: ['luminance-alpha', 'float32'] },
    domOverlay: { root: overlay },
  });
  gl.xr.enabled = true;
  gl.xr.setReferenceSpaceType('local');
  await gl.xr.setSession(session);

  let hitSource: XRHitTestSource | null = null;
  try {
    const viewer = await session.requestReferenceSpace('viewer');
    hitSource = (await session.requestHitTestSource?.({ space: viewer })) ?? null;
  } catch {
    hitSource = null;
  }

  // Taps on the overlay UI must not also count as AR "select" input.
  const block = (e: Event) => e.preventDefault();
  overlay.addEventListener('beforexrselect', block);

  let ended = false;
  const cleanup = () => {
    if (ended) return;
    ended = true;
    overlay.removeEventListener('beforexrselect', block);
    hitSource?.cancel();
    gl.xr.enabled = false;
  };
  session.addEventListener('end', cleanup, { once: true });

  return {
    session,
    hitSource,
    end: async () => {
      try {
        await session.end();
      } catch {
        /* already ended */
      }
      cleanup();
    },
  };
}
