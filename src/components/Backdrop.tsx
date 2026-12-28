import { useEffect, useState } from 'react';

/** Each pet's home as a picture, rendered by scripts/render-backdrops.mjs. The key is `home` in animals.json. */
const SCENES: Record<string, string> = { hutch: 'meadow', cathouse: 'livingRoom', kennel: 'backyard', coop: 'farmyard', barn: 'farmyard' };
const sceneOf = (home?: string) => SCENES[home ?? ''] ?? 'meadow';
const url = (scene: string, shape: 'tall' | 'wide') => `${import.meta.env.BASE_URL}assets/scenes/${scene}-${shape}.webp`;

/** Fills its (positioned) parent. A new scene fades in over the old one once it has loaded. */
export function Backdrop({ home, dim }: { home?: string; dim?: boolean }) {
  const scene = sceneOf(home);
  const [shown, setShown] = useState<string[]>([scene]);
  useEffect(() => setShown((s) => (s[s.length - 1] === scene ? s : [...s.filter((x) => x !== scene), scene].slice(-2))), [scene]);
  return (
    <div aria-hidden className="absolute inset-0 -z-10 overflow-hidden">
      {shown.map((s) => (
        <Picture key={s} scene={s} />
      ))}
      <div className={`absolute inset-0 ${dim ? 'backdrop-dim' : 'backdrop-shade'}`} />
    </div>
  );
}

function Picture({ scene }: { scene: string }) {
  const [ready, setReady] = useState(false);
  return (
    <picture>
      <source media="(min-aspect-ratio: 1/1)" srcSet={url(scene, 'wide')} />
      <img src={url(scene, 'tall')} alt="" draggable={false} onLoad={() => setReady(true)} className={`absolute inset-0 size-full object-cover transition-opacity duration-500 ${ready ? '' : 'opacity-0'}`} />
    </picture>
  );
}
