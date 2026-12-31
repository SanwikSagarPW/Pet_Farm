import type { CSSProperties, ReactNode } from 'react';

export type HandPose = 'open' | 'point' | 'thumbsUp' | 'peace' | 'fist' | 'wave' | 'clap';

const SKIN = '#ffd0a0', SHADE = '#e99f68', EDGE = '#6b3418', NAIL = '#fff1e4', LIGHT = '#ffe7cb';

type Joint = readonly [x: number, y: number, radius: number];

/** The outline of a finger: a smooth curve through its joints, as thick as each joint, with a round tip. */
function finger(joints: Joint[]) {
  const at = (i: number) => joints[Math.max(0, Math.min(joints.length - 1, i))];
  const mid: Joint[] = [];
  for (let i = 0; i < joints.length - 1; i++)
    for (let t = 0; t < 1; t += 1 / 8) {
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      const curve = (k: 0 | 1 | 2) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
      mid.push([curve(0), curve(1), curve(2)]);
    }
  mid.push(at(joints.length - 1));
  const side = (s: 1 | -1) =>
    mid.map(([x, y, r], i) => {
      const [ax, ay] = mid[Math.max(0, i - 1)], [bx, by] = mid[Math.min(mid.length - 1, i + 1)];
      const k = (s * r) / Math.hypot(bx - ax, by - ay);
      return `${(x - (by - ay) * k).toFixed(1)} ${(y + (bx - ax) * k).toFixed(1)}`;
    });
  const tip = at(joints.length - 1)[2];
  return `M${side(1).join('L')}A${tip} ${tip} 0 0 0 ${side(-1).reverse().join('L')}Z`;
}

const PALM = 'M31 62C31 50 76 48 80 60C84 76 79 92 73 107H42C37 95 31 82 31 62Z';
const OPEN = [
  finger([[40, 64, 8.5], [35, 42, 8], [31, 21, 6.5]]),
  finger([[52, 60, 8.5], [51, 36, 8.2], [50, 13, 6.5]]),
  finger([[64, 61, 8.5], [67, 39, 8], [70, 20, 6.3]]),
  finger([[75, 68, 8], [82, 51, 7], [87, 37, 5.8]]),
  finger([[48, 93, 12], [29, 79, 9], [13, 56, 7]]),
];
const PEACE = [finger([[42, 66, 8.5], [36, 40, 8], [31, 16, 6.5]]), finger([[54, 64, 8.5], [61, 39, 8], [67, 14, 6.5]])];

/** Outlines first and skin on top, so the fingers grow out of the palm without a seam. */
function Palm({ fingers, children }: { fingers: string[]; children?: ReactNode }) {
  return (
    <>
      <path d={PALM} stroke={EDGE} strokeWidth={6} />
      {fingers.map((d) => <path key={d} d={d} stroke={EDGE} strokeWidth={6} />)}
      {fingers.map((d) => <path key={d} d={d} fill={SKIN} />)}
      <path d={PALM} fill={SKIN} />
      {children}
    </>
  );
}

/** Fingers folded over the palm, with the thumb across them. */
function Folded({ xs }: { xs: number[] }) {
  return (
    <>
      {xs.map((x) => (
        <g key={x}>
          <path d={`M${x} 60V73`} stroke={EDGE} strokeWidth={17} />
          <path d={`M${x} 60V73`} stroke={SKIN} strokeWidth={12} />
        </g>
      ))}
      <path d="M38 90Q48 81 62 83" stroke={EDGE} strokeWidth={19} />
      <path d="M38 90Q48 81 62 83" stroke={SKIN} strokeWidth={13} />
    </>
  );
}

const creases = (
  <>
    <path d="M42 74Q55 66 72 73M46 95Q56 90 57 78" stroke={SHADE} strokeWidth={3} />
    <path d="M34 42l5-1M48 37h6M65 39l5 1M80 52l4 2" stroke={SHADE} strokeWidth={2} />
    <path d="M29 27L27.500 20M46 20V13M66 26L67 19" stroke={LIGHT} strokeWidth={3} />
    <path d="M74 80Q74 93 68 101" stroke={SHADE} strokeWidth={5} strokeOpacity={0.45} />
  </>
);
const POINTER = 'M35 66V16a8.500 8.500 0 0 1 17 0V46C53 38 67 39 67 48V51C68 44 81 45 81 54V58C83 52 93 53 93 62V76C93 91 84 96 82 107H46C44 97 36 92 30 83L16 65C10 56 21 49 28 56Z';

const ART: Record<Exclude<HandPose, 'wave' | 'clap'>, ReactNode> = {
  open: <Palm fingers={OPEN}>{creases}</Palm>,
  peace: <Palm fingers={PEACE}><Folded xs={[60, 73]} /></Palm>,
  fist: <Palm fingers={[]}><Folded xs={[37, 49.5, 62, 74]} /></Palm>,
  point: (
    <>
      <path d={POINTER} fill={SKIN} stroke={EDGE} strokeWidth={3.5} />
      <path d="M87 66V77C87 89 79 93 76 103" stroke={SHADE} strokeWidth={7} strokeOpacity={0.5} />
      <path d="M39 58V30M21 60L33 77" stroke={LIGHT} strokeWidth={3.5} />
      <path d="M52 47V63M67 51V65M81 57V67" stroke={EDGE} strokeWidth={3} />
      <path d="M36 68Q37 76 42 80" stroke={SHADE} strokeWidth={3} />
      <rect x={39} y={11} width={9} height={11} rx={4.5} fill={NAIL} />
    </>
  ),
  thumbsUp: (
    <>
      <path d="M24 60C36 54 41 42 41 22C42 8 59 10 59 26V46H66V104H42C30 104 24 98 20 96Z" fill={SKIN} stroke={EDGE} strokeWidth={3.5} />
      {[53, 67, 81, 94].map((y, i) => (
        <g key={y}>
          <path d={`M60 ${y}H${[83, 86, 83, 78][i]}`} stroke={EDGE} strokeWidth={17} />
          <path d={`M60 ${y}H${[83, 86, 83, 78][i]}`} stroke={SKIN} strokeWidth={12} />
        </g>
      ))}
    </>
  ),
};
const motion = (d: string) => <path d={d} stroke="#f08a1c" strokeWidth={6} />;

/** A drawn hand, so it looks the same on every device. */
export function HandIcon({ pose, size, className = '', style }: { pose: HandPose; size?: number; className?: string; style?: CSSProperties }) {
  let art: ReactNode;
  if (pose === 'wave')
    art = (
      <>
        <g transform="translate(8 12) rotate(12 55 100) scale(.88)">{ART.open}</g>
        {motion('M6 40Q4 22 16 10M96 92Q104 82 102 68')}
      </>
    );
  else if (pose === 'clap')
    art = (
      <>
        <g transform="translate(-10 34) rotate(16 40 60) scale(.68)">{ART.open}</g>
        <g transform="translate(110 34) scale(-1 1) rotate(16 40 60) scale(.68)">{ART.open}</g>
        {motion('M50 4V20M26 8L33 22M74 8L67 22')}
      </>
    );
  else art = ART[pose];
  return (
    <svg aria-hidden viewBox="-4 0 110 110" width={size} height={size} className={`block shrink-0 ${className}`} style={style} fill="none" strokeLinecap="round" strokeLinejoin="round">
      {art}
    </svg>
  );
}