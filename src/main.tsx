import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import './styles/index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// The game was updated while this tab was open and a screen's old code is gone: load the new version, once.
window.addEventListener('vite:preloadError', () => {
  if (sessionStorage.getItem('reloaded')) return;
  sessionStorage.setItem('reloaded', '1');
  location.reload();
});

// Cache the game after the first visit so later loads are instant, even on a slow or offline connection.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined));
  // On a good connection, quietly store the hand-tracking files for later (and for offline play).
  void navigator.serviceWorker.ready.then((reg) => {
    const c = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (c?.saveData || /2g|3g/.test(c?.effectiveType ?? '')) return;
    const files = ['mediapipe/vision_wasm_internal.js', 'mediapipe/vision_wasm_internal.wasm', 'models/hand_landmarker.task', 'models/selfie_segmenter.tflite'];
    setTimeout(() => reg.active?.postMessage({ type: 'warm', urls: files.map((f) => new URL(import.meta.env.BASE_URL + f, location.href).href) }), 5000);
  });
}
