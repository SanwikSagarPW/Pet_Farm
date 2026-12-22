import { quality } from '../quality';

/** Opens the back camera. Callers must call stopCamera() when done. */
export async function startCamera(video: HTMLVideoElement): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: quality.camera.width }, height: { ideal: quality.camera.height }, frameRate: { ideal: 30, max: 30 } },
  });
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  await video.play();
  if (!video.videoWidth) await new Promise((r) => video.addEventListener('loadedmetadata', r, { once: true }));
  return stream;
}

export function stopCamera(video: HTMLVideoElement | null, stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
  if (video) {
    video.pause();
    video.srcObject = null;
  }
}

export function cameraErrorMessage(e: unknown): string {
  const name = (e as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera permission was not given. You can still play in 3D!';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found. You can still play in 3D!';
  if (name === 'NotReadableError') return 'The camera is busy in another app. You can still play in 3D!';
  return 'The camera could not start. You can still play in 3D!';
}
