import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { audio } from '../audio/AudioEngine';
import type { Animal, PetMood } from '../game/types';
import { perf } from '../quality';
import { Lights } from './Environment';
import { createPetModel, setModelRenderer, type PetModel } from './models';
import { PerfGovernor } from './PerfGovernor';
import { useContextRecovery } from './useContextRecovery';
import { risingHearts } from './particles';
import { blobShadow, disposeObject, geo, mergeStatic, mesh } from './toon';

/** The wooden stand the pet sits on: planks on top, a pale edge and a painted band. One draw call, plus its shadow. */
function pedestal() {
  const g = new THREE.Group();
  const round = geo.cylinder(1, 72);
  g.add(
    mesh(round, '#9A6238', [0, -0.19, 0], [1, 0.14, 1]),
    mesh(round, '#FFF1DC', [0, -0.105, 0], [1.02, 0.05, 1.02]),
    mesh(round, '#C98A50', [0, -0.05, 0], [1, 0.08, 1]),
    mesh(round, '#E2AE74', [0, -0.02, 0], [0.92, 0.04, 0.92]),
  );
  // Gaps between the planks
  for (let i = -3; i <= 3; i++) g.add(mesh(geo.box(), '#C08347', [i * 0.24, -0.0005, 0], [0.012, 0.004, 1.82 * Math.sqrt(1 - (i * 0.24 / 0.92) ** 2)]));
  return mergeStatic(g);
}

function Pet({ animal, mood, cheer, tickledAt }: { animal: Animal; mood: PetMood; cheer?: boolean; tickledAt: number }) {
  const holder = useRef<THREE.Group>(null!);
  const [pet, setPet] = useState<PetModel | null>(null);
  const { camera, size, gl } = useThree();
  const moodRef = useRef<{ mood: PetMood; t: number }>({ mood, t: 0 });
  const hearts = useMemo(() => (cheer ? risingHearts([0.25, 0, 0, 0.4], 0.5, [0.14, 0, 0]) : null), [cheer]);
  useEffect(() => () => void (hearts && disposeObject(hearts.mesh)), [hearts]);
  const shadow = useMemo(() => blobShadow(1.2, 0.3), []);
  const stand = useMemo(() => {
    const g = pedestal();
    const ground = blobShadow(2.9, 0.6);
    ground.position.y = -0.3;
    g.add(ground);
    return g;
  }, []);
  useEffect(() => () => disposeObject(stand), [stand]);

  useEffect(() => {
    setModelRenderer(gl);
  }, [gl]);

  useEffect(() => {
    let alive = true;
    let m: PetModel | null = null;
    createPetModel(animal).then((model) => {
      if (!alive) return model.dispose();
      m = model;
      holder.current.add(model.root);
      setPet(model);
    });
    return () => {
      alive = false;
      if (m) {
        holder.current?.remove(m.root);
        m.dispose();
      }
    };
  }, [animal]);

  useEffect(() => {
    moodRef.current = { mood, t: 0 };
  }, [mood, animal]);

  useLayoutEffect(() => {
    const h = pet?.height ?? 1;
    const cam = camera as THREE.PerspectiveCamera;
    const aspect = size.width / Math.max(1, size.height);
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    // Leave head-room for hops and hearts, and room below for the front of the stand.
    const d = Math.max((h * 0.8 + 0.4) / tanHalf, 1.06 / (tanHalf * aspect));
    cam.position.set(0, h * 0.55 + d * 0.28, d);
    cam.lookAt(0, h * 0.62 - 0.2, 0);
    cam.updateProjectionMatrix();
  }, [pet, camera, size]);

  useFrame((_, dt) => {
    const step = Math.min(dt, 0.05);
    const r = moodRef.current;
    r.t += step;
    // "select" plays once, then the pet relaxes into idle; a tap plays a short giggle.
    const tickling = performance.now() - tickledAt < 1200;
    const current: PetMood = tickling ? 'tickle' : r.mood === 'select' && r.t > 1.6 ? 'idle' : r.mood;
    pet?.update(current, step);
    if (!hearts) return;
    hearts.mesh.visible = true;
    hearts.uniforms.uTime.value = r.t;
    hearts.uniforms.uFrom.value.set(0, (pet?.height ?? 1) + 0.05, 0.2);
  });

  return (
    <>
      <group ref={holder} rotation={[0, -0.35, 0]} />
      <primitive object={shadow} />
      <primitive object={stand} />
      {hearts && <primitive object={hearts.mesh} />}
    </>
  );
}

/** A small, self-contained 3D view of one pet (used on the selection and results screens). */
export function PetPreview({ animal, mood, cheer, className }: { animal: Animal; mood: PetMood; cheer?: boolean; className?: string }) {
  const [tickledAt, setTickledAt] = useState(-1e9);
  const [canvasKey, onCreated] = useContextRecovery();
  useEffect(() => {
    if (mood === 'select') audio.petSound(animal.sound);
  }, [animal, mood]);
  return (
    <div
      className={className}
      onPointerDown={() => {
        setTickledAt(performance.now());
        audio.play('giggle');
        audio.petSound(animal.sound);
      }}
    >
      <Canvas flat key={canvasKey} onCreated={onCreated} dpr={perf.dpr} camera={{ fov: 32, near: 0.05, far: 30 }} gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }} frameloop="never">
        <PerfGovernor />
        <Lights />
        <Pet key={animal.id} animal={animal} mood={mood} cheer={cheer} tickledAt={tickledAt} />
      </Canvas>
    </div>
  );
}
