/** Feature checks for what the game needs from the browser. */
let webgl2: boolean | null = null;

/** three.js needs WebGL 2 (Chrome 56+, Firefox 51+, Safari 15+, Samsung Internet 7+). */
export function hasWebGL2(): boolean {
  if (webgl2 === null) {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2');
      webgl2 = !!gl;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      webgl2 = false;
    }
  }
  return webgl2;
}
