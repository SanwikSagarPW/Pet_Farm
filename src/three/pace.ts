/**
 * Saves battery in Camera Play: while nothing much is going on, the 3D picture is drawn at half
 * rate. Anything lively calls `stir()` to get the full rate back at once. Vision, hands and the
 * cursor keep their own speed, only drawing slows down.
 */
let busyUntil = 0;

/** Full frame rate for at least `ms` from now. */
export function stir(ms = 800, now = performance.now()) {
  busyUntil = Math.max(busyUntil, now + ms);
}

export const calm = (now = performance.now()) => now > busyUntil;
