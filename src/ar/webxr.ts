import type * as THREE from 'three';
import { quality } from '../quality';

/**
 * WebXR immersive-ar session with multi-point hit testing and (optional) anchors, DOM
 * overlay, depth sensing and camera access (for hand tracking and person masking).
 * Works on Android Chrome with ARCore. iOS Safari has no WebXR AR, so the game uses the
 * camera + motion-sensor modes there.
 */
export interface XRHandles {
  session: XRSession;
  /** Several hit-test rays fanned out around the screen centre (index 0 is the centre). */
  hitSources: XRHitTestSource[];
  /** The phone granted raw camera frames (needed for real-hand play in WebXR). */
  cameraAccess: boolean;
  end: () => Promise<void>;
}

/** Ray directions in viewer space: centre, an inner ring and an outer ring. */
const RAYS: Array<[number, number]> = [[0, 0]];
for (let i = 0; i < 4; i++) {
  const a = (i / 4) * Math.PI * 2;
  RAYS.push([Math.cos(a) * 0.07, Math.sin(a) * 0.07]);
  RAYS.push([Math.cos(a + Math.PI / 4) * 0.15, Math.sin(a + Math.PI / 4) * 0.15]);
}

export async function startWebXR(gl: THREE.WebGLRenderer, overlay: HTMLElement): Promise<XRHandles> {
  if (!navigator.xr) throw new Error('WebXR not available');
  const session = await navigator.xr.requestSession('immersive-ar', {
    requiredFeatures: ['hit-test'],
    // Depth sensing is a heavy extra for ARCore, so the weakest phones go without.
    optionalFeatures: ['dom-overlay', 'anchors', 'camera-access', ...(quality.tier === 'low' ? [] : ['depth-sensing'])],
    depthSensing: { usagePreference: ['gpu-optimized', 'cpu-optimized'], dataFormatPreference: ['luminance-alpha', 'float32'] },
    domOverlay: { root: overlay },
  } as XRSessionInit);
  gl.xr.enabled = true;
  gl.xr.setReferenceSpaceType('local');
  gl.xr.setFramebufferScaleFactor(quality.xrScale);
  await gl.xr.setSession(session);

  const hitSources: XRHitTestSource[] = [];
  try {
    const viewer = await session.requestReferenceSpace('viewer');
    const made = await Promise.all(
      RAYS.map(([dx, dy]) =>
        session
          .requestHitTestSource?.({ space: viewer, offsetRay: new XRRay({ x: 0, y: 0, z: 0, w: 1 }, { x: dx, y: dy, z: -1, w: 0 }) })
          ?.catch(() => undefined),
      ),
    );
    for (const s of made) if (s) hitSources.push(s);
  } catch {
    /* no hit testing: the rig falls back gracefully */
  }

  // Taps on the overlay UI must not also count as AR "select" input.
  const block = (e: Event) => e.preventDefault();
  overlay.addEventListener('beforexrselect', block);

  let ended = false;
  const cleanup = () => {
    if (ended) return;
    ended = true;
    overlay.removeEventListener('beforexrselect', block);
    hitSources.forEach((s) => s.cancel());
    gl.xr.enabled = false;
  };
  session.addEventListener('end', cleanup, { once: true });

  const features = (session as XRSession & { enabledFeatures?: string[] }).enabledFeatures;
  return {
    session,
    hitSources,
    cameraAccess: !!features?.includes('camera-access'),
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
