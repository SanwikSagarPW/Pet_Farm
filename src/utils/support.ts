/** Feature checks for what the game needs from the browser. */
let probed: { webgl2: boolean; gpu: string } | null = null;

/** Opens one throwaway WebGL context (they are slow to create on phones) and answers both questions with it. */
function probe() {
  if (probed) return probed;
  probed = { webgl2: false, gpu: '' };
  try {
    const canvas = document.createElement('canvas');
    const gl2 = canvas.getContext('webgl2');
    const gl = gl2 ?? canvas.getContext('webgl');
    if (!gl) return probed;
    probed.webgl2 = !!gl2;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    probed.gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext(); // give it straight back
  } catch {
    /* answered with what is known so far */
  }
  return probed;
}

/** three.js needs WebGL 2 (Chrome 56+, Firefox 51+, Safari 15+, Samsung Internet 7+). */
export const hasWebGL2 = () => probe().webgl2;

/** Graphics chip name, '' where the browser hides it. */
export const gpuName = () => probe().gpu;
