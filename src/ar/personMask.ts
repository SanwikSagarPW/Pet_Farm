/**
 * Keeps real people in front of the virtual pet world. A small on-device model finds the
 * people in the camera picture and a copy of the video, cut out to just those people, is
 * drawn above the 3D view. Nothing leaves the device. The model and runtime are only
 * downloaded when AR starts on a connection that can afford it.
 */
import type { ImageSegmenter } from '@mediapipe/tasks-vision';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const MODEL = `${import.meta.env.BASE_URL}models/selfie_segmenter.tflite`;

/** Skip on data-saver, very slow connections and low-end phones, where it would hurt more than help. */
export function personCutoutAllowed() {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number };
  if (nav.connection?.saveData || /(^|-)2g$/.test(nav.connection?.effectiveType ?? '')) return false;
  return (nav.hardwareConcurrency ?? 4) > 2 && (nav.deviceMemory ?? 4) >= 2;
}

/** Starts drawing the person cut-out onto `canvas`. Returns a function that stops it. */
export async function startPersonCutout(video: HTMLVideoElement, canvas: HTMLCanvasElement): Promise<() => void> {
  const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(WASM);
  const segmenter: ImageSegmenter = await ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL },
    runningMode: 'VIDEO',
    outputCategoryMask: true,
    outputConfidenceMasks: false,
  });

  const ctx = canvas.getContext('2d')!;
  const maskCanvas = document.createElement('canvas');
  const maskCtx = maskCanvas.getContext('2d')!;
  let stopped = false;
  let timer = 0;
  let lastVideoTime = -1;

  const tick = () => {
    if (stopped) return;
    timer = window.setTimeout(tick, 66); // ~15 frames per second is plenty for a cut-out
    if (video.readyState < 2 || video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;
    try {
      const result = segmenter.segmentForVideo(video, performance.now());
      const mask = result.categoryMask;
      if (!mask) return;
      const w = mask.width, h = mask.height;
      const data = mask.getAsUint8Array();
      if (maskCanvas.width !== w) {
        maskCanvas.width = w;
        maskCanvas.height = h;
      }
      const img = maskCtx.createImageData(w, h);
      for (let i = 0; i < data.length; i++) img.data[i * 4 + 3] = data[i] ? 0 : 255;
      maskCtx.putImageData(img, 0, 0);
      mask.close();

      if (canvas.width !== video.videoWidth) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }
      // The model labels people as category 0 and the background as 1, so keep the zeros.
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(maskCanvas, 0, 0, canvas.width, canvas.height);
    } catch (e) {
      console.warn('Person cut-out stopped', e);
      stopped = true;
    }
  };
  tick();

  return () => {
    stopped = true;
    clearTimeout(timer);
    segmenter.close();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };
}
