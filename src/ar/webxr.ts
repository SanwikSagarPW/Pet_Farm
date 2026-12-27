import type * as THREE from 'three';
import { quality } from '../quality';
import { visionAllowed } from './vision';

/**
 * WebXR immersive-ar session with multi-point hit testing and (optional) anchors, DOM
 * overlay, depth sensing and camera access (for hand tracking and person masking).
 * Works on Android Chrome with ARCore. iOS Safari has no WebXR AR, so the game uses the
 * camera + motion-sensor modes there.
 */
export interface XRHandles {
  session: XRSession;
  /** Several hit-test rays fanned out around the screen centre (index 0 is the centre). Empty while stopped. */
  readonly hitSources: XRHitTestSource[];
  /** ARCore works on every ray in every frame, so they only run while looking for a place. */
  startHits: () => Promise<void>;
  stopHits: () => void;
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
    // Depth is a heavy extra for ARCore, and three.js can only use it when it stays on the GPU:
    // phones that offer nothing but CPU depth go without instead of computing it for nothing.
    optionalFeatures: ['dom-overlay', 'anchors', ...(visionAllowed() ? ['camera-access'] : []), ...(quality.tier === 'low' ? [] : ['depth-sensing'])],
    depthSensing: { usagePreference: ['gpu-optimized'], dataFormatPreference: ['luminance-alpha', 'float32'] },
    domOverlay: { root: overlay },
  } as XRSessionInit);
  gl.xr.enabled = true;
  gl.xr.setReferenceSpaceType('local');
  gl.xr.setFramebufferScaleFactor(quality.xrScale);
  await gl.xr.setSession(session);

  const hitSources: XRHitTestSource[] = [];
  let ended = false;
  let round = 0;
  const stopHits = () => {
    round++;
    hitSources.forEach((s) => s.cancel());
    hitSources.length = 0;
  };
  const startHits = async () => {
    if (hitSources.length || ended) return;
    const mine = ++round;
    try {
      const viewer = await session.requestReferenceSpace('viewer');
      const made = await Promise.all(
        RAYS.map(([dx, dy]) =>
          session
            .requestHitTestSource?.({ space: viewer, offsetRay: new XRRay({ x: 0, y: 0, z: 0, w: 1 }, { x: dx, y: dy, z: -1, w: 0 }) })
            ?.catch(() => undefined),
        ),
      );
      for (const s of made) {
        if (!s) continue;
        if (mine === round) hitSources.push(s);
        else s.cancel(); // no longer wanted
      }
    } catch {
      /* no hit testing: the rig falls back gracefully */
    }
  };
  await startHits();

  // Taps on the overlay UI must not also count as AR "select" input.
  const block = (e: Event) => e.preventDefault();
  overlay.addEventListener('beforexrselect', block);

  const cleanup = () => {
    if (ended) return;
    ended = true;
    overlay.removeEventListener('beforexrselect', block);
    stopHits();
    gl.xr.enabled = false;
  };
  session.addEventListener('end', cleanup, { once: true });

  const features = (session as XRSession & { enabledFeatures?: string[] }).enabledFeatures;
  return {
    session,
    hitSources,
    startHits,
    stopHits,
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
