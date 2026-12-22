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
  /** Cards keep moving while AR is running. */
  cardsMoveInAR: boolean;
  /** Snap the people cut-out to the camera picture (costs a video texture). */
  sharpEdges: boolean;
  /** WebXR render resolution relative to the device default. */
  xrScale: number;
  camera: { width: number; height: number };
  vision: {
    /** Long side of analysed frames, px. */
    frameSize: number;
    /** ms between hand checks while a hand is in view, and while there is none. */
    handMs: number;
    idleMs: number;
    /** ms between person-mask updates while someone is in view (0 = no person mask). */
    personMs: number;
    /** With 1, the costly "find a hand" step is skipped while a hand is being followed. */
    hands: 1 | 2;
    /** Both models may run on the same camera frame. */
    together: boolean;
  };
}

const TIERS: Record<Tier, Quality> = {
  low: {
    tier: 'low', dpr: 1, petCell: 0.026, shells: 5, cardShells: 3, strands: 70, foodSmoothing: 0, cardsPerFrame: 1, cardsMoveInAR: false, sharpEdges: false, xrScale: 0.7,
    camera: { width: 640, height: 480 },
    vision: { frameSize: 320, handMs: 90, idleMs: 280, personMs: 0, hands: 1, together: false },
  },
  mid: {
    tier: 'mid', dpr: 1.5, petCell: 0.021, shells: 8, cardShells: 4, strands: 90, foodSmoothing: 1, cardsPerFrame: 1, cardsMoveInAR: false, sharpEdges: true, xrScale: 0.85,
    camera: { width: 960, height: 540 },
    vision: { frameSize: 480, handMs: 50, idleMs: 180, personMs: 100, hands: 1, together: false },
  },
  high: {
    tier: 'high', dpr: 1.75, petCell: 0.016, shells: 11, cardShells: 6, strands: 115, foodSmoothing: 1, cardsPerFrame: 3, cardsMoveInAR: true, sharpEdges: true, xrScale: 1,
    camera: { width: 1280, height: 720 },
    vision: { frameSize: 640, handMs: 33, idleMs: 80, personMs: 40, hands: 2, together: true },
  },
};

export interface DeviceInfo {
  mobile: boolean;
  cores: number;
  /** GB, or undefined where the browser doesn't say (Safari, Firefox). */
  memory?: number;
}

/**
 * Phones never get the desktop tier: a modern phone reports 8 cores and 8 GB like a laptop,
 * but has a fraction of the GPU and slows down as it warms up.
 */
export function pickTier({ mobile, cores, memory }: DeviceInfo): Tier {
  if (cores <= 2 || (memory !== undefined && memory <= 2)) return 'low';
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
  return pickTier({ mobile, cores: nav.hardwareConcurrency ?? 4, memory: nav.deviceMemory });
}

export const quality: Quality = TIERS[detect()];

/** Live settings, lowered step by step by the governor. */
export const perf = {
  level: 0,
  dpr: Math.min(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1, quality.dpr),
  /** Rendered frames per second. Also stops 90/120 Hz phones from doing double the work. */
  fps: 60,
  /** Share of fur layers drawn. */
  fur: 1,
  sharpEdges: quality.sharpEdges,
  /** Multiplies the time between vision frames. */
  visionSlowdown: 1,
};

const STEPS: Array<() => void> = [
  () => (perf.dpr = Math.max(0.8, perf.dpr * 0.8)),
  () => {
    perf.fur = 0.6;
    perf.sharpEdges = false;
  },
  () => {
    // A steady 30 looks much smoother than an uneven 40.
    perf.fps = 30;
    perf.visionSlowdown = 1.4;
  },
  () => (perf.dpr = Math.max(0.7, perf.dpr * 0.8)),
  () => {
    perf.fur = 0.4;
    perf.visionSlowdown = 2;
  },
];

/** Drops one step. Returns false when there is nothing left to give up. */
export function stepDown() {
  const step = STEPS[perf.level];
  if (!step) return false;
  step();
  perf.level++;
  return true;
}