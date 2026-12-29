import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { HAND_POINTER_ID } from '../ar/handInput';
import { audio } from '../audio/AudioEngine';
import { classInfo, foods, getRule } from '../game/content';
import { dragBus } from '../three/dragBus';
import { SelectedBadge } from './Tiles';
import { Thumb } from './Thumb';
import { Icon } from './Icons';

/**
 * Horizontal food basket. First tap = put the food down, next tap = feed. Swipe UP from a food = drag it straight into
 * the 3D scene (swiping sideways still scrolls the basket).
 */
const TrayItem = memo(function TrayItem({ id, name, color, selected, cls, onSelect, disabled }: { id: string; name: string; color: string; selected: boolean; cls: keyof typeof classInfo; onSelect: (id: string) => void; disabled?: boolean }) {
  const start = useRef<{ x: number; y: number; pid: number } | null>(null);
  const dragged = useRef(false);
  return (
    <button
      type="button"
      data-food={id}
      disabled={disabled}
      aria-label={`${name}. Tap to put it down, tap again to feed, or drag up.`}
      aria-pressed={selected}
      style={{ touchAction: 'pan-x' }}
      className={`press relative flex w-24 shrink-0 snap-center flex-col items-center tile px-1 pt-1 pb-1.5 ${selected ? 'tile-on' : ''}`}
      onPointerDown={(e) => {
        if (!e.isPrimary || disabled) return;
        start.current = { x: e.clientX, y: e.clientY, pid: e.pointerId };
        dragged.current = e.pointerId === HAND_POINTER_ID;
        if (dragged.current) dragBus.start(id, e.clientX, e.clientY, e.pointerId);
        else e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s || s.pid !== e.pointerId || dragged.current) return;
        const dx = e.clientX - s.x, dy = e.clientY - s.y;
        if (-dy > 24 && -dy > Math.abs(dx)) {
          dragged.current = true;
          dragBus.start(id, e.clientX, e.clientY, e.pointerId);
        }
      }}
      onPointerUp={(e) => {
        if (start.current?.pid !== e.pointerId) return;
        start.current = null;
        setTimeout(() => (dragged.current = false), 0);
      }}
      onPointerCancel={() => {
        start.current = null;
        dragged.current = false;
      }}
      onClick={() => {
        if (dragged.current) return;
        audio.play('select');
        onSelect(id);
      }}
    >
      <span className="absolute top-1 right-1 size-3 rounded-full ring-2 ring-night" style={{ background: classInfo[cls].color }} />
      {selected && <SelectedBadge />}
      <Thumb kind="food" id={id} alt="" color={color} className="size-14 short:size-11" />
      <span className="w-full truncate text-center font-display text-sm font-extrabold">{name}</span>
    </button>
  );
});

export function FoodTray({ animalId, selectedId, onSelect, disabled, status, ready }: { animalId: string; selectedId?: string; onSelect: (id: string) => void; disabled?: boolean; status: ReactNode; ready: boolean }) {
  const list = useRef<HTMLDivElement>(null);
  const [ends, setEnds] = useState({ left: true, right: false });
  useEffect(() => {
    const el = list.current!;
    const update = () => setEnds({ left: el.scrollLeft < 2, right: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 });
    el.querySelector('[aria-pressed=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.addEventListener('scroll', update);
    return () => {
      el.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, []);
  const arrow = (dir: 'left' | 'right') => (
    <button type="button" aria-label={dir === 'left' ? 'Previous foods' : 'More foods'} disabled={disabled || ends[dir]}
      className="press grid h-16 w-10 shrink-0 kicon place-items-center"
      onClick={() => {
        const el = list.current!;
        el.scrollBy({ left: (dir === 'left' ? -1 : 1) * Math.max(104, el.clientWidth - 100), behavior: 'smooth' });
      }}>
      <Icon.Arrow dir={dir} />
    </button>
  );
  return (
    <div data-ui data-basket role="group" aria-label="Food basket" className="relative mx-auto w-full max-w-3xl shrink-0">
      <div className="panel relative z-10 mx-auto -mb-3.5 flex w-fit max-w-[90%] items-center gap-2 rounded-2xl px-5 py-1.5 font-display text-lg leading-tight font-black short:py-1 short:text-base">
        <Icon.Cutlery size={20} className="text-sky" />
        <span role="status" className={ready ? 'text-gold' : ''}>{status}</span>
      </div>
      <div className={`panel flex items-center rounded-t-[1.75rem] border-b-0 px-1.5 pt-4 safe-bottom ${disabled ? 'opacity-60' : ''}`}>
      {arrow('left')}
      <div ref={list} className="no-scrollbar flex min-w-0 flex-1 snap-x snap-mandatory gap-3 overflow-x-auto p-2">
        {foods.map((f) => (
          <TrayItem key={f.id} id={f.id} name={f.name} color={f.color} cls={getRule(animalId, f.id).class} selected={f.id === selectedId} onSelect={onSelect} disabled={disabled} />
        ))}
      </div>
      {arrow('right')}
      </div>
    </div>
  );
}
