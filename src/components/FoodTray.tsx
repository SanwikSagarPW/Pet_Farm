import { memo, useRef } from 'react';
import { HAND_POINTER_ID } from '../ar/handInput';
import { audio } from '../audio/AudioEngine';
import { foods, getRule } from '../game/content';
import { classInfo } from '../game/content';
import { dragBus } from '../three/dragBus';
import { Thumb } from './Thumb';

/**
 * Horizontal food basket. Tap = choose food. Swipe UP from a food = drag it straight into
 * the 3D scene (swiping sideways still scrolls the basket).
 */
const TrayItem = memo(function TrayItem({ id, name, color, selected, cls, onSelect }: { id: string; name: string; color: string; selected: boolean; cls: string; onSelect: (id: string) => void }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  return (
    <button
      type="button"
      aria-label={`${name}. Tap to choose, or drag up to the bowl.`}
      aria-pressed={selected}
      style={{ touchAction: 'pan-x' }}
      className={`press relative flex w-20 shrink-0 flex-col items-center rounded-3xl bg-white px-1 pt-1 pb-1.5 shadow-pop ${selected ? 'ring-4 ring-leaf -translate-y-1' : ''}`}
      onPointerDown={(e) => {
        start.current = { x: e.clientX, y: e.clientY };
        dragged.current = false;
      }}
      onPointerMove={(e) => {
        const s = start.current;
        if (!s || dragged.current) return;
        const dx = e.clientX - s.x, dy = e.clientY - s.y;
        // A finger must swipe up (sideways scrolls the basket); a pinching hand can't scroll, so any move off the basket that isn't downwards picks the food up.
        const hand = e.pointerId === HAND_POINTER_ID;
        if (hand ? Math.hypot(dx, dy) > 18 && dy < 10 : -dy > 14 && -dy > Math.abs(dx)) {
          dragged.current = true;
          dragBus.start(id, e.clientX, e.clientY, e.pointerId);
        }
      }}
      onPointerUp={() => {
        start.current = null;
        setTimeout(() => (dragged.current = false), 0);
      }}
      onPointerCancel={() => (start.current = null)}
      onClick={() => {
        if (dragged.current) return;
        audio.play('select');
        onSelect(id);
      }}
    >
      <span className="absolute top-1 right-1 size-3 rounded-full ring-2 ring-white" style={{ background: classInfo[cls as keyof typeof classInfo].color }} />
      <Thumb kind="food" id={id} alt="" color={color} className="size-14 short:size-11" />
      <span className="w-full truncate text-center font-display text-xs font-extrabold">{name}</span>
    </button>
  );
});

export function FoodTray({ animalId, selectedId, onSelect, disabled }: { animalId: string; selectedId?: string; onSelect: (id: string) => void; disabled?: boolean }) {
  return (
    <div data-ui className={`pointer-events-auto rounded-t-[1.75rem] bg-white/85 pt-2.5 backdrop-blur safe-bottom ${disabled ? 'pointer-events-none opacity-50' : ''}`}>
      <div className="no-scrollbar flex gap-2.5 overflow-x-auto px-3 pt-1 pb-1">
        {foods.map((f) => (
          <TrayItem key={f.id} id={f.id} name={f.name} color={f.color} cls={getRule(animalId, f.id).class} selected={f.id === selectedId} onSelect={onSelect} />
        ))}
      </div>
    </div>
  );
}
