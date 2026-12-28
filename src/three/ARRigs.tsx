import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import * as THREE from 'three';
import { quality } from '../quality';
import { SURFACE_HEIGHT_M, useAR } from '../ar/arStore';
import { picture } from '../ar/camera';
import { matchCameraToSensors } from '../ar/delay';
import { FloorFinder } from '../ar/floor';
import { coverFov, fitFrame, steadyTurn } from '../ar/motion';
import type { OrientationTracker } from '../ar/orientation';
import { vision } from '../ar/vision';
import { PERSON_SIZE } from '../ar/visionCore';
import type { XRHandles } from '../ar/webxr';
import { useStageCamera } from './Environment';
import { xrPicture } from './Occluder';
import { CameraCopy, pictureTarget } from './screenPass';
import { disposeObject } from './toon';

// ---------------------------------------------------------------------------------------
// Mode A – WebXR: many hit-test rays find the floor (ar/floor.ts); the pet is placed with a
// button and fixed to the detected surface by an anchor. The rays then stop, which gives ARCore
// more time for tracking. When the phone grants camera access, frames go to the vision system.
// ---------------------------------------------------------------------------------------
const MAX_POINTS = 9;

export function WebXRRig({ xr, petHeight, realHeightM, children }: { xr: XRHandles; petHeight: number; realHeightM: number; children: ReactNode }) {
  const { gl } = useThree();
  const stage = useRef<THREE.Group>(null!);

  // Reticle: a ring at the chosen spot plus a dot for every floor point the rays found.
  const reticle = useMemo(() => {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.075, 0.095, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.95 }));
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.022, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#4FC77C' }));
    g.add(ring, dot);
    g.visible = false;
    return g;
  }, []);
  const points = useMemo(() => {
    const m = new THREE.InstancedMesh(new THREE.CircleGeometry(0.012, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.8 }), MAX_POINTS);
    m.frustumCulled = false;
    m.count = 0;
    return m;
  }, []);
  useEffect(
    () => () => {
      disposeObject(reticle);
      points.geometry.dispose();
      (points.material as THREE.Material).dispose();
      points.dispose();
    },
    [reticle, points],
  );

  // Camera frame read-back (WebXR camera-access) for hand tracking + person masking.
  const grab = useMemo(() => ({ copy: new CameraCopy(), hand: pictureTarget(), body: pictureTarget(PERSON_SIZE, PERSON_SIZE) }), []);
  useEffect(
    () => () => {
      xrPicture.texture = null;
      grab.copy.dispose();
      grab.hand.dispose();
      grab.body.dispose();
    },
    [grab],
  );

  const floor = useMemo(() => new FloorFinder(), []);
  const anchor = useRef<XRAnchor | null>(null);
  /** The pet's place as seen from its anchor, and the anchor's direction when it was made. */
  const held = useRef({ want: false, made: null as Promise<XRAnchor> | null, offset: new THREE.Vector3(), yaw: 0 });
  const baseYaw = useRef(0);
  const placeRequest = useAR((s) => s.placeRequest);
  const placed = useAR((s) => s.placed);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), up: new THREE.Vector3(), pts: Array.from({ length: MAX_POINTS }, () => new THREE.Vector3()), hits: [] as XRHitTestResult[] }), []);

  const letGo = () => {
    anchor.current?.delete?.();
    anchor.current = null;
    held.current.want = false;
    held.current.made = null;
  };

  // Place the stage at the smoothed floor point, facing the player.
  useEffect(() => {
    if (!placeRequest || !floor.hasSpot) return;
    stage.current.position.copy(floor.spot);
    const cam = gl.xr.getCamera().position;
    baseYaw.current = Math.atan2(cam.x - floor.spot.x, cam.z - floor.spot.z);
    letGo();
    held.current.want = true; // anchors must be created inside an XR frame
    useAR.getState().set({ placed: true });
  }, [placeRequest, gl, floor]);

  useEffect(() => {
    if (placed) return;
    letGo();
    floor.reset();
    void xr.startHits();
  }, [placed, xr, floor]);
  useEffect(() => letGo, []);

  useFrame((_, dt, frame?: XRFrame) => {
    if (!frame) return;
    const refSpace = gl.xr.getReferenceSpace();
    if (!refSpace) return;
    const { placed: isPlaced, rotation, sizeBoost, surfaceFound } = useAR.getState();

    // ---- 1. Collect horizontal floor points from every ray, and agree on one floor ----
    if (xr.hitSources.length) {
      let n = 0, center = -1;
      xr.hitSources.forEach((src, i) => {
        const hit = frame.getHitTestResults(src)[0];
        const pose = hit?.getPose(refSpace);
        if (!pose || n >= MAX_POINTS) return;
        tmp.m.fromArray(pose.transform.matrix).decompose(tmp.p, tmp.q, tmp.s);
        if (tmp.up.set(0, 1, 0).applyQuaternion(tmp.q).y < 0.85) return; // floors and tables only
        tmp.pts[n].copy(tmp.p);
        tmp.hits[n] = hit;
        if (i === 0) center = n;
        n++;
      });
      floor.update(tmp.pts, n, center, xr.hitSources.length, dt);
    }
    if (!isPlaced) {
      for (let i = 0; i < floor.count; i++) {
        const p = tmp.pts[floor.inliers[i]];
        points.setMatrixAt(i, tmp.m.makeTranslation(p.x, p.y + 0.002, p.z));
      }
      points.count = floor.count;
      points.instanceMatrix.needsUpdate = true;
      reticle.position.copy(floor.spot);
      (reticle.children[1] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.color.set(floor.count >= 5 ? '#4FC77C' : '#F5CB69');
      if (floor.found !== surfaceFound) useAR.getState().set({ surfaceFound: floor.found });
    } else points.count = 0;
    reticle.visible = !isPlaced && floor.found;

    // ---- 2. Keep the placed pet on the floor ----
    const at = stage.current.position;
    const hold = held.current;
    if (isPlaced && hold.want) {
      hold.want = false;
      // Tied to the detected surface itself where possible, so it follows as ARCore gets to know the
      // room better. Otherwise a free point in space.
      let nearest = -1, best = 0.6;
      for (let i = 0; i < floor.count; i++) {
        const d = tmp.pts[floor.inliers[i]].distanceTo(at);
        if (d < best) {
          best = d;
          nearest = floor.inliers[i];
        }
      }
      const loose = () => frame.createAnchor?.(new XRRigidTransform({ x: at.x, y: at.y, z: at.z }), refSpace);
      let made: Promise<XRAnchor> | undefined;
      try {
        made = (nearest >= 0 && tmp.hits[nearest].createAnchor?.()) || loose();
      } catch {
        made = loose();
      }
      hold.yaw = NaN; // measured from the anchor's first pose
      hold.made = made ?? null;
      made
        ?.then((a) => {
          if (hold.made !== made) return a.delete(); // the pet was moved meanwhile
          anchor.current = a;
          xr.stopHits();
        })
        .catch(() => undefined);
    }
    if (isPlaced && anchor.current) {
      const pose = frame.trackedAnchors?.has(anchor.current) ? frame.getPose(anchor.current.anchorSpace, refSpace) : undefined;
      // While the anchor can't be seen the pet simply stays where it is.
      if (pose) {
        tmp.m.fromArray(pose.transform.matrix).decompose(tmp.p, tmp.q, tmp.s);
        const turned = tmp.up.set(1, 0, 0).applyQuaternion(tmp.q);
        const yaw = Math.atan2(-turned.z, turned.x);
        if (Number.isNaN(hold.yaw)) {
          hold.yaw = yaw - baseYaw.current;
          hold.offset.copy(at).sub(tmp.p).applyQuaternion(tmp.q.invert());
        } else {
          // Small corrections glide, a big one (tracking was lost and found again) jumps.
          tmp.p.add(tmp.up.copy(hold.offset).applyQuaternion(tmp.q));
          at.lerp(tmp.p, at.distanceTo(tmp.p) > 0.3 ? 1 : 1 - Math.exp(-dt * 10));
          baseYaw.current = yaw - hold.yaw;
        }
      }
    } else if (isPlaced) at.y = floor.settle(at.y, dt); // no anchor support: keep refining the height
    stage.current.visible = isPlaced;
    stage.current.rotation.y = baseYaw.current + THREE.MathUtils.degToRad(rotation);
    stage.current.scale.setScalar((realHeightM / petHeight) * sizeBoost);

    // ---- 3. Hand the camera picture to the vision system ----
    if (!xr.cameraAccess) return;
    const wants = vision.wantsFrame();
    if (!wants && xrPicture.texture) return;
    const camera = (frame.getViewerPose(refSpace)?.views[0] as (XRView & { camera?: { width: number; height: number } }) | undefined)?.camera;
    const tex = camera && (gl.xr as unknown as { getCameraTexture?: (c: unknown) => THREE.Texture | undefined }).getCameraTexture?.(camera);
    if (!camera || !tex) return;
    xrPicture.texture = tex;
    xrPicture.width = camera.width;
    xrPicture.height = camera.height;
    if (!wants) return;
    const deliver = vision.beginFrame(camera.width, camera.height);
    // Copied out in the background: waiting for the GPU here would hold up the AR picture.
    const read = (target: THREE.WebGLRenderTarget) => {
      grab.copy.run(gl, tex, target, true);
      const { width: w, height: h } = target;
      const memory = vision.memory(w * h * 4);
      return gl.readRenderTargetPixelsAsync(target, 0, 0, w, h, new Uint8Array(memory)).then(
        () => new ImageData(new Uint8ClampedArray(memory), w, h),
        () => null,
      );
    };
    if (wants.hands) grab.hand.setSize(...fitFrame(camera.width, camera.height, quality.vision.frameSize));
    void Promise.all([wants.hands ? read(grab.hand) : null, wants.seg ? read(grab.body) : null]).then(([hand, body]) => deliver(hand, body));
  });
  return (
    <>
      <primitive object={reticle} />
      <primitive object={points} />
      <group ref={stage} visible={false}>
        {children}
      </group>
    </>
  );
}

// ---------------------------------------------------------------------------------------
// Mode B – Floor AR (any phone, no marker): the motion sensors aim the 3D camera, the
// child points at the floor/table and places the pet there. Rotation-tracked only.
// The 3D camera points where the phone did when the picture on screen was taken, and sees the
// same angle as the visible part of that picture, so the pet doesn't swim over the floor.
// ---------------------------------------------------------------------------------------
export function SurfaceRig({ orientation, video, petHeight, realHeightM, children }: { orientation: RefObject<OrientationTracker | null>; video: RefObject<HTMLVideoElement | null>; petHeight: number; realHeightM: number; children: ReactNode }) {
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

  useEffect(() => {
    if (video.current && orientation.current) return matchCameraToSensors(video.current, orientation.current.history);
  }, [video, orientation]);

  const placeRequest = useAR((s) => s.placeRequest);
  const tmp = useMemo(() => ({ ray: new THREE.Ray(), plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit: new THREE.Vector3(), last: new THREE.Vector3(), has: false, dir: new THREE.Vector3(), turn: new THREE.Quaternion() }), []);
  const yaw = useRef(0);

  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const v = video.current;
    const lens = () => {
      cam.fov = v?.videoWidth ? coverFov(size.width, size.height, v.videoWidth, v.videoHeight) : 62;
      cam.near = 0.01;
      cam.far = 30;
      cam.updateProjectionMatrix();
    };
    cam.position.set(0, SURFACE_HEIGHT_M[useAR.getState().surfaceHeight], 0);
    lens();
    v?.addEventListener('resize', lens); // the picture turns with the phone
    vision.setTurns(orientation.current?.history ?? null, cam.projectionMatrix);
    return () => {
      v?.removeEventListener('resize', lens);
      vision.setTurns(null, null);
    };
  }, [camera, size, video, orientation]);

  useEffect(() => {
    if (!placeRequest || !tmp.has) return;
    stage.current.position.copy(tmp.last);
    yaw.current = Math.atan2(camera.position.x - tmp.last.x, camera.position.z - tmp.last.z);
    useAR.getState().set({ placed: true });
  }, [placeRequest, camera, tmp]);

  useFrame((_, dt) => {
    const o = orientation.current;
    const { placed, rotation, sizeBoost, surfaceFound, surfaceHeight } = useAR.getState();
    if (o?.hasData()) steadyTurn(camera.quaternion, o.history.sample(picture.at, tmp.turn), dt);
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
        // Smooth out sensor jitter so the reticle glides instead of shaking.
        if (!tmp.has) tmp.last.copy(tmp.hit);
        else tmp.last.lerp(tmp.hit, 1 - Math.exp(-dt * 17));
        tmp.has = true;
        reticle.position.copy(tmp.last);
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
  // Except on landscape phones, the mood bar has its own row below the header: keep the ears clear of it.
  const top = useThree(({ size: { width, height } }) => (height <= 600 && width > height ? 90 : Math.min(200, height * 0.24)));
  useStageCamera(petHeight, top, 230);
  const stage = useRef<THREE.Group>(null!);
  useFrame(() => {
    const { offset, sizeBoost, rotation } = useAR.getState();
    stage.current.position.set(offset.x, 0, offset.z);
    stage.current.scale.setScalar(sizeBoost);
    stage.current.rotation.y = THREE.MathUtils.degToRad(rotation);
  });
  return <group ref={stage}>{children}</group>;
}
