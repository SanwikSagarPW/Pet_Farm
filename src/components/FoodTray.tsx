import { memo, useEffect, useRef, useState } from 'react';
import { HAND_POINTER_ID } from '../ar/handInput';
import { audio } from '../audio/AudioEngine';
import { classInfo, foods, getRule } from '../game/content';
import { dragBus } from '../three/dragBus';
import { Thumb } from './Thumb';
import { Icon } from './Icons';

/**
 * Horizontal food basket. Tap = choose food. Swipe UP from a food = drag it straight into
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
      aria-label={`${name}. Tap to choose, or drag up to the bowl.`}
      aria-pressed={selected}
      style={{ touchAction: 'pan-x' }}
      className={`press relative flex w-24 shrink-0 snap-center flex-col items-center rounded-3xl px-1 pt-1 pb-1.5 shadow-pop ${selected ? 'bg-green-50 ring-4 ring-leaf-dark' : 'bg-white'}`}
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
        if (-dy > 12 && -dy > Math.abs(dx)) {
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
      <span className="absolute top-1 right-1 size-3 rounded-full ring-2 ring-white" style={{ background: classInfo[cls].color }} />
      {selected && <Icon.Check size={18} className="absolute top-1 left-1 text-green-800" />}
      <Thumb kind="food" id={id} alt="" color={color} className="size-14 short:size-11" />
      <span className="w-full truncate text-center font-display text-sm font-extrabold">{name}</span>
    </button>
  );
});

export function FoodTray({ animalId, selectedId, onSelect, disabled }: { animalId: string; selectedId?: string; onSelect: (id: string) => void; disabled?: boolean }) {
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
      className="press grid h-16 w-11 shrink-0 place-items-center rounded-2xl bg-sun disabled:opacity-30"
      onClick={() => {
        const el = list.current!;
        el.scrollBy({ left: (dir === 'left' ? -1 : 1) * Math.max(104, el.clientWidth - 100), behavior: 'smooth' });
      }}>
      <Icon.Arrow dir={dir} />
    </button>
  );
  return (
    <div data-ui data-basket role="group" aria-label="Food basket" className={`flex shrink-0 items-center rounded-t-[1.75rem] bg-cream px-1 pt-1 safe-bottom ${disabled ? 'opacity-50' : ''}`}>
      {arrow('left')}
      <div ref={list} className="no-scrollbar flex min-w-0 flex-1 snap-x snap-mandatory gap-3 overflow-x-auto p-2">
        {foods.map((f) => (
          <TrayItem key={f.id} id={f.id} name={f.name} color={f.color} cls={getRule(animalId, f.id).class} selected={f.id === selectedId} onSelect={onSelect} disabled={disabled} />
        ))}
      </div>
      {arrow('right')}
    </div>
  );
}
