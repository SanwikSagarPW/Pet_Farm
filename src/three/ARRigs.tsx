import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import * as THREE from 'three';
import { SURFACE_HEIGHT_M, useAR } from '../ar/arStore';
import type { OrientationTracker } from '../ar/orientation';
import type { XRHandles } from '../ar/webxr';
import { useStageCamera } from './Environment';
import { disposeObject } from './toon';

// ---------------------------------------------------------------------------------------
// Mode A – WebXR: hit-test a horizontal surface, place with a button, keep it anchored.
// ---------------------------------------------------------------------------------------
export function WebXRRig({ xr, petHeight, realHeightM, children }: { xr: XRHandles; petHeight: number; realHeightM: number; children: ReactNode }) {
  const { gl } = useThree();
  const stage = useRef<THREE.Group>(null!);
  const reticle = useMemo(() => {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.07, 0.09, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#FFFFFF' }));
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.02, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#83B98A' }));
    g.add(ring, dot);
    g.matrixAutoUpdate = false;
    g.visible = false;
    return g;
  }, []);
  useEffect(
    () => () =>
      reticle.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose();
      }),
    [reticle],
  );

  const lastHit = useRef<XRHitTestResult | null>(null);
  const anchor = useRef<XRAnchor | null>(null);
  const baseYaw = useRef(0);
  const placeRequest = useAR((s) => s.placeRequest);
  const placed = useAR((s) => s.placed);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), up: new THREE.Vector3() }), []);

  // Place the stage where the reticle is, facing the player.
  useEffect(() => {
    if (!placeRequest || !lastHit.current) return;
    const refSpace = gl.xr.getReferenceSpace();
    const pose = refSpace && lastHit.current.getPose(refSpace);
    if (!pose) return;
    const p = pose.transform.position;
    stage.current.position.set(p.x, p.y, p.z);
    const cam = gl.xr.getCamera().position;
    baseYaw.current = Math.atan2(cam.x - p.x, cam.z - p.z);
    anchor.current?.delete?.();
    anchor.current = null;
    lastHit.current
      .createAnchor?.()
      ?.then((a) => (anchor.current = a))
      .catch(() => undefined);
    useAR.getState().set({ placed: true });
  }, [placeRequest, gl]);

  useEffect(() => {
    if (!placed) {
      anchor.current?.delete?.();
      anchor.current = null;
    }
  }, [placed]);
  useEffect(() => () => anchor.current?.delete?.(), []);

  useFrame((_, __, frame?: XRFrame) => {
    if (!frame) return;
    const refSpace = gl.xr.getReferenceSpace();
    if (!refSpace) return;
    const { placed: isPlaced, rotation, sizeBoost, surfaceFound } = useAR.getState();

    if (!isPlaced && xr.hitSource) {
      let found = false;
      for (const hit of frame.getHitTestResults(xr.hitSource)) {
        const pose = hit.getPose(refSpace);
        if (!pose) continue;
        tmp.m.fromArray(pose.transform.matrix).decompose(tmp.p, tmp.q, tmp.s);
        // Only accept horizontal surfaces (floor, tables).
        if (tmp.up.set(0, 1, 0).applyQuaternion(tmp.q).y < 0.85) continue;
        reticle.matrix.fromArray(pose.transform.matrix);
        lastHit.current = hit;
        found = true;
        break;
      }
      reticle.visible = found;
      if (found !== surfaceFound) useAR.getState().set({ surfaceFound: found });
    } else reticle.visible = false;

    if (isPlaced && anchor.current && frame.trackedAnchors?.has(anchor.current)) {
      const pose = frame.getPose(anchor.current.anchorSpace, refSpace);
      if (pose) stage.current.position.set(pose.transform.position.x, pose.transform.position.y, pose.transform.position.z);
    }
    stage.current.visible = isPlaced;
    stage.current.rotation.y = baseYaw.current + THREE.MathUtils.degToRad(rotation);
    stage.current.scale.setScalar((realHeightM / petHeight) * sizeBoost);
  });

  return (
    <>
      <primitive object={reticle} />
      <group ref={stage} visible={false}>
        {children}
      </group>
    </>
  );
}

// ---------------------------------------------------------------------------------------
// Mode B – Floor AR (any phone, no marker): the motion sensors aim the 3D camera, the
// child points at the floor/table and places the pet there. Rotation-tracked only.
// ---------------------------------------------------------------------------------------
export function SurfaceRig({ orientation, petHeight, realHeightM, children }: { orientation: RefObject<OrientationTracker | null>; petHeight: number; realHeightM: number; children: ReactNode }) {
  const { camera, size } = useThree();
  const stage = useRef<THREE.Group>(null!);
  const reticle = useMemo(() => {
    const g = new THREE.Group();
    g.add(
      new THREE.Mesh(new THREE.RingGeometry(0.07, 0.09, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.95 })),
      new THREE.Mesh(new THREE.CircleGeometry(0.02, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#83B98A' })),
    );
    g.visible = false;
    return g;
  }, []);
  useEffect(() => () => disposeObject(reticle), [reticle]);

  const placeRequest = useAR((s) => s.placeRequest);
  const tmp = useMemo(() => ({ ray: new THREE.Ray(), plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit: new THREE.Vector3(), last: new THREE.Vector3(), has: false, dir: new THREE.Vector3() }), []);
  const yaw = useRef(0);

  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    // Typical phone back camera, after the video is cropped to fill a portrait screen.
    cam.fov = size.width < size.height ? 62 : 45;
    cam.near = 0.01;
    cam.far = 30;
    cam.position.set(0, SURFACE_HEIGHT_M[useAR.getState().surfaceHeight], 0);
    cam.updateProjectionMatrix();
  }, [camera, size]);

  useEffect(() => {
    if (!placeRequest || !tmp.has) return;
    stage.current.position.copy(tmp.last);
    yaw.current = Math.atan2(camera.position.x - tmp.last.x, camera.position.z - tmp.last.z);
    useAR.getState().set({ placed: true });
  }, [placeRequest, camera, tmp]);

  useFrame(() => {
    const o = orientation.current;
    const { placed, rotation, sizeBoost, surfaceFound, surfaceHeight } = useAR.getState();
    if (o?.hasData()) camera.quaternion.slerp(o.quaternion, 0.35);
    camera.position.set(0, SURFACE_HEIGHT_M[surfaceHeight], 0);
    camera.updateMatrixWorld();

    if (!placed) {
      // Where does the centre of the screen meet the surface?
      camera.getWorldDirection(tmp.dir);
      tmp.ray.set(camera.position, tmp.dir);
      const hit = tmp.ray.intersectPlane(tmp.plane, tmp.hit);
      const dist = hit ? hit.distanceTo(camera.position) : Infinity;
      const found = !!hit && tmp.dir.y < -0.25 && dist < 4;
      if (found) {
        tmp.last.copy(tmp.hit);
        tmp.has = true;
        reticle.position.copy(tmp.hit);
      }
      reticle.visible = found;
      if (found !== surfaceFound) useAR.getState().set({ surfaceFound: found });
    } else reticle.visible = false;

    stage.current.visible = placed;
    stage.current.rotation.y = yaw.current + THREE.MathUtils.degToRad(rotation);
    stage.current.scale.setScalar((realHeightM / petHeight) * sizeBoost);
  });

  return (
    <>
      <primitive object={reticle} />
      <group ref={stage} visible={false}>
        {children}
      </group>
    </>
  );
}

// ---------------------------------------------------------------------------------------
// Mode C – Camera view: no world tracking, the child moves/sizes the pet with buttons.
// ---------------------------------------------------------------------------------------
export function CameraRig({ petHeight, children }: { petHeight: number; children: ReactNode }) {
  useStageCamera(petHeight, 90, 230);
  const stage = useRef<THREE.Group>(null!);
  useFrame(() => {
    const { offset, sizeBoost, rotation } = useAR.getState();
    stage.current.position.set(offset.x, 0, offset.z);
    stage.current.scale.setScalar(sizeBoost);
    stage.current.rotation.y = THREE.MathUtils.degToRad(rotation);
  });
  return <group ref={stage}>{children}</group>;
}
