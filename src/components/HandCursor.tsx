import { useEffect, useRef } from 'react';
import { handCursor, handState } from '../ar/handInput';
import { onFrame, ORDER } from '../frameLoop';
import { reducedMotion } from '../utils/reducedMotion';
import { HandIcon } from './HandIcon';

const POSES = ['open', 'point', 'thumbsUp', 'peace', 'fist'] as const;
/** Thumb and index do the work, so they stand out. */
const TIP_SIZE = [18, 18, 10, 10, 10];
const WHITE = '#fff', GOLD = '#ffc53d', GREEN = '#4fc77c';

/** Keep the centre clear so the child can still see the food being carried. */
export function HandCursor() {
  const ring = useRef<HTMLDivElement>(null);
  const pulse = useRef<HTMLDivElement>(null);
  const icons = useRef<(HTMLSpanElement | null)[]>([]);
  const line = useRef<HTMLDivElement>(null);
  const tips = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    const at = TIP_SIZE.map(() => ({ x: NaN, y: NaN }));
    let fade = 0;
    let color = '';
    let pinched = false;
    let shownPose = '';
    return onFrame(ORDER.cursor, (_, dt) => {
      const r = ring.current;
      const c = handCursor;
      // No hand: leave the page alone, so the browser has nothing to redraw.
      if (!r || !line.current || (!c.visible && !fade)) return;
      if (!fade) at.forEach((p) => (p.x = NaN)); // a new hand: don't fly in from where the last one was
      // Losing the hand for a moment makes the markers fade a little instead of blinking.
      fade = Math.min(1, Math.max(0, fade + (c.visible ? dt / 0.08 : -dt / 0.2)));
      const show = String(fade);
      r.style.opacity = show;
      r.style.transform = `translate(${c.x}px, ${c.y}px) translate(-50%, -50%) scale(${c.pinching ? 0.8 : 1.15 - c.closeness * 0.3})`;

      // White, gold when the fingers are nearly together, green while holding.
      const next = c.pinching ? GREEN : c.closeness > 0.5 ? GOLD : WHITE;
      if (next !== color) {
        color = r.style.borderColor = next;
        for (const t of [tips.current[0], tips.current[1], line.current]) if (t) t.style.backgroundColor = next;
      }
      if (c.pinching && !pinched && !reducedMotion())
        pulse.current?.animate?.([{ transform: 'scale(1)', opacity: 0.9 }, { transform: 'scale(1.9)', opacity: 0 }], { duration: 280, easing: 'ease-out' });
      pinched = c.pinching;
      const pose = c.pinching ? 'pinch' : handState.shape;
      if (pose !== shownPose) {
        shownPose = pose;
        POSES.forEach((p, i) => icons.current[i]?.classList.toggle('hidden', p !== pose));
      }

      at.forEach((p, i) => {
        const t = tips.current[i], to = c.tips[i];
        if (!t || !to) return;
        // Fills in the steps between two hand checks. Tiny wobbles glide, real movement is followed at once.
        const k = Number.isNaN(p.x) ? 1 : 1 - Math.exp(-dt * (20 + Math.hypot(to.x - p.x, to.y - p.y) * 10));
        p.x = k === 1 ? to.x : p.x + (to.x - p.x) * k;
        p.y = k === 1 ? to.y : p.y + (to.y - p.y) * k;
        t.style.opacity = String(c.pinching ? 0 : i < 2 ? fade : fade * (1 - c.closeness) * 0.75); // out of the way of a pinch, and of the food being held
        t.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
      });
      // A thread between thumb and index shows which two fingers to bring together.
      const [a, b] = at;
      if (Number.isNaN(a.x) || Number.isNaN(b.x)) return;
      line.current.style.opacity = String(c.pinching ? 0 : fade * Math.min(1, c.closeness * 1.5));
      line.current.style.transform = `translate(${a.x}px, ${a.y - 2}px) rotate(${Math.atan2(b.y - a.y, b.x - a.x)}rad) scaleX(${Math.hypot(b.x - a.x, b.y - a.y) / 100})`;
    });
  }, []);
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-40 overflow-hidden">
      <div ref={line} className="absolute top-0 left-0 h-1 w-[100px] origin-left bg-white opacity-0 shadow-[0_0_0_2px_#174578]" />
      <div ref={ring} className="absolute top-0 left-0 size-14 rounded-full border-4 border-white opacity-0 shadow-[0_0_0_2px_#174578,0_3px_10px_#0005]">
        <div ref={pulse} className="absolute -inset-1 rounded-full border-4 border-leaf opacity-0" />
        {POSES.map((p, i) => (
          <span key={p} ref={(el) => void (icons.current[i] = el)} className="absolute -top-5 -right-4 hidden rounded-full bg-panel p-1 shadow-pop">
            <HandIcon pose={p} size={24} />
          </span>
        ))}
      </div>
      {TIP_SIZE.map((size, i) => (
        <div key={i} ref={(el) => void (tips.current[i] = el)} style={{ width: size, height: size }} className="absolute top-0 left-0 rounded-full bg-white opacity-0 shadow-[0_0_0_2px_#174578,0_2px_6px_#0006]" />
      ))}
    </div>
  );
}
