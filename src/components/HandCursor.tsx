import { useEffect, useRef } from 'react';
import { handCursor } from '../ar/handInput';
import { onFrame, ORDER } from '../frameLoop';

/** Shows where the child's real hand is pointing, and fills in when they pinch. */
export function HandCursor() {
  const ring = useRef<HTMLDivElement>(null);
  const tips = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    let shown = false;
    return onFrame(ORDER.cursor, () => {
      const r = ring.current;
      const c = handCursor;
      // No hand: leave the page alone, so the browser has nothing to redraw.
      if (!r || (!c.visible && !shown)) return;
      shown = c.visible;
      r.style.opacity = c.visible ? '1' : '0';
      r.style.transform = `translate(${c.x}px, ${c.y}px) translate(-50%, -50%) scale(${c.pinching ? 0.8 : 1.15 - c.closeness * 0.3})`;
      r.style.background = c.pinching ? 'rgba(79, 199, 124, 0.85)' : `rgba(255, 255, 255, ${0.15 + c.closeness * 0.35})`;
      tips.current.forEach((t, i) => {
        if (!t) return;
        const p = c.tips[i];
        t.style.opacity = c.visible && p ? '1' : '0';
        if (p) t.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
      });
    });
  }, []);
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-40">
      <div ref={ring} className="absolute top-0 left-0 size-14 rounded-full border-4 border-white opacity-0 shadow-[0_0_16px_rgba(0,0,0,0.25)] transition-[background-color] duration-150" />
      {[0, 1].map((i) => (
        <div key={i} ref={(el) => void (tips.current[i] = el)} className="absolute top-0 left-0 size-3.5 rounded-full bg-white opacity-0 shadow-[0_0_6px_rgba(0,0,0,0.35)]" />
      ))}
    </div>
  );
}
