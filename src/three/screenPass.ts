import * as THREE from 'three';

const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
// One big triangle: phone GPUs draw it without the seam two triangles would leave.
const triangle = new THREE.BufferGeometry();
triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
triangle.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(triangle);
mesh.frustumCulled = false;
scene.add(mesh);

/** Runs a full-picture shader into `target`, also in the middle of a WebXR frame. */
export function runPass(gl: THREE.WebGLRenderer, material: THREE.Material, target: THREE.WebGLRenderTarget) {
  const before = gl.getRenderTarget(), xr = gl.xr.enabled;
  mesh.material = material;
  gl.xr.enabled = false; // draw with our own camera, not the XR one
  gl.setRenderTarget(target);
  gl.render(scene, camera);
  gl.setRenderTarget(before);
  gl.xr.enabled = xr;
}

export const passMaterial = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ uniforms, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader, depthTest: false, depthWrite: false, blending: THREE.NoBlending });

/** Copies a camera picture, averaging 4 spots so shrinking doesn't make it speckled. */
export class CameraCopy {
  private readonly material = passMaterial(
    /* glsl */ `
      uniform sampler2D tCam;
      uniform vec2 uSpread;
      uniform float uFlip;
      varying vec2 vUv;
      void main() {
        vec2 p = vec2(vUv.x, mix(vUv.y, 1.0 - vUv.y, uFlip));
        vec2 s = uSpread, t = vec2(s.x, -s.y);
        gl_FragColor = vec4((texture2D(tCam, p + s).rgb + texture2D(tCam, p - s).rgb + texture2D(tCam, p + t).rgb + texture2D(tCam, p - t).rgb) * 0.25, 1.0);
      }`,
    { tCam: { value: null }, uSpread: { value: new THREE.Vector2() }, uFlip: { value: 0 } },
  );

  /** `topFirst` writes the top row first, the order pictures are read back in. */
  run(gl: THREE.WebGLRenderer, source: THREE.Texture, target: THREE.WebGLRenderTarget, topFirst = false) {
    const u = this.material.uniforms;
    u.tCam.value = source;
    u.uSpread.value.set(0.25 / target.width, 0.25 / target.height);
    u.uFlip.value = topFirst ? 1 : 0;
    runPass(gl, this.material, target);
    u.tCam.value = null;
  }

  dispose() {
    this.material.dispose();
  }
}

export const pictureTarget = (w = 4, h = 4) => new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
