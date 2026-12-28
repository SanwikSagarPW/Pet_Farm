import * as THREE from 'three';
import { geo, mergeStatic, toon } from './toon';

/** Small canvas-drawn sprites for reactions (hearts, "?", sparkles). Created once, reused. */
const textures = new Map<string, THREE.Texture>();

function draw(key: string, paint: (ctx: CanvasRenderingContext2D) => void, width = 128) {
  let t = textures.get(key);
  if (!t) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = 128;
    paint(c.getContext('2d')!);
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.userData.shared = true;
    textures.set(key, t);
  }
  return t;
}

export const heartTexture = () =>
  draw('heart', (ctx) => {
    ctx.fillStyle = '#F18C7B';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(64, 112);
    ctx.bezierCurveTo(10, 74, 8, 30, 38, 22);
    ctx.bezierCurveTo(54, 18, 62, 30, 64, 40);
    ctx.bezierCurveTo(66, 30, 74, 18, 90, 22);
    ctx.bezierCurveTo(120, 30, 118, 74, 64, 112);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
  });

export const questionTexture = () =>
  draw('question', (ctx) => {
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(64, 60, 50, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(40, 98);
    ctx.lineTo(30, 124);
    ctx.lineTo(62, 106);
    ctx.fill();
    ctx.fillStyle = '#F18C7B';
    ctx.font = '900 76px Nunito, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 64, 64);
  });

export const sparkleTexture = () =>
  draw('sparkle', (ctx) => {
    ctx.fillStyle = '#F5CB69';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const r = i % 2 ? 18 : 58;
      ctx.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  });

export const sleepTexture = () =>
  draw('zzz', (ctx) => {
    ctx.font = '900 92px Nunito, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#FFFFFF';
    ctx.strokeText('z', 64, 62);
    ctx.fillStyle = '#7C8FE0';
    ctx.fillText('z', 64, 62);
  });

/** A chunky comic word ("Nom!"), in the colours of the game's logo. Twice as wide as it is high. */
export const wordTexture = (word: string) =>
  draw(`word-${word}`, (ctx) => {
    ctx.font = `900 ${word.length > 5 ? 54 : 76}px Nunito, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.translate(128, 64);
    ctx.rotate(-0.08);
    for (const [colour, width] of [['#FFFFFF', 26], ['#5A2A10', 14]] as const) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.strokeText(word, 0, 0);
    }
    ctx.fillStyle = '#FFC53D';
    ctx.fillText(word, 0, 0);
  }, 256);

export function sprite(tex: THREE.Texture, size: number) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.setScalar(size);
  return s;
}

/** Feeding bowl made with a lathe profile. Returns the group and its inner radius. */
export function makeBowl(radius: number, color = '#8DC9E8') {
  const g = new THREE.Group();
  const pts = [
    [0, 0], [0.75, 0], [0.9, 0.05], [1, 0.35], [1.02, 0.42], [0.92, 0.42], [0.84, 0.18], [0, 0.16],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const lathe = new THREE.LatheGeometry(pts, 32);
  const outer = new THREE.Mesh(lathe, toon(color));
  const inner = new THREE.Mesh(geo.circle(), toon('#FFF5E6'));
  inner.rotation.x = -Math.PI / 2;
  inner.position.y = 0.2;
  inner.scale.setScalar(0.86);
  g.add(outer, inner);
  mergeStatic(g);
  g.scale.set(radius, radius, radius);
  return g;
}
