import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { animals, classInfo, foods, getRule } from '../game/content';
import { reducedMotion } from '../utils/reducedMotion';
import type { Animal, FeedClass, Food } from '../game/types';
import { CLASS_ICONS } from './ClassBadge';
import { Icon } from './Icons';
import { Thumb } from './Thumb';
import { PinchingHand, PointingHand, ReachingChild } from './TutorialHands';

/**
 * The moving pictures of the tutorial. They are drawn on a 320x220 grid; `--u` is the size of one
 * grid step in px, so everything (3D models too) stays sharp at any size. The movements are the `tour-*`
 * rules in index.css. Without them (reduced motion) every picture still shows the whole step.
 */
const W = 320, H = 220;
const u = (n: number) => `calc(var(--u) * ${n})`;
const box = (x: number, y: number, w: number, h: number): CSSProperties => ({ position: 'absolute', left: u(x), top: u(y), width: u(w), height: u(h) });
const text = (size: number): CSSProperties => ({ fontSize: u(size), lineHeight: 1.1 });
const vars = (v: Record<string, number>) => v as CSSProperties;

export function Stage({ label, children }: { label: string; children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = outer.current!;
    const fit = () => inner.current?.style.setProperty('--u', `${Math.min(el.clientWidth / W, el.clientHeight / H)}px`);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={outer} role="img" aria-label={label} className="grid size-full place-items-center">
      <div ref={inner} aria-hidden className="relative font-display font-black" style={{ width: u(W), height: u(H) }}>
        {children}
      </div>
    </div>
  );
}

/** One round of every picture. The same clock as the `tour-*` rules in index.css. */
const LOOP_MS = 7000;

/** Repeats a movement on the shared clock. */
function useLoop(frames: Keyframe[]) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reducedMotion()) return;
    const movement = ref.current?.animate?.(frames, { duration: LOOP_MS, iterations: Infinity });
    return () => movement?.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ref;
}

/** Plays `on` between two moments (0..1) and `off` the rest of the time. */
const during = (from: number, to: number, on: Keyframe, off: Keyframe): Keyframe[] => [
  { ...(from ? off : on), offset: 0 },
  ...(from ? [{ ...off, offset: from }, { ...on, offset: from + 0.012 }] : []),
  { ...on, offset: to - 0.012 },
  { ...off, offset: to === 1 ? 1 : to },
  ...(to === 1 ? [] : [{ ...off, offset: 1 }]),
];

export interface Line {
  text: string;
  /** When the picture shows this (0..1). */
  from: number;
  to: number;
}

/** One short instruction. It lights up while the picture shows it. */
export function TutorialLine({ n, line }: { n: number; line: Line }) {
  const ref = useLoop(during(line.from, line.to, { background: '#ffc53d', color: '#5a2a10', transform: 'scale(1.03)' }, { background: '#2d2756', color: '#ffffff', transform: 'scale(1)' }));
  return (
    <div ref={ref} className="flex items-center gap-3 rounded-2xl bg-[#2d2756] px-3 py-2 text-left font-display text-xl leading-tight font-black short:gap-2 short:py-1.5 short:text-base tiny:py-1">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white text-cocoa short:size-6">{n}</span>
      {line.text}
    </div>
  );
}

type Point = readonly [number, number];

/** A hand that goes to `a`, taps, goes to `b` and taps again. `once`: it only taps at `b`. */
function MovingHand({ a, b, once }: { a: Point; b: Point; once?: boolean }) {
  return (
    <div className={`tour-hand absolute top-0 left-0 z-20 ${once ? 'tour-once' : ''}`} style={path(a, b)}>
      <span className="tour-ripple absolute rounded-full border-gold-light" style={{ ...box(-20, -20, 40, 40), borderWidth: u(4) }} />
      <PointingHand />
    </div>
  );
}

const path = (a: Point, b: Point) => vars({ '--ax': a[0], '--ay': a[1], '--bx': b[0], '--by': b[1] });

/** The hand behind the phone. The game's fingertip dots are a layer of their own, because they lie on the screen. */
function ReachingHand({ a, b, dots }: { a: Point; b: Point; dots?: boolean }) {
  return (
    <div className="tour-hand absolute top-0 left-0" style={path(a, b)}>
      <PinchingHand dots={dots} width={297} />
    </div>
  );
}

function Step({ n, at, className }: { n: number; at: Point; className: string }) {
  return (
    <span className={`z-10 grid place-items-center rounded-full bg-gold text-cocoa shadow-pop ${className}`} style={{ ...box(at[0], at[1], 24, 24), ...text(16) }}>
      {n}
    </span>
  );
}

export function PickPicture({ animal }: { animal: Animal }) {
  const chosen = animals.indexOf(animal);
  const width = (W - 16) / animals.length;
  return (
    <>
      {animals.map((a, i) => (
        <div key={a.id} className="tile" style={box(8 + i * width + 3, 26, width - 6, 92)}>
          {a === animal && <span className="tile tile-on tour-on-a absolute -inset-0.5" />}
          <Thumb kind="pet" id={a.id} alt="" color={a.color} style={{ ...box(2, 4, width - 12, 62), position: 'absolute' }} />
          <span className="absolute inset-x-0 text-center" style={{ bottom: u(6), ...text(14) }}>{a.name}</span>
        </div>
      ))}
      <div className="kbtn tour-press-b flex items-center justify-center" style={{ ...box(95, 142, 130, 44), ...text(22), gap: u(6), paddingBottom: 0 }}>
        <Icon.Play style={{ width: u(20), height: u(20), color: '#fff' }} />
        Play
      </div>
      <MovingHand a={[8 + (chosen + 0.5) * width, 84]} b={[196, 170]} />
    </>
  );
}

const foodOf = (animal: Animal, cls: FeedClass): Food | undefined => foods.find((f) => getRule(animal.id, f.id).class === cls);

function BadgeColumn({ food, cls, i }: { food: Food; cls: FeedClass; i: number }) {
  const ref = useLoop(during(i / 3, (i + 1) / 3, { transform: 'scale(1.05)', opacity: 1 }, { transform: 'scale(0.94)', opacity: 0.65 }));
  const Badge = CLASS_ICONS[cls];
  return (
    <div ref={ref} className="tile" style={{ ...box(6 + i * 104, 12, 100, 196), borderColor: classInfo[cls].color }}>
      <Thumb kind="food" id={food.id} alt="" color={food.color} style={{ ...box(10, 8, 76, 76), position: 'absolute' }} />
      <span className="absolute inset-x-0 text-center" style={{ top: u(86), ...text(15) }}>{food.name}</span>
      <span className="grid place-items-center rounded-full text-white shadow-pop" style={{ ...box(18, 116, 60, 60), background: classInfo[cls].color }}>
        <Badge style={{ width: u(38), height: u(38) }} />
      </span>
    </div>
  );
}

export function BadgePicture({ animal }: { animal: Animal }) {
  const kinds: FeedClass[] = [foodOf(animal, 'SUITABLE') ? 'SUITABLE' : 'STAPLE', 'LIMITED', 'UNSAFE'];
  return kinds.map((cls, i) => {
    const food = foodOf(animal, cls);
    return food && <BadgeColumn key={cls} food={food} cls={cls} i={i} />;
  });
}

/** A phone looking at the floor. `placing`: the child chooses the spot, otherwise the pet just appears. */
export function PlacePicture({ animal, placing }: { animal: Animal; placing: boolean }) {
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full">
        <rect width={W} height={H} rx={16} fill="#8d83c9" />
        <path d="M0 104H320V204a16 16 0 0 1-16 16H16a16 16 0 0 1-16-16Z" fill="#c08a58" />
        <path d="M0 104H320M0 136H320M0 176H320M160 104V220M90 104L20 220M230 104L300 220" stroke="#a06f43" strokeWidth={2.5} />
        <rect x={22} y={24} width={52} height={50} rx={5} fill="#cfe6ee" stroke="#fff1dc" strokeWidth={5} />
        <path d="M48 24V74M22 49H74" stroke="#fff1dc" strokeWidth={4} />
        <rect x={88} y={5} width={144} height={210} rx={18} fill="#1f1b3f" stroke="#938bd0" strokeWidth={3} />
        <rect x={96} y={15} width={128} height={190} rx={10} fill="#a69cdd" />
        <path d="M96 78H224V195a10 10 0 0 1-10 10H106a10 10 0 0 1-10-10Z" fill="#dba56e" />
        <path d="M96 100H224M96 134H224M96 176H224M160 78V205M126 78L100 190M194 78L220 190" stroke="#bd8752" strokeWidth={2} />
        {placing && (
          <g className="tour-late">
            <ellipse className="tour-ring" cx={160} cy={136} rx={48} ry={17} fill="#ffc53d55" stroke="#ffe9a8" strokeWidth={5} strokeDasharray="12 7" />
          </g>
        )}
      </svg>
      <Thumb kind="pet" id={animal.id} alt="" color={animal.color} className="tour-on-b" style={{ ...box(112, 48, 96, 96), position: 'absolute' }} />
      <div className={`panel ${placing ? 'tour-until-a' : 'tour-until-b'}`} style={{ ...box(102, 58, 116, 88), borderRadius: u(12) }}>
        <Icon.Photo style={{ ...box(38, 6, 36, 36) }} />
        <div className="kbtn flex items-center justify-center" style={{ ...box(16, 46, 80, 30), ...text(15), paddingBottom: 0 }}>Allow</div>
      </div>
      {placing && (
        <div className="tour-late">
          <div className="kbtn tour-press-b flex items-center justify-center" style={{ ...box(103, 164, 114, 32), ...text(14), paddingBottom: 0 }}>
            Put pet here
          </div>
        </div>
      )}
      {placing ? <MovingHand a={[182, 126]} b={[196, 184]} /> : <MovingHand once a={[250, 180]} b={[182, 126]} />}
    </>
  );
}

/** The food of the lesson first, then two others. */
function basketOf(animal: Animal) {
  const main = foodOf(animal, 'STAPLE') ?? foods[0];
  return [main, ...foods.filter((f) => f !== main).slice(0, 2)];
}

/** Food goes from the basket to the ground, and then into the bowl. */
export function FeedPicture({ animal }: { animal: Animal }) {
  const basket = basketOf(animal);
  const main = basket[0];
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full">
        <rect width={W} height={H} rx={16} fill="#9fd3ee" />
        <path d="M0 86Q90 62 180 82T320 74V204a16 16 0 0 1-16 16H16a16 16 0 0 1-16-16Z" fill="#86b765" />
        <ellipse cx={245} cy={122} rx={60} ry={11} fill="#5f8f4a" />
        <ellipse cx={96} cy={126} rx={30} ry={7} fill="none" stroke="#e8f6c8" strokeWidth={3} strokeDasharray="7 5" />
      </svg>
      <Thumb kind="pet" id={animal.id} alt="" color={animal.color} className="tour-hop" style={{ ...box(190, 16, 110, 110), position: 'absolute' }} />
      <Icon.Love className="tour-heart text-coral" style={box(284, 8, 30, 30)} />
      <svg viewBox="0 0 64 34" className="z-[5]" style={box(150, 104, 64, 34)}>
        <ellipse cx={32} cy={9} rx={29} ry={8} fill="#9c2f34" />
        <path d="M3 9Q32 26 61 9L54 29Q32 36 10 29Z" fill="#e4574c" />
      </svg>
      <Step n={1} at={[50, 100]} className="tour-on-a" />
      <Step n={2} at={[170, 78]} className="tour-on-b" />
      <div className="panel" style={{ ...box(8, 146, 304, 70), borderRadius: u(16) }} />
      {basket.map((f, i) => (
        <div key={f.id} className="tile" style={{ ...box(20 + i * 96, 153, 88, 56), borderRadius: u(12) }}>
          {i === 0 && <span className="tile tile-on tour-on-a absolute -inset-0.5" style={{ borderRadius: u(12) }} />}
          <Thumb kind="food" id={f.id} alt="" color={f.color} style={{ ...box(20, 3, 46, 46), position: 'absolute' }} />
        </div>
      ))}
      <Thumb kind="food" id={main.id} alt="" color={main.color} className="tour-food z-10" style={{ ...box(72, 82, 48, 48), position: 'absolute' }} />
      <MovingHand a={[70, 184]} b={[70, 184]} />
    </>
  );
}

/** From the side: one hand holds the phone, the other goes behind it, where the camera looks, and pinches. */
export function BehindPhonePicture() {
  return (
    <div className="absolute inset-0 overflow-hidden" style={{ borderRadius: u(16), background: 'linear-gradient(180deg, #a79ddd, #8379c4)' }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full">
        <defs>
          <linearGradient id="tour-light">
            <stop stopColor="#fff3b8" stopOpacity={0.95} />
            <stop offset={1} stopColor="#fff3b8" stopOpacity={0.15} />
          </linearGradient>
        </defs>
        <path className="tour-beam" d="M178 60L330 -14V178Z" fill="url(#tour-light)" />
      </svg>
      <ReachingChild />
      <span className="tour-on-b grid place-items-center rounded-full bg-[#2f8a52] text-white shadow-pop" style={box(274, 10, 36, 36)}>
        <Icon.Check style={{ width: u(26), height: u(26) }} />
      </span>
    </div>
  );
}

/** Only the hand, big and slow. */
export function PinchCloseUp() {
  return (
    <div className="tour-slow absolute inset-0 overflow-hidden" style={{ borderRadius: u(16), background: 'radial-gradient(circle at 35% 55%, #a9dcf5, #5d9fe0)' }}>
      <div className="absolute" style={{ left: u(92), top: u(146) }}>
        <PinchingHand width={484} />
        <PinchingHand width={484} dots />
      </div>
    </div>
  );
}

/** What the child sees: the arm goes behind the phone, and the hand shows on the screen. */
export function PinchPicture({ animal }: { animal: Animal }) {
  const basket = basketOf(animal);
  const a: Point = [84, 148], b: Point = [216, 152];
  return (
    <div className="absolute inset-0 overflow-hidden" style={{ borderRadius: u(16), background: '#8d83c9' }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full">
        <path d="M22 12H270V184H22Z" fill="#a9d8ef" />
        <path d="M22 66Q90 46 160 62T270 58V184H22Z" fill="#86b765" />
        <ellipse cx={94} cy={98} rx={27} ry={6} stroke="#e8f6c8" strokeWidth={3} strokeDasharray="7 5" fill="none" />
        <ellipse cx={226} cy={90} rx={40} ry={8} fill="#5f8f4a" />
      </svg>
      <Thumb kind="pet" id={animal.id} alt="" color={animal.color} className="tour-hop" style={{ ...box(184, 12, 82, 82), position: 'absolute' }} />
      <svg viewBox="0 0 64 34" style={box(152, 84, 56, 30)}>
        <ellipse cx={32} cy={9} rx={29} ry={8} fill="#9c2f34" />
        <path d="M3 9Q32 26 61 9L54 29Q32 36 10 29Z" fill="#e4574c" />
      </svg>
      {basket.map((f, i) => (
        <div key={f.id} style={{ ...box(30 + i * 78, 126, 70, 52), borderRadius: u(12), border: '2px solid #cfc9f0', background: '#453e79' }}>
          {i > 0 && <Thumb kind="food" id={f.id} alt="" color={f.color} style={{ ...box(14, 4, 40, 40), position: 'absolute' }} />}
        </div>
      ))}
      <ReachingHand a={a} b={b} />
      <span className="tour-on-a border-[#7fe3ff]" style={{ ...box(30, 126, 70, 52), borderWidth: u(4), borderRadius: u(12) }} />
      <Thumb kind="food" id={basket[0].id} alt="" color={basket[0].color} className="tour-grab" style={{ ...box(38, 132, 40, 40), position: 'absolute' }} />
      <Thumb kind="food" id={basket[0].id} alt="" color={basket[0].color} className="tour-food" style={{ ...box(73, 58, 44, 44), position: 'absolute' }} />
      <Icon.Love className="tour-heart text-coral" style={box(238, 18, 26, 26)} />
      <div className="absolute border-[#1f1b3f]" style={{ ...box(12, 2, 268, 192), borderWidth: u(10), borderRadius: u(20), boxShadow: '0 0 0 2px #c9c2f5' }} />
      <ReachingHand a={a} b={b} dots />
    </div>
  );
}

function StarColumn({ label, i, children }: { label: string; i: number; children: ReactNode }) {
  const at = 0.08 + i * 0.25;
  const off = { opacity: 0, transform: 'scale(0) rotate(-40deg)' }, on = { opacity: 1, transform: 'scale(1) rotate(0deg)' };
  const star = useLoop([{ ...off, offset: 0 }, { ...off, offset: at }, { opacity: 1, transform: 'scale(1.25) rotate(8deg)', offset: at + 0.06 }, { ...on, offset: at + 0.09 }, { ...on, offset: 0.95 }, { ...off, offset: 1 }]);
  const x = 8 + i * 104, y = i === 1 ? 2 : 14;
  return (
    <>
      <Icon.Star style={{ ...box(x + 4, y, 88, 88), color: '#5b548f' }} />
      <div ref={star} style={box(x + 4, y, 88, 88)}>
        <Icon.Star className="star-glow" style={{ width: '100%', height: '100%', color: '#ffc93c' }} />
      </div>
      <div className="tile" style={box(x, 106, 96, 110)}>
        {children}
        <span className="absolute inset-x-0 text-center" style={{ bottom: u(7), ...text(15) }}>{label}</span>
      </div>
    </>
  );
}

export function StarsPicture({ animal }: { animal: Animal }) {
  const food = foodOf(animal, 'STAPLE') ?? foods[0];
  const art = { ...box(11, 4, 70, 70), position: 'absolute' } as const;
  return (
    <>
      <StarColumn i={0} label="Feed"><Thumb kind="pet" id={animal.id} alt="" color={animal.color} style={art} /></StarColumn>
      <StarColumn i={1} label="Good food"><Thumb kind="food" id={food.id} alt="" color={food.color} style={art} /></StarColumn>
      <StarColumn i={2} label="Answer">
        <span className="grid place-items-center rounded-full bg-gold text-cocoa" style={{ ...box(18, 12, 56, 56), ...text(38) }}>?</span>
      </StarColumn>
    </>
  );
}
