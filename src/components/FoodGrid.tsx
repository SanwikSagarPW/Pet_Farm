import { useLayoutEffect, useRef, useState } from 'react';
import { foods } from '../game/content';
import { fitGrid, type GridFit } from '../utils/fitGrid';
import { FoodCard } from './FoodCard';

/** Every food at once, as big as the free space allows. */
export function FoodGrid({ animalId, selectedId, onSelect }: { animalId: string; selectedId?: string; onSelect: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ fit: GridFit; gap: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    const update = () => {
      const gap = Math.min(el.clientWidth, el.clientHeight) < 480 ? 6 : 12;
      setSize({ gap, fit: fitGrid(foods.length, el.clientWidth, el.clientHeight, gap) });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={box} className="relative min-h-0 flex-1">
      {size && (
        <div className="absolute inset-0 grid content-center" style={{ gap: size.gap, gridTemplateColumns: `repeat(${size.fit.cols}, minmax(0, 1fr))`, gridAutoRows: size.fit.height }}>
          {foods.map((f) => (
            <FoodCard key={f.id} food={f} animalId={animalId} selected={f.id === selectedId} onSelect={onSelect} thumb={size.fit.thumb} font={size.fit.font} />
          ))}
        </div>
      )}
    </div>
  );
}
