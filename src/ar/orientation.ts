import * as THREE from 'three';
import { TurnHistory } from './motion';

/**
 * Device-orientation tracking (gyroscope/compass) for marker-free AR on any phone,
 * including iOS Safari where WebXR is not available. Rotation is tracked; walking
 * around is not (3DoF).
 */
type OrientationEventCtor = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<'granted' | 'denied'> };

export const orientationSupported = () => typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;

/** Must be called directly from a tap (iOS asks the user for permission). */
export async function requestOrientationPermission(): Promise<boolean> {
  const Ctor = window.DeviceOrientationEvent as OrientationEventCtor | undefined;
  if (!Ctor) return false;
  if (typeof Ctor.requestPermission === 'function') {
    try {
      return (await Ctor.requestPermission()) === 'granted';
    } catch {
      return false;
    }
  }
  return true;
}

export interface OrientationTracker {
  /** Camera orientation over the last moments (world: y up, camera looks down -z). */
  history: TurnHistory;
  hasData: () => boolean;
  stop: () => void;
}

const zee = new THREE.Vector3(0, 0, 1);
const q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -90° around X: phone back faces forward
const euler = new THREE.Euler();
const q0 = new THREE.Quaternion();

function screenAngle() {
  const a = window.screen?.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0;
  return THREE.MathUtils.degToRad(Number(a) || 0);
}

export function startOrientation(): OrientationTracker {
  const quaternion = new THREE.Quaternion();
  const history = new TurnHistory();
  const onEvent = (e: DeviceOrientationEvent) => {
    if (e.alpha == null || e.beta == null || e.gamma == null) return;
    const d = THREE.MathUtils.degToRad;
    euler.set(d(e.beta), d(e.alpha), -d(e.gamma), 'YXZ');
    quaternion.setFromEuler(euler).multiply(q1).multiply(q0.setFromAxisAngle(zee, -screenAngle()));
    const now = performance.now();
    // When the sensor measured it. Some browsers count event times from another zero point.
    history.push(Math.abs(now - e.timeStamp) < 200 ? e.timeStamp : now, quaternion);
  };
  window.addEventListener('deviceorientation', onEvent);
  return {
    history,
    hasData: () => !history.empty,
    stop: () => window.removeEventListener('deviceorientation', onEvent),
  };
}

/** Resolves true once real sensor data arrives (desktops usually never send any). */
export function waitForOrientation(t: OrientationTracker, ms = 1500) {
  return new Promise<boolean>((resolve) => {
    const start = performance.now();
    const tick = () => {
      if (t.hasData()) return resolve(true);
      if (performance.now() - start > ms) return resolve(false);
      setTimeout(tick, 100);
    };
    tick();
  });
}
