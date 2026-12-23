import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import * as THREE from 'three';
import { SURFACE_HEIGHT_M, useAR } from '../ar/arStore';
import type { OrientationTracker } from '../ar/orientation';
import { vision } from '../ar/vision';
import type { XRHandles } from '../ar/webxr';
import { useStageCamera } from './Environment';
import { disposeObject } from './toon';

// ---------------------------------------------------------------------------------------
// Mode A – WebXR: many hit-test rays find the floor, outliers are rejected and the result
// is smoothed over time; the pet is placed with a button and kept in place by an anchor.
// When the phone grants camera access, frames are also handed to the vision system.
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
  const grab = useMemo(() => {
    const rt = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
    const mat = new THREE.ShaderMaterial({
      uniforms: { tCam: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = vec2(uv.x, 1.0 - uv.y); gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D tCam; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tCam, vUv); }',
      depthTest: false,
      depthWrite: false,
    });
    const scene = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    scene.add(quad);
    return { rt, mat, scene, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  }, []);
  useEffect(() => () => (grab.rt.dispose(), grab.mat.dispose()), [grab]);

  const st = useRef({
    has: false,
    target: new THREE.Vector3(),
    smooth: new THREE.Vector3(),
    floorY: 0,
    floorKnown: false,
    centerHit: null as XRHitTestResult | null,
    stable: 0,
    wantAnchor: false,
  });
  const anchor = useRef<XRAnchor | null>(null);
  const baseYaw = useRef(0);
  const placeRequest = useAR((s) => s.placeRequest);
  const placed = useAR((s) => s.placed);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), up: new THREE.Vector3(), pts: Array.from({ length: MAX_POINTS }, () => new THREE.Vector3()), ys: [] as number[] }), []);

  // Place the stage at the smoothed floor point, facing the player.
  useEffect(() => {
    const s = st.current;
    if (!placeRequest || !s.has) return;
    stage.current.position.copy(s.smooth);
    const cam = gl.xr.getCamera().position;
    baseYaw.current = Math.atan2(cam.x - s.smooth.x, cam.z - s.smooth.z);
    anchor.current?.delete?.();
    anchor.current = null;
    s.wantAnchor = true; // anchors must be created inside an XR frame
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
    const s = st.current;
    const { placed: isPlaced, rotation, sizeBoost, surfaceFound } = useAR.getState();

    // ---- 1. Collect horizontal floor points from every ray ----
    let n = 0;
    let centerIdx = -1;
    s.centerHit = null;
    xr.hitSources.forEach((src, i) => {
      const hit = frame.getHitTestResults(src)[0];
      const pose = hit?.getPose(refSpace);
      if (!pose || n >= MAX_POINTS) return;
      tmp.m.fromArray(pose.transform.matrix).decompose(tmp.p, tmp.q, tmp.s);
      if (tmp.up.set(0, 1, 0).applyQuaternion(tmp.q).y < 0.85) return; // floors and tables only
      tmp.pts[n].copy(tmp.p);
      if (i === 0) {
        centerIdx = n;
        s.centerHit = hit;
      }
      n++;
    });

    // ---- 2. Robust floor height: median, then drop points that disagree ----
    let inliers = 0;
    if (n) {
      tmp.ys.length = 0;
      for (let i = 0; i < n; i++) tmp.ys.push(tmp.pts[i].y);
      tmp.ys.sort((a, b) => a - b);
      const med = tmp.ys[n >> 1];
      let sy = 0, sx = 0, sz = 0;
      for (let i = 0; i < n; i++) {
        const p = tmp.pts[i];
        if (Math.abs(p.y - med) > 0.04) continue;
        sy += p.y;
        sx += p.x;
        sz += p.z;
        points.setMatrixAt(inliers, tmp.m.makeTranslation(p.x, p.y + 0.002, p.z));
        inliers++;
      }
      if (inliers) {
        const y = sy / inliers;
        s.floorY = s.floorKnown ? s.floorY + (y - s.floorY) * 0.15 : y;
        s.floorKnown = true;
        const c = centerIdx >= 0 && Math.abs(tmp.pts[centerIdx].y - med) <= 0.04 ? tmp.pts[centerIdx] : tmp.p.set(sx / inliers, y, sz / inliers);
        s.target.set(c.x, s.floorY, c.z);
      }
      points.count = isPlaced ? 0 : inliers;
      points.instanceMatrix.needsUpdate = true;
    } else points.count = 0;

    // Need agreement from several rays for a few frames before calling it a floor.
    const good = inliers >= Math.min(3, xr.hitSources.length);
    s.stable = good ? Math.min(s.stable + 1, 30) : Math.max(0, s.stable - 2);
    const found = s.stable >= 4;

    if (!isPlaced) {
      if (good) {
        if (!s.has) s.smooth.copy(s.target);
        else s.smooth.lerp(s.target, 0.3);
        s.has = true;
      }
      reticle.visible = found;
      reticle.position.copy(s.smooth);
      (reticle.children[1] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.color.set(inliers >= 5 ? '#4FC77C' : '#F5CB69');
      if (found !== surfaceFound) useAR.getState().set({ surfaceFound: found });
    } else reticle.visible = false;

    // ---- 3. Keep the placed pet on the floor ----
    if (isPlaced && s.wantAnchor) {
      s.wantAnchor = false;
      const p = stage.current.position;
      frame.createAnchor?.(new XRRigidTransform({ x: p.x, y: p.y, z: p.z }), refSpace)?.then((a) => (anchor.current = a)).catch(() => undefined);
    }
    if (isPlaced && anchor.current && frame.trackedAnchors?.has(anchor.current)) {
      const pose = frame.getPose(anchor.current.anchorSpace, refSpace);
      if (pose) stage.current.position.set(pose.transform.position.x, pose.transform.position.y, pose.transform.position.z);
    } else if (isPlaced && s.floorKnown) {
      // No anchor support: keep refining the height as more of the floor is seen.
      stage.current.position.y += (s.floorY - stage.current.position.y) * 0.05;
    }
    stage.current.visible = isPlaced;
    stage.current.rotation.y = baseYaw.current + THREE.MathUtils.degToRad(rotation);
    stage.current.scale.setScalar((realHeightM / petHeight) * sizeBoost);

    // ---- 4. Hand the camera picture to the vision system ----
    if (xr.cameraAccess && vision.wantsFrame()) {
      const view = frame.getViewerPose(refSpace)?.views[0] as (XRView & { camera?: { width: number; height: number } }) | undefined;
      const tex = view?.camera && (gl.xr as unknown as { getCameraTexture?: (c: unknown) => THREE.Texture | undefined }).getCameraTexture?.(view.camera);
      if (view?.camera && tex) {
        const tw = Math.min(480, vision.frameSize), th = Math.round((tw * view.camera.height) / view.camera.width);
        if (grab.rt.width !== tw || grab.rt.height !== th) grab.rt.setSize(tw, th);
        grab.mat.uniforms.tCam.value = tex;
        const prev = gl.getRenderTarget();
        gl.xr.enabled = false; // render the quad with our own camera, not the XR one
        gl.setRenderTarget(grab.rt);
        gl.render(grab.scene, grab.cam);
        // Copied out in the background: waiting for the GPU here would hold up the AR picture.
        const deliver = vision.beginFrame();
        const pixels = new Uint8Array(tw * th * 4);
        gl.readRenderTargetPixelsAsync(grab.rt, 0, 0, tw, th, pixels).then(
          () => deliver(new ImageData(new Uint8ClampedArray(pixels.buffer), tw, th)),
          () => deliver(null),
        );
        gl.setRenderTarget(prev);
        gl.xr.enabled = true;
      }
    }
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
        // Smooth out sensor jitter so the reticle glides instead of shaking.
        if (!tmp.has) tmp.last.copy(tmp.hit);
        else tmp.last.lerp(tmp.hit, 0.25);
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
