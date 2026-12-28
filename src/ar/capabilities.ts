/** Which AR experiences this device/browser can run. Never throws. */
export interface ARSupport {
  secure: boolean;
  webxr: boolean;
  camera: boolean;
  /** Motion sensors + camera: marker-free "Floor AR" (works on iOS too). */
  surface: boolean;
  /** Usable modes, best first. Empty when the device can't do AR at all. */
  modes: ARMode[];
  /** True when the best mode must be started from a tap (WebXR session, iOS motion permission). */
  needsGesture: boolean;
}

export type ARMode = 'webxr' | 'surface' | 'camera';

let cached: Promise<ARSupport> | null = null;

async function hasCameraDevice() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    // Labels are hidden before permission, but a device list with no video input means no camera.
    return devices.length === 0 || devices.some((d) => d.kind === 'videoinput');
  } catch {
    return true;
  }
}

/** A real motion sensor exists on phones/tablets; desktops expose the event but never fire it. */
function likelyHasMotionSensors() {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return false;
  const touch = navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
  const mobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return touch && mobileUA;
}

export function detectAR(): Promise<ARSupport> {
  cached ??= (async () => {
    const secure = typeof window !== 'undefined' && window.isSecureContext;
    const camera = secure && !!navigator.mediaDevices?.getUserMedia && (await hasCameraDevice());
    let webxr = false;
    try {
      webxr = secure && !!navigator.xr && (await navigator.xr.isSessionSupported('immersive-ar'));
    } catch {
      webxr = false;
    }
    const surface = camera && likelyHasMotionSensors();
    const modes: ARMode[] = [];
    // Floor AR first: Chrome runs WebXR with a fixed focus that pages can't change, so near hands are blurry there.
    if (surface) modes.push('surface');
    if (webxr) modes.push('webxr');
    if (camera) modes.push('camera');
    const DOE = typeof window !== 'undefined' ? (window.DeviceOrientationEvent as { requestPermission?: unknown } | undefined) : undefined;
    const needsGesture = modes[0] === 'webxr' || (modes[0] === 'surface' && typeof DOE?.requestPermission === 'function');
    return { secure, webxr, camera, surface, modes, needsGesture };
  })();
  return cached;
}
export const MODE_INFO: Record<ARMode, { title: string; kid: string; honest: string }> = {
  webxr: {
    title: 'Real AR',
    kid: 'Put your pet on the floor or a table!',
    honest: 'Finds real flat surfaces with WebXR. Your pet stays in place, even when you walk around.',
  },
  surface: {
    title: 'Floor AR',
    kid: 'Point at the floor or a table and place your pet!',
    honest: "Uses the phone's motion sensors – no picture to print. Your pet stays put when you turn the phone, but walking around isn't tracked. Pick Floor or Table for the best size.",
  },
  camera: {
    title: 'Camera Play',
    kid: 'See your pet with the camera!',
    honest: "Shows your pet over the camera picture. It doesn't stick to the real world – move it with the buttons.",
  },
};
