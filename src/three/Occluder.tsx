import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { vision } from '../ar/vision';

/**
 * Screen area (uv 0..1 from the top-left) where the 3D scene must stay visible even though a
 * hand is there – e.g. the pet sitting on a child's palm is in front of that palm.
 */
export const occlusionHole = { on: false, x: 0.5, y: 0.5, rx: 0.1, ry: 0.1 };

/**
 * Lets real people and hands appear IN FRONT of the pet world.
 * Drawn last, it fades the 3D picture out wherever the vision mask says a person or hand is,
 * so the real camera image (video underneath, or the AR passthrough) shows through at full
 * resolution with soft edges.
 */
export function Occluder() {
  const { mesh, tex, mat } = useMemo(() => {
    const tex = new THREE.CanvasTexture(vision.mask);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    const mat = new THREE.ShaderMaterial({
      uniforms: { tMask: { value: tex }, uScale: { value: new THREE.Vector2(1, 1) }, uOffset: { value: new THREE.Vector2() }, uTexel: { value: new THREE.Vector2(1 / 256, 1 / 256) }, uHole: { value: new THREE.Vector4(0.5, 0.5, 0, 0) } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tMask;
        uniform vec2 uScale, uOffset, uTexel;
        uniform vec4 uHole;
        varying vec2 vUv;
        void main() {
          vec2 img = vec2(vUv.x, 1.0 - vUv.y) * uScale + uOffset;
          if (img.x < 0.0 || img.y < 0.0 || img.x > 1.0 || img.y > 1.0) discard;
          vec2 t = vec2(img.x, 1.0 - img.y);
          // 9-tap tent blur (about 1.5 mask pixels) so the upscaled cut-out edge is smooth, not stair-stepped.
          vec2 o = uTexel * 1.5;
          float a = texture2D(tMask, t).a * 0.25;
          a += (texture2D(tMask, t + vec2(o.x, 0.0)).a + texture2D(tMask, t - vec2(o.x, 0.0)).a + texture2D(tMask, t + vec2(0.0, o.y)).a + texture2D(tMask, t - vec2(0.0, o.y)).a) * 0.125;
          a += (texture2D(tMask, t + o).a + texture2D(tMask, t - o).a + texture2D(tMask, t + vec2(o.x, -o.y)).a + texture2D(tMask, t + vec2(-o.x, o.y)).a) * 0.0625;
          // Re-sharpen the middle of the edge a little so it doesn't look hazy.
          a = smoothstep(0.08, 0.92, a);
          if (uHole.z > 0.0) {
            vec2 d = (vec2(vUv.x, 1.0 - vUv.y) - uHole.xy) / uHole.zw;
            a *= smoothstep(0.8, 1.0, length(d));
          }
          gl_FragColor = vec4(0.0, 0.0, 0.0, a);
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      // result = destination * (1 - mask): erases both colour and alpha where people are.
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 10000;
    mesh.raycast = () => undefined;
    return { mesh, tex, mat };
  }, []);
  useEffect(
    () => () => {
      tex.dispose();
      mat.dispose();
      mesh.geometry.dispose();
    },
    [tex, mat, mesh],
  );

  const seen = useRef(-1);
  const size = useRef('');
  useFrame(() => {
    mesh.visible = vision.running && vision.mask.width > 0;
    if (!mesh.visible) return;
    if (vision.maskVersion !== seen.current) {
      seen.current = vision.maskVersion;
      // The GPU texture can't grow in place: reallocate it when the mask size changes.
      const s = `${vision.mask.width}x${vision.mask.height}`;
      if (s !== size.current) {
        size.current = s;
        tex.dispose();
      }
      tex.needsUpdate = true;
      mat.uniforms.uTexel.value.set(1 / Math.max(1, vision.mask.width), 1 / Math.max(1, vision.mask.height));
    }
    mat.uniforms.uScale.value.set(vision.uvScale[0], vision.uvScale[1]);
    mat.uniforms.uOffset.value.set(vision.uvOffset[0], vision.uvOffset[1]);
    const h = occlusionHole;
    mat.uniforms.uHole.value.set(h.x, h.y, h.on ? h.rx : 0, h.on ? h.ry : 1);
  });
  return <primitive object={mesh} />;
}
