/** Lets the DOM food tray start a 3D drag (the tray lives outside the <Canvas>). */
type StartFn = (foodId: string, x: number, y: number, pointerId: number) => void;
let listener: StartFn | null = null;

export const dragBus = {
  subscribe(fn: StartFn) {
    listener = fn;
    return () => {
      if (listener === fn) listener = null;
    };
  },
  start(foodId: string, x: number, y: number, pointerId: number) {
    listener?.(foodId, x, y, pointerId);
  },
};
