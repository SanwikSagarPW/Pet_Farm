import { create } from 'zustand';
import type { ARMode } from './capabilities';

/** UI-facing AR state. Per-frame data (poses, matrices) is kept in refs, not here. */
interface ARState {
  mode: ARMode | null;
  status: 'off' | 'starting' | 'running' | 'error';
  message: string;
  /** A surface is under the reticle. */
  surfaceFound: boolean;
  placed: boolean;
  carry: 'hand' | 'touch' | 'ready' | 'flying' | null;
  rotation: number;
  sizeBoost: number;
  offset: { x: number; z: number };
  /** Floor AR: how far below the phone the surface is assumed to be. */
  surfaceHeight: 'floor' | 'table';
  placeRequest: number;
  set: (s: Partial<Omit<ARState, 'set' | 'reset' | 'requestPlace'>>) => void;
  requestPlace: () => void;
  reset: () => void;
}

const initial = {
  mode: null,
  status: 'off' as const,
  message: '',
  surfaceFound: false,
  placed: false,
  carry: null,
  rotation: 0,
  sizeBoost: 1,
  offset: { x: 0, z: 0 },
  surfaceHeight: 'table' as const,
  placeRequest: 0,
};

export const useAR = create<ARState>((set) => ({
  ...initial,
  set: (s) => set(s),
  requestPlace: () => set((s) => ({ placeRequest: s.placeRequest + 1 })),
  reset: () => set(initial),
}));

/** Assumed phone height above the surface, in metres. */
export const SURFACE_HEIGHT_M = { floor: 1.1, table: 0.4 };
