/** Lets the DOM food tray start a 3D drag (the tray lives outside the <Canvas>). */
type StartFn = (foodId: string, x: number, y: number, pointerId: number) => void;
let listener: StartFn | null = null;
let feedSelected: (() => void) | null = null;
let giveFood: ((foodId: string) => void) | null = null;

export const dragBus = {
  subscribe(fn: StartFn, feed: () => void, give: (foodId: string) => void) {
    listener = fn;
    feedSelected = feed;
    giveFood = give;
    return () => {
      if (listener === fn) {
        listener = null;
        feedSelected = null;
        giveFood = null;
      }
    };
  },
  start(foodId: string, x: number, y: number, pointerId: number) {
    listener?.(foodId, x, y, pointerId);
  },
  /** One tap: the food goes straight to the bowl. */
  give(foodId: string) {
    giveFood?.(foodId);
  },
  feed() {
    feedSelected?.();
  },
};
