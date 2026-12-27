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
import { blobShadow, disposeObject, geo, toon } from './toon';

function Pet({ animal, mood, cheer, tickledAt }: { animal: Animal; mood: PetMood; cheer?: boolean; tickledAt: number }) {
  const holder = useRef<THREE.Group>(null!);
  const [pet, setPet] = useState<PetModel | null>(null);
  const { camera, size, gl } = useThree();
  const moodRef = useRef<{ mood: PetMood; t: number }>({ mood, t: 0 });
  const hearts = useMemo(() => (cheer ? risingHearts([0.25, 0, 0, 0.4], 0.5, [0.14, 0, 0]) : null), [cheer]);
  useEffect(() => () => void (hearts && disposeObject(hearts.mesh)), [hearts]);
  const shadow = useMemo(() => blobShadow(1.2, 0.3), []);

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
    // Leave head-room for hops and hearts; keep the pet in the lower part of the frame.
    const d = Math.max((h * 0.8 + 0.25) / tanHalf, 0.8 / (tanHalf * aspect));
    cam.position.set(0, h * 0.55 + d * 0.28, d);
    cam.lookAt(0, h * 0.62, 0);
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
      <mesh geometry={geo.cylinder(1, 40)} material={toon('#FFFFFF', { opacity: 0.55 })} position={[0, -0.04, 0]} scale={[0.75, 0.08, 0.75]} />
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
