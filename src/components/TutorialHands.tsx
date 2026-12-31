import type { CSSProperties } from 'react';

/** The 3D hands of the tutorial, rendered by scripts/render-hands.mjs, which also prints the places used here (parts of the picture). */
const url = (name: string) => `${import.meta.env.BASE_URL}assets/hands/${name}.webp`;
const POINT = { ratio: 440 / 300, tip: [0.275, 0.236] };
const PINCH = { ratio: 520 / 900, frames: 10, tip: [0.131, 0.486], index: { shut: [0.115, 0.468], open: [0.062, 0.414] }, thumb: { shut: [0.146, 0.504], open: [0.156, 0.563] } };
const u = (n: number) => `calc(var(--u) * ${n})`;
const percent = (n: number) => `${n * 100}%`;

/** Fetches the pictures early, so a hand never pops in late. */
export const loadHands = () => ['point', 'pinch', 'child'].forEach((name) => (new Image().src = url(name)));

/** Pictures with their important spot (a fingertip) at the parent's corner. `width` is in steps of the picture grid. */
const placed = (width: number, ratio: number, [x, y]: number[]): CSSProperties => ({
  position: 'absolute', left: u(-x * width), top: u(-y * width * ratio), width: u(width), height: u(width * ratio), maxWidth: 'none', transformOrigin: `${percent(x)} ${percent(y)}`,
});

export function PointingHand({ width = 84 }: { width?: number }) {
  const style = placed(width, POINT.ratio, POINT.tip);
  return (
    <>
      <img src={url('point')} alt="" draggable={false} className="tour-shadow" style={{ ...style, filter: 'brightness(0)', opacity: 0.22 }} />
      <img src={url('point')} alt="" draggable={false} className="tour-tap" style={style} />
    </>
  );
}

/** Fills the picture: the free arm goes up behind the phone, then the hand pinches. */
export const ReachingChild = () => (
  <div className="tour-child absolute inset-0" style={{ backgroundImage: `url(${url('child')})`, backgroundSize: '100% 2000%', backgroundPosition: '0 100%' }} />
);

/** Thumb and index finger closing. `dots`: only the fingertip markers the game draws on a hand it sees. */
export function PinchingHand({ width, dots }: { width: number; dots?: boolean }) {
  const style = placed(width, PINCH.ratio, PINCH.tip);
  if (!dots)
    return (
      <div className="tour-sway" style={style}>
        <div className="tour-pinch size-full" style={{ backgroundImage: `url(${url('pinch')})`, backgroundSize: `100% ${PINCH.frames * 100}%`, backgroundPosition: '0 100%' }} />
      </div>
    );
  const size = width * 0.04;
  return (
    <div className="tour-sway" style={style}>
      <svg viewBox="0 0 100 100" className="tour-burst absolute overflow-visible" style={{ left: percent(PINCH.tip[0]), top: percent(PINCH.tip[1]), width: u(size * 5), height: u(size * 5), margin: `${u(-size * 2.5)} 0 0 ${u(-size * 2.5)}` }}>
        <path d="M50 22V4M30 30L17 17M22 50H4M30 70L17 83M70 70L83 83M70 30L83 17M50 78V96" stroke="#ffe066" strokeWidth={7} strokeLinecap="round" />
      </svg>
      {[PINCH.index, PINCH.thumb].map(({ shut, open }, i) => (
        <span
          key={i}
          className="tour-dot absolute rounded-full border-2 border-[#174578] bg-[#4fc77c]"
          style={{
            left: percent(shut[0]), top: percent(shut[1]), width: u(size), height: u(size), margin: `${u(-size / 2)} 0 0 ${u(-size / 2)}`,
            ...({ '--ox': (open[0] - shut[0]) * width, '--oy': (open[1] - shut[1]) * width * PINCH.ratio } as CSSProperties),
          }}
        />
      ))}
    </div>
  );
}
