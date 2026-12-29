import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';

/**
 * Keeps its content inside the parent without scrolling. Content that is too tall is laid out wider
 * and shown smaller, at the biggest size that fits. `share` = how much of the parent's height it may use
 * (all of it where the parent is a row). `grow` = on big screens, show it bigger as long as the content stays this wide (px).
 */
export function Fit({ share = 1, grow, className = '', children }: { share?: number; grow?: number; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const last = useRef('');

  const fit = () => {
    const b = box.current, c = inner.current, parent = b?.parentElement;
    if (!b || !c || !parent) return;
    const style = getComputedStyle(parent);
    const room = parent.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    const w = b.clientWidth, h = Math.floor(room * (style.flexDirection === 'row' && style.alignItems === 'center' ? 1 : share));
    if (w <= 0 || h <= 0 || last.current === `${w} ${h} ${c.offsetWidth} ${c.offsetHeight}`) return;
    const height = (scale: number) => {
      c.style.width = `${w / scale}px`;
      return c.offsetHeight * scale;
    };
    let scale = grow ? Math.min(1.7, Math.max(1, w / grow)) : 1;
    if (height(scale) > h) {
      let low = 0.3, high = scale;
      for (let i = 0; i < 8; i++) {
        const mid = (low + high) / 2;
        if (height(mid) > h) high = mid;
        else low = mid;
      }
      scale = low;
    }
    const used = height(scale);
    c.style.transform = scale === 1 ? '' : `scale(${scale})`;
    b.style.height = `${used}px`;
    b.dataset.fit = scale.toFixed(2);
    last.current = `${w} ${h} ${c.offsetWidth} ${c.offsetHeight}`;
  };

  useLayoutEffect(fit);
  useEffect(() => {
    let frame = 0;
    // A frame later: changing sizes right inside the observer makes the browser complain about loops.
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    observer.observe(box.current!.parentElement!);
    observer.observe(inner.current!);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={box} className={`relative shrink-0 ${className}`}>
      <div ref={inner} className="absolute top-0 left-0 origin-top-left">
        {children}
      </div>
    </div>
  );
}

/** A panel that slides up from the bottom (a centred card on big screens) and always fits. */
export function BottomPanel({ className = '', children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <Fit share={0.97} className="w-full max-w-md land:max-w-3xl">
      <div {...rest} className={`panel pointer-events-auto sheet-in rounded-t-[2rem] p-5 safe-bottom land:p-4 ${className}`}>
        {children}
      </div>
    </Fit>
  );
}
