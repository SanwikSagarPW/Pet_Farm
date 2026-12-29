import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DelayFinder, shiftOf } from './delay';
import { agree, FloorFinder } from './floor';
import { coverFov, fitFrame, HandMotion, steadyTurn, TurnHistory, turnWarp } from './motion';

const deg = THREE.MathUtils.degToRad;
const facing = (x: number, y: number, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(deg(x), deg(y), deg(z), 'YXZ'));

describe('turnWarp', () => {
  it('moves screen points exactly as turning the phone moves the real world', () => {
    const cam = new THREE.PerspectiveCamera(62, 412 / 915, 0.01, 30);
    const seen = (p: THREE.Vector3, q: THREE.Quaternion) => {
      cam.quaternion.copy(q);
      cam.updateMatrixWorld();
      const n = p.clone().project(cam);
      return new THREE.Vector3((n.x + 1) / 2, (1 - n.y) / 2, 1);
    };
    const before = facing(-30, 10, 4), after = facing(-24, 16, -3);
    for (const p of [new THREE.Vector3(-0.3, -0.6, -1), new THREE.Vector3(-0.1, -2, -4)]) {
      const moved = seen(p, before).applyMatrix3(turnWarp(new THREE.Matrix3(), cam.projectionMatrix, before, after));
      const real = seen(p, after);
      expect(moved.x / moved.z).toBeCloseTo(real.x, 4);
      expect(moved.y / moved.z).toBeCloseTo(real.y, 4);
    }
  });
});

describe('TurnHistory', () => {
  it('gives a delayed camera picture the direction the phone had when it was taken', () => {
    const h = new TurnHistory();
    for (let i = 0; i < 100; i++) h.push(i * 16, facing(0, i));
    expect(h.sample(90.5 * 16, new THREE.Quaternion()).angleTo(facing(0, 90.5))).toBeLessThan(1e-3);
    expect(h.sample(1e9, new THREE.Quaternion()).angleTo(facing(0, 99))).toBeLessThan(1e-3); // newer than any sample
    expect(h.sample(0, new THREE.Quaternion()).angleTo(facing(0, 52))).toBeLessThan(1e-3); // older than it remembers
  });
});

describe('camera delay', () => {
  it('measures how far a picture shifted, both ways, with fractions and changing light', () => {
    const scene = (x: number) => 100 + 60 * Math.sin(x * 0.31) + 40 * Math.sin(x * 0.83 + 1) + (x > 30 ? 80 : 0);
    const seen = (shift: number, light = 0) => Float32Array.from({ length: 64 }, (_, i) => scene(i - shift) + light);
    for (const s of [-4.5, -1, 0, 0.5, 3]) expect(Math.abs(shiftOf(seen(0), seen(s, 25)) - s)).toBeLessThan(0.35);
    expect(shiftOf(new Float32Array(64).fill(90), new Float32Array(64).fill(90))).toBeNaN(); // a blank wall says nothing
  });

  it('finds the delay between the motion sensors and the picture', () => {
    const yaw = (ms: number) => 9 * Math.sin(ms * 0.0027) + 2.5 * Math.sin(ms * 0.0051);
    for (const delay of [40, 90]) {
      const turns = new TurnHistory(), finder = new DelayFinder();
      const where = (ms: number) => 0.83 * Math.tan(deg(yaw(ms - delay)));
      let found = NaN;
      for (let t = 0; t < 5000; t++) {
        // One wild sensor reading at the start must not spoil the answer.
        if (t % 16 === 0) turns.push(t, facing(0, t === 448 ? 60 : Math.round(yaw(t) * 10) / 10));
        if (t > 400 && t % 33 === 20) found = finder.add(t - 53, t - 20, where(t - 20) - where(t - 53), 0, turns);
      }
      expect(Math.abs(found - delay)).toBeLessThan(8);
    }
  });

  it('stays unsure while the phone turns steadily, when every delay fits', () => {
    const turns = new TurnHistory(), finder = new DelayFinder();
    for (let t = 0; t < 2000; t++) {
      if (t % 16 === 0) turns.push(t, facing(0, t * 0.01));
      if (t > 400 && t % 33 === 20) expect(finder.add(t - 53, t - 20, 0.0048, 0, turns)).toBeNaN();
    }
  });
});

describe('steadyTurn', () => {
  it('calms sensor noise but keeps up with a turning phone, at 30 and 60 fps', () => {
    for (const dt of [1 / 30, 1 / 60]) {
      const q = facing(0, 0);
      for (let t = 0; t < 1; t += dt) steadyTurn(q, facing(0, 60 * t), dt);
      expect(THREE.MathUtils.radToDeg(q.angleTo(facing(0, 60)))).toBeLessThan(3);
      const calm = facing(0, 0);
      steadyTurn(calm, facing(0, 0.05), dt);
      expect(THREE.MathUtils.radToDeg(calm.angleTo(facing(0, 0)))).toBeLessThan(0.03);
    }
  });
});

describe('HandMotion', () => {
  /** A stiff hand at (x, y) in a 640 x 640 picture. */
  const hand = (x: number, y: number) => Array.from({ length: 63 }, (_, i) => (i % 3 === 0 ? (x + ((i * 7) % 60)) / 640 : i % 3 === 1 ? (y + ((i * 11) % 80)) / 640 : 0));
  const lead = { x: 0, y: 0 };

  it('hides the delay of the hand model while a hand is moving', () => {
    const m = new HandMotion();
    const x = (t: number) => 100 + 400 * t;
    for (let i = 0; i <= 15; i++) m.update(hand(x(i / 15), 200), 640, 640, 1 / 15);
    const start = m.cx;
    m.lead(0.08, lead);
    expect(start + lead.x - (start - 500 + x(1.08))).toBeGreaterThan(-12);
    expect(lead.x).toBeCloseTo(32, -1);
    expect(Math.abs(lead.y)).toBeLessThan(1);
  });

  it('does not run ahead when a hand rests or turns around', () => {
    const m = new HandMotion();
    for (let i = 0; i < 20; i++) m.update(hand(300 + (i % 2), 200), 640, 640, 1 / 15);
    expect(m.lead(0.1, lead).x).toBeCloseTo(0);
    for (let i = 1; i < 8; i++) m.update(hand(300 + i * 30, 200), 640, 640, 1 / 15);
    m.update(hand(480, 200), 640, 640, 1 / 15);
    expect(m.lead(0.1, lead).x).toBeCloseTo(0);
  });

  it('keeps fingertips calm at rest but close behind a closing finger', () => {
    const m = new HandMotion();
    const p = hand(300, 200), rest = p[8 * 3] * 640;
    const tip = () => m.cx + m.shape[16];
    let wobble = 0;
    for (let i = 0; i < 40; i++) {
      p[8 * 3] = (rest + (i % 2 ? 1 : -1)) / 640;
      m.update(p, 640, 640, 1 / 40);
      if (i > 10) wobble = Math.max(wobble, Math.abs(tip() - rest));
    }
    expect(wobble).toBeLessThan(0.5);
    for (let i = 1; i <= 8; i++) {
      p[8 * 3] = (rest + i * 10) / 640;
      m.update(p, 640, 640, 1 / 40);
    }
    expect(rest + 80 - tip()).toBeLessThan(15);
  });

  it('does not take the phone turning for a moving hand', () => {
    const m = new HandMotion();
    for (let i = 0; i < 15; i++) {
      if (i) m.carry(m.cx + 25, m.cy);
      m.update(hand(100 + i * 25, 200), 640, 640, 1 / 15);
    }
    expect(m.lead(0.1, lead).x).toBeCloseTo(0);
  });
});

describe('camera picture geometry', () => {
  it('sees the same angle as the visible part of the video, upright and sideways', () => {
    expect(coverFov(412, 915, 720, 1280)).toBeCloseTo(62, 5); // full height visible
    const sideways = coverFov(915, 412, 1280, 720); // full width visible: 62° across
    const across = 2 * Math.atan(Math.tan(deg(sideways) / 2) * (915 / 412));
    expect(THREE.MathUtils.radToDeg(across)).toBeCloseTo(62, 5);
  });

  it('spends the same number of pixels on any screen shape and never enlarges', () => {
    expect(fitFrame(1280, 720, 480)).toEqual([480, 270]);
    const [w, h] = fitFrame(1080, 2340, 480);
    expect(w * h).toBeGreaterThan(480 * 270 * 0.98);
    expect(w * h).toBeLessThan(480 * 270 * 1.02);
    expect(fitFrame(200, 100, 480)).toEqual([200, 100]);
  });
});

describe('several anchors', () => {
  it('outvote one that ARCore moved wrongly', () => {
    const out = { x: 0, y: 0, z: 0 }, fits: boolean[] = [];
    const p = (x: number) => ({ x, y: -1, z: -1 });
    expect(agree([p(0.01), p(0.7), p(0), p(0.02)], 4, out, fits)).toBe(3);
    expect(out.x).toBeCloseTo(0.01);
    expect(fits).toEqual([true, false, true, true]);
    expect(agree([p(0.3)], 1, out, fits)).toBe(1);
    expect(out.x).toBeCloseTo(0.3);
  });
});

describe('FloorFinder', () => {
  const at = (x: number, y: number, z = -1) => ({ x, y, z });
  const flat = [at(0, -1.1), at(0.1, -1.11), at(-0.1, -1.09), at(0.2, -1.1), at(0, -0.7)]; // the last ray hit a chair

  it('ignores a ray that hits something else, and needs a steady moment first', () => {
    const f = new FloorFinder();
    f.update(flat, 5, 0, 9, 1 / 30);
    expect(f.found).toBe(false);
    for (let i = 0; i < 6; i++) f.update(flat, 5, 0, 9, 1 / 30);
    expect(f.found).toBe(true);
    expect(f.spot.y).toBeCloseTo(-1.1, 2);
    expect(f.count).toBe(4);
  });

  it('jumps to another surface instead of sliding through the air', () => {
    const f = new FloorFinder();
    for (let i = 0; i < 10; i++) f.update(flat, 4, 0, 9, 1 / 30);
    const table = flat.slice(0, 4).map((p) => at(p.x, p.y + 0.7));
    f.update(table, 4, 0, 9, 1 / 30);
    expect(f.spot.y).toBeCloseTo(-0.4, 2);
  });

  it('keeps a placed pet on the floor while the phone looks at a table', () => {
    const f = new FloorFinder();
    let y = -1.08;
    for (let i = 0; i < 90; i++) {
      f.update(flat.slice(0, 4).map((p) => at(p.x, p.y + 0.7)), 4, 0, 9, 1 / 30);
      y = f.settle(y, 1 / 30);
    }
    expect(y).toBe(-1.08);
    for (let i = 0; i < 90; i++) {
      f.update(flat, 4, 0, 9, 1 / 30);
      y = f.settle(y, 1 / 30);
    }
    expect(y).toBeCloseTo(-1.1, 2);
  });
});
