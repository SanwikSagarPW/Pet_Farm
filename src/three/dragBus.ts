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
  /** A tap on a card: the first puts the food down in front of the pet, the next feeds it. */
  give(foodId: string) {
    giveFood?.(foodId);
  },
  feed() {
    feedSelected?.();
  },
};
