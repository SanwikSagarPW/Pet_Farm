import { gpuName } from './utils/support';

/**
 * One place that decides how much work the game does on this device.
 *
 * `quality` is a fixed starting point picked from the kind of device. `perf` is live: if frames
 * still arrive late, the governor (three/PerfGovernor.tsx) steps it down until play is smooth.
 * Add ?quality=low|mid|high to the address to force a tier while testing.
 */
export type Tier = 'low' | 'mid' | 'high';

export interface Quality {
  tier: Tier;
  /** Highest canvas pixel ratio. */
  dpr: number;
  /** Size of the grid cells pets are meshed with (stage units). Bigger = fewer triangles. */
  petCell: number;
  /** Fur layers on the main pet, and on the small pets in cards. */
  shells: number;
  cardShells: number;
  /** Fur strands per unit. Fewer strands need fewer layers to look full. */
  strands: number;
  /** Rounds of smoothing on the low-poly food models (each one multiplies triangles by 4). */
  foodSmoothing: number;
  /** Small 3D cards redrawn per frame. */
  cardsPerFrame: number;
  /** Highest frame rate. An even 30 (the camera's own rate) beats an uneven 45, and saves battery. */
  fps: number;
  /** When the small 3D cards move: always, everywhere but AR, or never (drawn once). */
  cardsMove: 'always' | 'notInAR' | 'never';
  /** Snap the people cut-out to the camera picture (costs a video texture). */
  sharpEdges: boolean;
  /** WebXR render resolution relative to the device default. */
  xrScale: number;
  /** A size camera chips deliver directly, so nothing has to rescale it before it reaches the GPU. */
  camera: { width: number; height: number; fps: number };
  vision: {
    /** Long side of the picture hands are looked for in, px (for 16:9; other shapes get as many pixels). People use PERSON_SIZE. */
    frameSize: number;
    /** All rates are steady and in whole camera pictures (33 ms), so the phone stays cool. */
    /** ms between hand checks while a hand is in view, and while there is none. */
    handMs: number;
    /** The same while the hand moves or pinches: 50 = 20 a second, 25 = 40 a second (needs a camera faster than 30). */
    activeMs: number;
    idleMs: number;
    /** ms between person-mask updates while someone is in view (0 = no person mask). */
    personMs: number;
    /** Floor AR: ms between floor checks, and the long side of the picture they use, px. */
    floorMs: number;
    floorSize: number;
    /** With 1, the costly "find a hand" step is skipped while a hand is being followed. */
    hands: 1 | 2;
    /** Both models may run on the same camera frame. */
    together: boolean;
  };
}

const TIERS: Record<Tier, Quality> = {
  low: {
    tier: 'low', dpr: 1, petCell: 0.028, shells: 4, cardShells: 3, strands: 62, foodSmoothing: 0, cardsPerFrame: 1, fps: 30, cardsMove: 'never', sharpEdges: false, xrScale: 0.7,
    camera: { width: 640, height: 480, fps: 30 },
    vision: { frameSize: 320, handMs: 100, activeMs: 50, idleMs: 266, personMs: 0, floorMs: 66, floorSize: 160, hands: 1, together: false },
  },
  mid: {
    tier: 'mid', dpr: 1.5, petCell: 0.021, shells: 7, cardShells: 4, strands: 90, foodSmoothing: 1, cardsPerFrame: 1, fps: 60, cardsMove: 'notInAR', sharpEdges: true, xrScale: 0.85,
    camera: { width: 1280, height: 720, fps: 60 },
    vision: { frameSize: 480, handMs: 66, activeMs: 25, idleMs: 166, personMs: 100, floorMs: 66, floorSize: 224, hands: 1, together: false },
  },
  high: {
    tier: 'high', dpr: 1.75, petCell: 0.016, shells: 11, cardShells: 6, strands: 115, foodSmoothing: 1, cardsPerFrame: 3, fps: 60, cardsMove: 'always', sharpEdges: true, xrScale: 1,
    camera: { width: 1280, height: 720, fps: 60 },
    vision: { frameSize: 640, handMs: 33, activeMs: 25, idleMs: 100, personMs: 66, floorMs: 66, floorSize: 224, hands: 2, together: true },
  },
};

export interface DeviceInfo {
  mobile: boolean;
  cores: number;
  /** GB, or undefined where the browser doesn't say (Safari, Firefox). */
  memory?: number;
  /** Graphics chip name, '' where the browser hides it. */
  gpu?: string;
}

/** Graphics chips found in budget phones, plus software rendering. */
const WEAK_GPU = /Mali-(4\d\d|T\d|G31|G5[12]\b)|Adreno \(TM\) ([2-5]\d\d|61[02])|PowerVR.*(GE8|SGX|G6)|IMG BXM|SwiftShader|llvmpipe/i;

/**
 * Phones never get the desktop tier: a modern phone reports 8 cores and 8 GB like a laptop,
 * but has a fraction of the GPU and slows down as it warms up.
 */
export function pickTier({ mobile, cores, memory, gpu = '' }: DeviceInfo): Tier {
  if (cores <= 2 || WEAK_GPU.test(gpu) || (memory !== undefined && memory <= 2)) return 'low';
  if (mobile) return memory !== undefined && (memory <= 3 || cores <= 4) ? 'low' : 'mid';
  return cores <= 4 || (memory !== undefined && memory <= 4) ? 'mid' : 'high';
}

function detect(): Tier {
  if (typeof window === 'undefined') return 'high';
  const forced = new URLSearchParams(location.search).get('quality');
  if (forced === 'low' || forced === 'mid' || forced === 'high') return forced;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const touchMac = /Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1; // iPads say they are Macs
  const mobile = touchMac || /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent) || !!window.matchMedia?.('(pointer: coarse)').matches;
  // Budget phones often report 8 cores and 4 GB, so the graphics chip is the best clue.
  return pickTier({ mobile, cores: nav.hardwareConcurrency ?? 4, memory: nav.deviceMemory, gpu: gpuName() });
}

export const quality: Quality = TIERS[detect()];

/** Live settings, lowered step by step by the governor. */
export const perf = {
  level: 0,
  dpr: Math.min(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1, quality.dpr),
  /** Rendered frames per second. Also stops 90/120 Hz phones from doing double the work. */
  fps: quality.fps,
  /** Share of fur layers drawn. */
  fur: 1,
  sharpEdges: quality.sharpEdges,
  /** Multiplies the time between vision frames. */
  visionSlowdown: 1,
};

const lowerDpr = (min: number) => () => (perf.dpr = Math.max(min, perf.dpr * 0.8));
const STEPS: Array<() => void> = [
  lowerDpr(0.8),
  () => {
    perf.fur = 0.6;
    perf.sharpEdges = false;
  },
  () => {
    // A steady 30 looks much smoother than an uneven 40.
    perf.fps = 30;
    perf.visionSlowdown = 1.4;
  },
  lowerDpr(0.7),
  () => {
    perf.fur = 0.4;
    perf.visionSlowdown = 2;
  },
];

/** Steps that only change the page's 3D resolution. WebXR has its own, fixed when it starts (`xrScale`). */
const DPR_ONLY = [0, 3];

/** Drops one step. Returns false when there is nothing left to give up. */
export function stepDown(inXR = false) {
  do {
    const step = STEPS[perf.level];
    if (!step) return false;
    step();
  } while (DPR_ONLY.includes(perf.level++) && inXR);
  return true;
}