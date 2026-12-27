/**
 * Where an element is on screen, without making the browser redo its layout every frame.
 * Measured again a few times a second, and at once when the window changes size.
 */
const MAX_AGE = 250;
const cache = new WeakMap<Element, { rect: DOMRect; at: number }>();
let resizedAt = 0;
/** Window size in CSS px. Reading it from the window itself can make the browser redo its layout. */
export const viewport = { width: 1, height: 1 };
if (typeof window !== 'undefined') {
  const measure = () => {
    resizedAt = performance.now();
    viewport.width = window.innerWidth;
    viewport.height = window.innerHeight;
  };
  measure();
  for (const e of ['resize', 'orientationchange']) window.addEventListener(e, measure);
}

export function screenRect(el: Element) {
  const now = performance.now();
  let hit = cache.get(el);
  if (!hit || now - hit.at > MAX_AGE || hit.at <= resizedAt) cache.set(el, (hit = { rect: el.getBoundingClientRect(), at: now }));
  return hit.rect;
}
