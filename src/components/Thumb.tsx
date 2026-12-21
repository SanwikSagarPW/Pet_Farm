import { useEffect, useState } from 'react';
import { getThumbnail } from '../three/thumbnails';

/** Shows a rendered 3D preview image of a food or pet, with a soft placeholder while it renders. */
export function Thumb({ kind, id, color, className = '', alt }: { kind: 'food' | 'pet'; id: string; color?: string; className?: string; alt: string }) {
  const [src, setSrc] = useState<string>('');
  useEffect(() => {
    let alive = true;
    getThumbnail(kind, id).then((s) => alive && setSrc(s));
    return () => {
      alive = false;
    };
  }, [kind, id]);
  if (!src) return <div className={`rounded-full opacity-50 ${className}`} style={{ background: color ?? '#f6e6cc' }} role="img" aria-label={alt} />;
  return <img src={src} alt={alt} draggable={false} className={`pointer-events-none object-contain ${className}`} />;
}
