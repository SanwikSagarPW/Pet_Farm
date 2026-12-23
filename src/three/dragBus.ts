/** Lets the DOM food tray start a 3D drag (the tray lives outside the <Canvas>). */
type StartFn = (foodId: string, x: number, y: number, pointerId: number) => void;
let listener: StartFn | null = null;
let feedSelected: (() => void) | null = null;

export const dragBus = {
  subscribe(fn: StartFn, feed: () => void) {
    listener = fn;
    feedSelected = feed;
    return () => {
      if (listener === fn) {
        listener = null;
        feedSelected = null;
      }
    };
  },
  start(foodId: string, x: number, y: number, pointerId: number) {
    listener?.(foodId, x, y, pointerId);
  },
  feed() {
    feedSelected?.();
  },
};
