import { useThree } from '@react-three/fiber';
import { useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import { geo, mesh, toon } from './toon';

export function Lights() {
  return (
    <>
      <hemisphereLight args={['#ffffff', '#b9a27f', 1.9]} />
      <directionalLight position={[2, 4, 3]} intensity={2.1} color="#fff4e0" />
    </>
  );
}

/** Frames the stage for the normal 3D mode, leaving room for the top bar/hint and bottom tray. */
export function useStageCamera(petHeight: number, uiTopPx = 140, uiBottomPx = 150) {
  const { camera, size } = useThree();
  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.fov = 40;
    cam.near = 0.05;
    cam.far = 60;
    const aspect = size.width / Math.max(1, size.height);
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const usable = Math.max(0.35, (size.height - uiTopPx - uiBottomPx) / size.height);
    // Stage spans x ≈ -0.45…0.8 and, seen from above, about petHeight + 0.5 tall.
    const dW = 0.68 / (tanHalf * aspect);
    const dH = (petHeight * 0.5 + 0.3) / (tanHalf * usable);
    const d = Math.max(dW, dH);
    const shiftPx = (uiBottomPx - uiTopPx) / 2;
    const shift = (shiftPx / size.height) * 2 * d * tanHalf;
    const target = new THREE.Vector3(0.16, petHeight * 0.4 - shift, 0.15);
    const elev = THREE.MathUtils.degToRad(24);
    cam.position.set(target.x, target.y + Math.sin(elev) * d, target.z + Math.cos(elev) * d);
    cam.lookAt(target);
    cam.updateProjectionMatrix();
  }, [camera, size, petHeight, uiTopPx, uiBottomPx]);
}

/** A small grassy island for the normal 3D mode (hidden in AR so the real world shows). */
export function Environment() {
  const scene = useMemo(() => {
    const g = new THREE.Group();
    const ground = new THREE.Mesh(geo.cylinder(1, 40), toon('#A8D89A'));
    ground.scale.set(3.2, 0.2, 3.2);
    ground.position.y = -0.16; // sits just under the pet area's grass
    const rim = new THREE.Mesh(geo.cylinder(1, 40), toon('#C9A27A'));
    rim.scale.set(3.25, 0.35, 3.25);
    rim.position.y = -0.36;
    g.add(ground, rim);
    // flowers
    const flower = new THREE.InstancedMesh(geo.sphere(8), toon('#FFFFFF'), 26);
    const m = new THREE.Matrix4();
    const colors = ['#F18C7B', '#F5CB69', '#FFFFFF', '#8DC9E8'];
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + (i % 3) * 0.3;
      const r = 1.7 + (i % 4) * 0.3;
      m.compose(new THREE.Vector3(Math.cos(a) * r, -0.03, Math.sin(a) * r), new THREE.Quaternion(), new THREE.Vector3(0.05, 0.035, 0.05));
      flower.setMatrixAt(i, m);
      flower.setColorAt(i, new THREE.Color(colors[i % colors.length]));
    }
    g.add(flower);
    // trees and bushes in the background
    g.add(mesh(geo.sphere(), '#7DBB72', [-2.0, 0.1, -1.6], [0.4, 0.35, 0.35]), mesh(geo.sphere(), '#8FC883', [-1.6, 0.05, -2.0], [0.3, 0.26, 0.26]));
    g.add(mesh(geo.sphere(), '#7DBB72', [2.1, 0.08, -1.3], [0.35, 0.3, 0.32]));
    g.add(mesh(geo.cylinder(), '#A47551', [1.6, 0.3, -2.3], [0.09, 0.9, 0.09]), mesh(geo.sphere(), '#6FAF64', [1.6, 0.95, -2.3], [0.5, 0.46, 0.5]));
    g.add(mesh(geo.cylinder(), '#A47551', [-2.3, 0.25, -0.8], [0.08, 0.8, 0.08]), mesh(geo.sphere(), '#7DBB72', [-2.3, 0.85, -0.8], [0.42, 0.4, 0.42]));
    return g;
  }, []);
  return <primitive object={scene} />;
}
