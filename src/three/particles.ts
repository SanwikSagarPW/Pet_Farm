import * as THREE from 'three';
import { heartTexture, sleepTexture, sparkleTexture } from './sprites';
import { geo, toonGradient } from './toon';

/**
 * Small things that fly about. Their whole path is a formula in the vertex shader, so the page only
 * sets the time each frame: nothing is simulated or uploaded while they move, and each group is one draw call.
 * There are just two shaders (solid bits and pictures), so there is little to compile.
 */

const still = <T extends THREE.Mesh>(m: T) => {
  m.frustumCulled = false; // the shader moves the points, so three.js can't know where they are
  m.raycast = () => undefined;
  return m;
};

// ---------------------------------------- Solid bits ----------------------------------------

const PATHS = { crumbs: 0, spray: 1, trail: 2 } as const;

const SOLID_PARS = /* glsl */ `
  uniform float uTime, uCount;
  uniform int uPath;
  uniform vec3 uFrom, uTo;
  attribute vec4 aStart; // where from, and when
  attribute vec4 aSpeed; // how fast, and for how long
  attribute vec2 aShape; // size, and starting angle
`;

const SOLID_PLACE = /* glsl */ `
  float i = float(gl_InstanceID);
  vec3 place = vec3(0.0);
  float size = 0.0;
  mat3 turn = mat3(1.0);
  if (uPath == ${PATHS.crumbs}) {
    float age = uTime - aStart.w, left = aSpeed.w - age;
    if (age >= 0.0 && left > 0.0) {
      // Falls under gravity, hits the ground, makes one small bounce and slides to a stop.
      const float FLOOR = 0.01;
      float vy = aSpeed.y;
      float hit = (vy + sqrt(vy * vy + 5.2 * max(0.0, aStart.y - FLOOR))) / 2.6;
      float t = min(age, hit), after = age - t;
      float up = 0.25 * (2.6 * hit - vy);
      float hop = min(after, up / 1.3);
      place = aStart.xyz + aSpeed.xyz * t;
      place.y -= 1.3 * t * t;
      if (after > 0.0) place.y = FLOOR + up * hop - 1.3 * hop * hop;
      place.xz += aSpeed.xz * (0.4 * hop + 0.16 * (after - hop));
      size = aShape.x * min(1.0, left / 0.3);
      float a = aShape.y + age * 8.0, b = a * 0.7;
      turn = mat3(1.0, 0.0, 0.0, 0.0, cos(a), sin(a), 0.0, -sin(a), cos(a)) * mat3(cos(b), 0.0, -sin(b), 0.0, 1.0, 0.0, sin(b), 0.0, cos(b));
    }
  } else if (uPath == ${PATHS.spray}) {
    // Drops arch outwards from a slowly turning nozzle.
    float k = fract(uTime * 1.6 + i / uCount), a = i / uCount * 6.28318531 + uTime * 2.0;
    place = vec3(cos(a) * k * 0.28, 0.12 + sin(k * 3.14159265) * 0.3, sin(a) * k * 0.28);
    size = 0.02;
  } else {
    // Dots hopping from one spot to another, small at both ends.
    float k = fract(uTime * 0.6 + i / uCount), s = sin(k * 3.14159265);
    place = mix(uFrom, uTo, k) + vec3(0.0, 0.05 + s * 0.25, 0.0);
    size = 0.025 * s + 0.005;
  }
`;

function solid(path: keyof typeof PATHS, shape: THREE.BufferGeometry, count: number, color = '#FFFFFF') {
  const g = new THREE.InstancedBufferGeometry();
  // Copies, so clearing these away never frees the shared shapes.
  g.setIndex(shape.index!.clone());
  g.setAttribute('position', shape.attributes.position.clone());
  g.setAttribute('normal', shape.attributes.normal.clone());
  const per = (name: string, size: number) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size);
    g.setAttribute(name, a);
    return a;
  };
  const colors = per('color', 3);
  const c = new THREE.Color(color);
  for (let i = 0; i < count; i++) colors.setXYZ(i, c.r, c.g, c.b);
  const own = path === 'crumbs' ? { start: per('aStart', 4), speed: per('aSpeed', 4), shape: per('aShape', 2) } : null;
  g.instanceCount = count;

  const uniforms = { uTime: { value: 0 }, uCount: { value: count }, uPath: { value: PATHS[path] }, uFrom: { value: new THREE.Vector3() }, uTo: { value: new THREE.Vector3() } };
  const mat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${SOLID_PARS}`)
      .replace('#include <beginnormal_vertex>', `${SOLID_PLACE}\n  vec3 objectNormal = turn * normal;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = place + turn * position * size;');
  };
  mat.customProgramCacheKey = () => 'solid-bits-v1';
  const mesh = still(new THREE.Mesh(g, mat));
  return { mesh, uniforms, colors, own };
}

/** Little food bits flying out of a bite. The caller moves `uTime` on. */
export const crumbCloud = (count: number) => solid('crumbs', geo.box(), count);

/** Water drops of a sprinkler. */
export const waterSpray = (count: number, color: string) => solid('spray', geo.sphere(6), count, color);

/** Dots that show the way from one spot to another. */
export function dotTrail(from: THREE.Vector3, to: THREE.Vector3, count = 3) {
  const t = solid('trail', geo.sphere(8), count);
  t.uniforms.uFrom.value.copy(from).setY(0);
  t.uniforms.uTo.value.copy(to).setY(0);
  return t;
}

// ----------------------------------------- Pictures -----------------------------------------

const PICTURE_VERTEX = /* glsl */ `
  uniform float uTime, uSize, uCount, uRate;
  uniform bool uBurst, uSoft;
  uniform vec3 uFrom, uGrow;
  uniform vec4 uMove; // spread, drift, wobble, rise
  attribute vec4 aSpeed;
  varying vec2 vUv;
  varying float vAlpha;
  void main() {
    float i = float(gl_InstanceID), size;
    vec3 place = uFrom;
    if (uBurst) {
      // Flies out from the middle, slowing down.
      float left = max(0.0, aSpeed.w - uTime);
      place += aSpeed.xyz * (1.0 - exp(-3.08 * uTime)) / 3.08;
      vAlpha = min(1.0, left * 1.5);
      size = left > 0.0 ? 0.6 + min(1.0, left) : 0.0;
    } else {
      // Floats up again and again, each one a little later than the one before.
      float k = fract(uTime * uRate + i / uCount), s = sin(k * 3.14159265);
      place += vec3((i - (uCount - 1.0) * 0.5) * uMove.x + k * uMove.y + sin(k * 6.0) * uMove.z, k * uMove.w, 0.0);
      vAlpha = uSoft ? s : 1.0 - k;
      size = dot(uGrow, vec3(1.0, k, s));
    }
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(place, 1.0);
    mv.xy += position.xy * size * uSize * length(modelMatrix[0].xyz);
    gl_Position = projectionMatrix * mv;
  }`;

const PICTURE_FRAGMENT = /* glsl */ `
  uniform sampler2D map;
  varying vec2 vUv;
  varying float vAlpha;
  void main() {
    gl_FragColor = texture2D(map, vUv);
    gl_FragColor.a *= vAlpha;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

interface Floating {
  /** Cycles per second. */
  rate: number;
  /** Gap between them; how far they drift sideways, wobble and rise. */
  move: [number, number, number, number];
  /** Size = a + b × progress + c × (small at both ends). */
  grow: [number, number, number];
  /** Fades in and out instead of only out. */
  soft: boolean;
}

function pictures(map: THREE.Texture, count: number, f?: Floating) {
  const quad = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(quad.index);
  g.setAttribute('position', quad.attributes.position);
  g.setAttribute('uv', quad.attributes.uv);
  const speed = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  g.setAttribute('aSpeed', speed);
  g.instanceCount = count;
  const uniforms = {
    map: { value: map },
    uTime: { value: 0 },
    uSize: { value: 1 },
    uCount: { value: count },
    uRate: { value: f?.rate ?? 0 },
    uBurst: { value: !f },
    uSoft: { value: !!f?.soft },
    uFrom: { value: new THREE.Vector3() },
    uGrow: { value: new THREE.Vector3(...(f?.grow ?? [0, 0, 0])) },
    uMove: { value: new THREE.Vector4(...(f?.move ?? [0, 0, 0, 0])) },
  };
  const mesh = still(new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms, vertexShader: PICTURE_VERTEX, fragmentShader: PICTURE_FRAGMENT, transparent: true, depthWrite: false })));
  mesh.visible = false;
  return { mesh, uniforms, speed };
}

/** Stars that pop out around a point. */
export const starBurst = (count: number) => pictures(sparkleTexture(), count);

/** Hearts rising above a happy pet. */
export const risingHearts = (move: Floating['move'] = [0.18, 0, 0, 0.35], rate = 0.7, grow: Floating['grow'] = [0.6, 0, 0.4]) => pictures(heartTexture(), 3, { rate, move, grow, soft: false });

/** "z z z" drifting away from a sleeping pet. */
export const sleepyZs = () => pictures(sleepTexture(), 3, { rate: 0.45, move: [0, 0.18, 0.03, 0.4], grow: [0.07, 0.09, 0], soft: true });
