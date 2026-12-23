import { useEffect, useRef } from 'react';
import { handCursor, handState } from '../ar/handInput';
import { onFrame, ORDER } from '../frameLoop';

const poseIcons = { open: '✋', point: '👉', thumbsUp: '👍', peace: '✌️', fist: '✊', none: '', pinch: '' };

/** Keep the centre clear so the child can still see the food being carried. */
export function HandCursor() {
  const ring = useRef<HTMLDivElement>(null);
  const icon = useRef<HTMLSpanElement>(null);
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
      r.style.borderColor = c.pinching ? '#4fc77c' : '#fff';
      r.style.background = c.pinching ? 'transparent' : `rgba(255, 255, 255, ${0.1 + c.closeness * 0.2})`;
      const pose = c.pinching ? '' : poseIcons[handState.shape];
      if (icon.current && icon.current.textContent !== pose) icon.current.textContent = pose;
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
      <div ref={ring} className="absolute top-0 left-0 size-14 rounded-full border-4 border-white opacity-0 shadow-[0_0_0_2px_#174578,0_3px_10px_#0005]">
        <span ref={icon} className="absolute -top-5 -right-4 rounded-full bg-white p-1 text-lg leading-none shadow-pop empty:hidden" />
      </div>
      {[0, 1].map((i) => (
        <div key={i} ref={(el) => void (tips.current[i] = el)} className="absolute top-0 left-0 size-3.5 rounded-full bg-white opacity-0 shadow-[0_0_6px_rgba(0,0,0,0.35)]" />
      ))}
    </div>
  );
}
