import * as THREE from 'three';
import { biteShapes, MAX_BITES } from './bites';

/**
 * Food that can be bitten. The shader cuts round holes out of the model, so any food works without
 * extra models. Looking into a hole you see the back of the skin: those pixels are painted as the
 * inside of the food, shaded like the hollow a mouth leaves. Piles of grain lose whole grains instead.
 */
export interface Edible {
  object: THREE.Object3D;
  /** Shows the first `count` of `total` bites. `yaw` = how far the food is turned, so bites face the player. */
  bite(count: number, total: number, yaw: number): void;
  reset(): void;
}

const VERTEX_PARS = /* glsl */ `
  uniform mat4 uToFood;
  varying vec3 vFood;`;

const VERTEX = /* glsl */ `
#ifdef USE_INSTANCING
  vFood = (uToFood * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; // a grain is eaten whole or not at all
#else
  vFood = (uToFood * vec4(transformed, 1.0)).xyz;
#endif`;

const FRAGMENT_PARS = /* glsl */ `
  uniform vec4 uBites[${MAX_BITES}];
  uniform int uBiteCount;
  uniform bool uGrains;
  uniform vec3 uInside, uEye;
  varying vec3 vFood;`;

const CUT = /* glsl */ `
  float skin = 1.0;
  for (int i = 0; i < uBiteCount; i++) skin = min(skin, distance(vFood, uBites[i].xyz) - uBites[i].w);
  if (skin < 0.0) discard;`;

const PAINT = /* glsl */ `
  if (!gl_FrontFacing) {
    // Where does this line of sight leave the bitten hollow? That is the surface to paint.
    vec3 dir = normalize(vFood - uEye), hollow = vec3(0.0);
    float far = -1.0;
    for (int i = 0; i < uBiteCount; i++) {
      vec3 oc = uEye - uBites[i].xyz;
      float b = dot(oc, dir), h = b * b - dot(oc, oc) + uBites[i].w * uBites[i].w;
      if (h > 0.0 && sqrt(h) - b > far) {
        far = sqrt(h) - b;
        hollow = -(oc + dir * far) / uBites[i].w;
      }
    }
    if (far < 0.0) discard;
    outgoingLight = uInside * (0.72 + 0.3 * max(0.0, dot(hollow, vec3(0.3, 0.82, 0.48))));
  } else if (!uGrains) outgoingLight = mix(uInside * 1.05, outgoingLight, smoothstep(0.003, 0.009, skin));`;

/** Gives `object` its own materials with bite marks. `inside` = colour under the skin. */
export function makeEdible(object: THREE.Object3D, inside: string): Edible {
  object.updateMatrixWorld(true);
  const toRoot = object.matrixWorld.clone().invert();
  const box = new THREE.Box3().setFromObject(object).applyMatrix4(toRoot);
  const bites = Array.from({ length: MAX_BITES }, () => new THREE.Vector4());
  const count = { value: 0 };
  let grains = false;

  object.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const instanced = !!(m as THREE.InstancedMesh).isInstancedMesh;
    grains ||= instanced;
    const toFood = toRoot.clone().multiply(m.matrixWorld);
    const eye = new THREE.Vector3(), inverse = new THREE.Matrix4();
    const own = (src: THREE.Material) => {
      const mat = src.clone();
      mat.userData = {};
      // Not copied by clone(), but models without normals need it.
      Object.assign(mat, { flatShading: !!(src as THREE.MeshStandardMaterial).flatShading });
      mat.side = instanced ? THREE.FrontSide : THREE.DoubleSide;
      mat.onBeforeCompile = (sh, renderer) => {
        src.onBeforeCompile(sh, renderer);
        Object.assign(sh.uniforms, { uToFood: { value: toFood }, uBites: { value: bites }, uBiteCount: count, uGrains: { value: instanced }, uInside: { value: new THREE.Color(inside) }, uEye: { value: eye } });
        sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX_PARS}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX}`);
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
          .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${CUT}`)
          .replace('#include <opaque_fragment>', `${PAINT}\n#include <opaque_fragment>`);
      };
      mat.customProgramCacheKey = () => `edible-v1|${src.customProgramCacheKey()}`;
      return mat;
    };
    m.material = Array.isArray(m.material) ? m.material.map(own) : own(m.material);
    m.onBeforeRender = (_r, _s, camera) => {
      eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse.copy(m.matrixWorld).invert()).applyMatrix4(toFood);
    };
  });

  return {
    object,
    bite(n, total, yaw) {
      const shapes = biteShapes(box, n, total, grains);
      const c = Math.cos(yaw), s = Math.sin(yaw);
      shapes.forEach((b, i) => bites[i].set(b.x * c - b.z * s, b.y, b.x * s + b.z * c, b.r));
      count.value = shapes.length;
    },
    reset() {
      count.value = 0;
    },
  };
}
