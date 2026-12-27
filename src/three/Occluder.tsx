import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { vision } from '../ar/vision';
import { perf } from '../quality';
import { Cutout } from './cutout';

/**
 * Screen area (uv 0..1 from the top-left) where the 3D scene must stay visible even though a
 * hand is there – e.g. the pet sitting on a child's palm is in front of that palm.
 */
export const occlusionHole = { on: false, x: 0.5, y: 0.5, rx: 0.1, ry: 0.1 };

/** The WebXR camera picture, when the phone shares it (set by WebXRRig, always shows the current frame). */
export const xrPicture = { texture: null as THREE.Texture | null, width: 1, height: 1 };

const shift = new THREE.Matrix3();

/**
 * Lets real people and hands appear IN FRONT of the pet world.
 * Drawn last, it fades the 3D picture out wherever a person or hand is, so the real camera image
 * (video underneath, or the AR passthrough) shows through. See cutout.ts for how edges are found.
 */
export function Occluder() {
  const gl = useThree((s) => s.gl);
  const cutout = useMemo(() => new Cutout(), []);
  // The camera video as a texture (the guide for the edges). The weakest devices skip it.
  const guide = useRef<{ video: HTMLVideoElement; tex: THREE.VideoTexture } | null>(null);
  const seen = useRef(-1);
  const live = useRef<() => { tex: THREE.Texture; w: number; h: number } | null>(() => null);

  useEffect(() => {
    const video = () => {
      const v = perf.sharpEdges ? vision.guide : null;
      if (v !== (guide.current?.video ?? null)) {
        guide.current?.tex.dispose();
        guide.current = v && { video: v, tex: new THREE.VideoTexture(v) };
      }
      return guide.current && v!.readyState >= 2 ? guide.current : null;
    };
    /** The camera picture on screen now, wherever it comes from. */
    live.current = () => {
      if (perf.sharpEdges && !vision.guide && xrPicture.texture) return { tex: xrPicture.texture, w: xrPicture.width, h: xrPicture.height };
      const g = video();
      return g && { tex: g.tex as THREE.Texture, w: g.video.videoWidth, h: g.video.videoHeight };
    };
    vision.onPersonShot = () => {
      const l = live.current();
      cutout.capture(gl, l?.tex ?? null, l?.w ?? 1, l?.h ?? 1);
    };
    return () => {
      vision.onPersonShot = null;
      cutout.dispose();
      guide.current?.tex.dispose();
      guide.current = null;
    };
  }, [cutout, gl]);

  useFrame(() => {
    const { person, hands, uvScale, uvOffset } = vision;
    const people = vision.running && person.seen && !!person.data;
    const anyHand = vision.running && hands.length > 0;
    cutout.person.visible = cutout.hands.visible = false;
    if (!people && !anyHand) return;
    if (people && person.version !== seen.current) {
      seen.current = person.version;
      cutout.setMask(gl, person.data!, person.w, person.h);
    }
    cutout.setLive(live.current()?.tex ?? null, uvScale, uvOffset);
    const h = occlusionHole;
    cutout.setHole(h.on, h.x, h.y, h.rx, h.ry);
    if (people) cutout.placePerson(person.box, uvScale, uvOffset, vision.personShift(shift));
    if (anyHand) cutout.placeHands(hands, vision.view, !people);
  });
  return <primitive object={cutout.group} />;
}
