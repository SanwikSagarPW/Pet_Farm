import type { CSSProperties } from 'react';

/** Icon set: Kenney "Game Icons" (CC0, see public/assets/LICENSE-kenney.txt), tinted with the text colour. */
interface P {
  size?: number;
  className?: string;
  style?: CSSProperties;
}

const url = (name: string) => `${import.meta.env.BASE_URL}assets/icons/${name}.png`;

function icon(name: string) {
  return function KenneyIcon({ size = 24, className = '', style }: P) {
    const mask = `url(${url(name)}) center / contain no-repeat`;
    return <span aria-hidden className={`inline-block shrink-0 ${className}`} style={{ width: size, height: size, backgroundColor: 'currentColor', mask, WebkitMask: mask, ...style }} />;
  };
}

const ArrowUp = icon('arrowUp');
const StarIcon = icon('star');

export const Icon = {
  Back: icon('left'),
  Close: icon('cross'),
  Gear: icon('gear'),
  Speaker: icon('audioOn'),
  Star: ({ filled = true, style, ...p }: P & { filled?: boolean }) => <StarIcon {...p} style={{ color: filled ? '#F5CB69' : undefined, ...style }} />,
  Check: icon('checkmark'),
  Stop: icon('cross'),
  Little: icon('exclamation'),
  Heart: icon('medal1'),
  Rotate: icon('return'),
  Plus: icon('plus'),
  Minus: icon('minus'),
  Move: icon('target'),
  Reset: icon('zoomDefault'),
  Camera: icon('video'),
  Arrow: ({ dir = 'up', style, ...p }: P & { dir?: 'up' | 'down' | 'left' | 'right' }) => (
    <ArrowUp {...p} style={{ transform: `rotate(${{ up: 0, right: 90, down: 180, left: 270 }[dir]}deg)`, ...style }} />
  ),
  Hand: icon('pointer'),
};
