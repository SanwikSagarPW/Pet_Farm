import * as THREE from 'three';
import { SCENES } from './scenes.js';

/**
 * Renders a backdrop like a photo of a model set: hundreds of pictures are averaged, each with the
 * camera moved a little inside its lens (soft background) and the lights moved a little too (soft
 * shadows, and darker corners where little sky is seen).
 */
const FOV = 50, EYE = 1.8, PITCH = 6.5, FOCUS = 8.5, LENS = 0.05;

window.renderBackdrop = (name, W, H, samples) => {
  const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true });
  renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.getContext().getExtension('EXT_color_buffer_float');
  renderer.getContext().getExtension('EXT_float_blend');

  const scene = new THREE.Scene();
  const half = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  /** Spot on the ground: u = -1..1 across the picture, d = distance from the camera. */
  const at = (u, d, y = 0) => new THREE.Vector3(u * d * half * (W / H), y, -d);
  const look = SCENES[name]({ scene, at, wide: W > H });

  const camera = new THREE.PerspectiveCamera(FOV, W / H, 0.1, 400);
  camera.rotation.x = -THREE.MathUtils.degToRad(PITCH);
  const right = new THREE.Vector3(1, 0, 0), up = new THREE.Vector3(0, 1, 0).applyEuler(camera.rotation);

  const light = (size) => {
    const l = new THREE.DirectionalLight();
    l.castShadow = true;
    l.shadow.mapSize.set(size, size);
    const reach = W > H ? 19 : 14;
    Object.assign(l.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 90 });
    l.shadow.normalBias = 0.03;
    l.shadow.bias = -0.0004;
    l.target.position.set(0, 0, -11);
    scene.add(l, l.target);
    return l;
  };
  const sun = light(4096), dome = light(2048);
  scene.add(new THREE.HemisphereLight(look.sky, look.bounce, look.ambient ?? 0.55));
  sun.color.set(look.sunColor);
  sun.intensity = look.sun;
  dome.color.set(look.sky);
  dome.intensity = look.dome;
  const sunDir = new THREE.Vector3(...look.sunFrom).normalize();

  const one = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType });
  const sum = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType, depthBuffer: false });
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = (fragmentShader, uniforms, extra = {}) => {
    const vertexShader = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms, fragmentShader, vertexShader, depthTest: false, depthWrite: false, ...extra }));
    m.frustumCulled = false;
    return m;
  };
  const add = pass(
    'varying vec2 vUv; uniform sampler2D t; uniform float k; void main(){ gl_FragColor = vec4(min(texture2D(t, vUv).rgb, vec3(6.0)) * k, 1.0); }',
    { t: { value: one.texture }, k: { value: 1 / samples } },
    { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor },
  );
  const show = pass(
    `varying vec2 vUv; uniform sampler2D t; uniform float e;
    void main(){
      vec3 c = texture2D(t, vUv).rgb * e;
      c = mix(c, 1.0 - exp(-c * 1.25), smoothstep(0.35, 1.1, c)); // highlights roll off softly
      gl_FragColor = vec4(mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), 1.0);
    }`,
    { t: { value: sum.texture }, e: { value: look.exposure ?? 1 } },
  );

  // Evenly spread sequences need fewer samples than random numbers.
  const seq = (i, k) => (0.5 + i * k) % 1;
  const f = H / 2 / half;
  const dir = new THREE.Vector3();
  renderer.setRenderTarget(sum);
  renderer.clear();
  renderer.autoClear = false;
  for (let i = 0; i < samples; i++) {
    const r = Math.sqrt(seq(i, 0.7548776662)) * LENS, a = seq(i, 0.569840291) * Math.PI * 2;
    const ax = Math.cos(a) * r, ay = Math.sin(a) * r;
    camera.position.set(0, EYE, 0).addScaledVector(right, ax).addScaledVector(up, ay);
    camera.setViewOffset(W, H, seq(i, 0.8191725134) - 0.5 - (ax * f) / FOCUS, seq(i, 0.6710436067) - 0.5 + (ay * f) / FOCUS, W, H);
    dir.set(seq(i, 0.8566748839) - 0.5, seq(i, 0.7338918566) - 0.5, seq(i, 0.628706721) - 0.5).multiplyScalar(0.09);
    sun.position.copy(sunDir).add(dir).normalize().multiplyScalar(45).add(sun.target.position);
    const y = Math.sqrt(1 - seq(i, 0.6180339887) * 0.96), q = seq(i, 0.4142135624) * Math.PI * 2, s = Math.sqrt(1 - y * y);
    dome.position.set(Math.cos(q) * s, y, Math.sin(q) * s).multiplyScalar(45).add(dome.target.position);
    renderer.setRenderTarget(one);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(sum);
    renderer.render(add, flat);
  }
  renderer.setRenderTarget(null);
  renderer.render(show, flat);
  const url = renderer.domElement.toDataURL('image/webp', 0.8);
  renderer.dispose();
  renderer.forceContextLoss();
  return url;
};
