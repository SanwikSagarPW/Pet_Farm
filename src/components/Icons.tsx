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

/** Extra icons in the same solid style, as SVG paths on a 24x24 grid. */
function shape(d: string) {
  return function ShapeIcon({ size = 24, className = '', style }: P) {
    return (
      <svg aria-hidden viewBox="0 0 24 24" width={size} height={size} fill="currentColor" className={`inline-block shrink-0 ${className}`} style={style}>
        <path d={d} />
      </svg>
    );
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
  Photo: shape('M9 4h6l1.500 2.500H20A2 2 0 0 1 22 8.500V18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.500a2 2 0 0 1 2-2h3.500ZM12 8.500a4.500 4.500 0 1 0 0 9a4.500 4.500 0 0 0 0-9Zm0 2a2.500 2.500 0 1 1 0 5a2.500 2.500 0 0 1 0-5Z'),
  Help: icon('information'),
  Love: shape('M12 21C5 16 2 12 2 8a5 5 0 0 1 10-1.500A5 5 0 0 1 22 8c0 4-3 8-10 13Z'),
  Bowl: shape('M2 10h20l-2.500 8.500A2 2 0 0 1 17.600 20H6.400a2 2 0 0 1-1.900-1.500ZM7 8a5 4 0 0 1 10 0Z'),
  Home: shape('M11 2.6a1.6 1.6 0 0 1 2 0l8.4 7.2c.9.8.4 2.2-.8 2.2H20v7.5a1.5 1.5 0 0 1-1.500 1.500H15v-5a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v5H5.500A1.500 1.500 0 0 1 4 19.500V12h-.6c-1.200 0-1.700-1.400-.8-2.200Z'),
  Trophy: shape('M7 3h10v2h3.500v3.500a4.500 4.500 0 0 1-4.300 4.500A5.500 5.500 0 0 1 13.200 15.400V18H16.500v3h-9v-3h3.300v-2.600A5.500 5.500 0 0 1 7.800 13 4.500 4.500 0 0 1 3.500 8.500V5H7Zm0 4H5.500v1.500A2.500 2.500 0 0 0 7 10.800Zm10 0v3.800a2.500 2.500 0 0 0 1.500-2.300V7Z'),
  Cutlery: shape('M5 2h1.500v6H8V2h1.500v6H11V2h1v7.500a3 3 0 0 1-2.250 2.900V22h-2.500v-9.600A3 3 0 0 1 5 9.500ZM15 2c3 .5 4.500 3.500 4.500 7.500 0 2.200-.7 3.700-2 4.300V22H15Z'),
  Play: shape('M6 4.200c0-1.500 1.600-2.400 2.900-1.600l11.700 7.800c1.200.8 1.200 2.500 0 3.300L8.900 21.500C7.600 22.200 6 21.300 6 19.800Z'),
};
