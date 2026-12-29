import { onFrame, ORDER } from '../frameLoop';
import { quality } from '../quality';

/**
 * Which camera picture is on screen: `count` goes up with every new one, `at` is when the camera
 * took it (performance.now() time). Vision, motion sensors and hands all line up with this.
 * `stamp` is when the browser got it: `delay` ms later (a typical phone, until delay.ts has measured it).
 */
export const picture = { at: 0, count: 0, stamp: 0, delay: 45 };

let stopWatching: (() => void) | null = null;

function watchPicture(video: HTMLVideoElement) {
  let live = true;
  let heard = -Infinity;
  let shown = -1;
  const show = (stamp: number) => {
    shown = video.currentTime;
    picture.stamp = stamp;
    picture.at = stamp - picture.delay;
    picture.count++;
  };
  // Tells exactly when the camera delivers a picture, so nothing is analysed twice or late.
  const listen = () =>
    video.requestVideoFrameCallback((now, info) => {
      if (!live) return;
      heard = now;
      const captured = info.captureTime ?? NaN;
      show(Math.abs(now - captured) < 300 ? captured : now);
      listen();
    });
  if ('requestVideoFrameCallback' in video) listen();
  const stop = onFrame(ORDER.picture, (now) => {
    if (now - heard > 300 && video.readyState >= 2 && video.currentTime !== shown) show(now);
  });
  return () => {
    live = false;
    stop();
  };
}

/**
 * Lets the phone's camera chip (ISP) do the work: it scales the picture, and keeps focus,
 * exposure and colours right by itself. `resizeMode: 'none'` picks a size the chip delivers
 * directly, otherwise the browser may rescale every frame on the processor.
 */
async function openCamera() {
  const stream = await requestCamera(mainLens ? { deviceId: { exact: mainLens } } : { facingMode: { ideal: 'environment' } }).catch((e) => {
    if (!mainLens) throw e;
    mainLens = '';
    return requestCamera({ facingMode: { ideal: 'environment' } });
  });
  const track = stream.getVideoTracks()[0];
  const modes = automatic(track);
  if (Object.keys(modes).length) await track.applyConstraints({ advanced: [modes as MediaTrackConstraintSet] }).catch(() => undefined);
  return stream;
}

function requestCamera(which: MediaTrackConstraints) {
  const { width, height, fps } = quality.camera;
  const video: MediaTrackConstraints & { resizeMode?: ConstrainDOMString } = { ...which, width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: fps, max: fps }, resizeMode: { ideal: 'none' } };
  return navigator.mediaDevices.getUserMedia({ audio: false, video });
}

/** Everything this camera can keep right by itself. Always sent together: each request replaces the one before. */
export function automatic(track: MediaStreamTrack) {
  const can = (track.getCapabilities?.() ?? {}) as Record<string, unknown>;
  const modes: Record<string, string> = {};
  for (const mode of ['focusMode', 'exposureMode', 'whiteBalanceMode']) {
    const options = can[mode];
    if (Array.isArray(options) && options.includes('continuous')) modes[mode] = 'continuous';
  }
  return modes;
}

/** The main back camera, once we know the browser's own choice was a lens that can't focus. */
let mainLens = '';

/**
 * Some Android phones hand out their wide-angle lens, which can't focus and leaves a near hand blurry.
 * Returns the main back camera (the lowest number) when that is a different one, else null.
 */
async function betterLens(track: MediaStreamTrack) {
  const { focusMode } = (track.getCapabilities?.() ?? {}) as { focusMode?: string[] };
  if (mainLens || !focusMode?.length || focusMode.includes('continuous')) return null;
  const number = (d: MediaDeviceInfo) => Number(/^camera2? (\d+), facing back/.exec(d.label)?.[1] ?? NaN);
  const back = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && !Number.isNaN(number(d))).sort((a, b) => number(a) - number(b));
  return back.length && back[0].deviceId !== track.getSettings().deviceId ? back[0].deviceId : null;
}

async function attach(video: HTMLVideoElement, stream: MediaStream) {
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  await video.play();
  if (!video.videoWidth) await new Promise((r) => video.addEventListener('loadedmetadata', r, { once: true }));
}

/** Opens the back camera. Callers must call stopCamera() when done. */
export async function startCamera(video: HTMLVideoElement): Promise<void> {
  stopCamera(video);
  await attach(video, await openCamera());
  const first = video.srcObject as MediaStream;
  const lens = await betterLens(first.getVideoTracks()[0]).catch(() => null);
  if (lens && video.srcObject === first) {
    // Phones open one back camera at a time.
    first.getTracks().forEach((t) => t.stop());
    mainLens = lens;
    await attach(video, await openCamera());
  }
  const unwatch = watchPicture(video);
  // Phones take the camera away for calls and other apps: get it back when the game is visible again.
  let reopening = false;
  const revive = async () => {
    const stream = video.srcObject as MediaStream | null;
    if (document.hidden || reopening || !stream) return;
    if (stream.getVideoTracks()[0]?.readyState !== 'ended') {
      if (video.paused) await video.play().catch(() => undefined);
      return;
    }
    reopening = true;
    try {
      const fresh = await openCamera();
      if (video.srcObject === stream) await attach(video, fresh);
      else fresh.getTracks().forEach((t) => t.stop()); // AR was closed meanwhile
    } catch (e) {
      console.warn('Camera could not be reopened', e);
    }
    reopening = false;
  };
  document.addEventListener('visibilitychange', revive);
  stopWatching = () => {
    unwatch();
    document.removeEventListener('visibilitychange', revive);
  };
}

export function stopCamera(video: HTMLVideoElement | null) {
  stopWatching?.();
  stopWatching = null;
  if (!video) return;
  (video.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
  video.pause();
  video.srcObject = null;
}

export function cameraErrorMessage(e: unknown): string {
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera permission was not given. You can still play in 3D!';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found. You can still play in 3D!';
  if (name === 'NotReadableError') return 'The camera is busy in another app. You can still play in 3D!';
  return 'The camera could not start. You can still play in 3D!';
}
