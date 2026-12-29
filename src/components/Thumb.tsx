import { useEffect, useRef, useState } from 'react';
import { addView } from '../three/liveViews';

/** The real 3D model of a food or pet, rendered live (gently turning) inside this box. */
export function Thumb({ kind, id, color, className = '', style, alt }: { kind: 'food' | 'pet'; id: string; color?: string; className?: string; style?: React.CSSProperties; alt: string }) {
  const el = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!el.current) return;
    setReady(false);
    return addView(el.current, kind, id, () => setReady(true));
  }, [kind, id]);
  return (
    <div ref={el} role="img" aria-label={alt} className={`pointer-events-none relative ${className}`} style={style}>
      {!ready && <div className="absolute inset-[18%] animate-pulse rounded-full opacity-40" style={{ background: color ?? '#7f77bb' }} />}
    </div>
  );
}
