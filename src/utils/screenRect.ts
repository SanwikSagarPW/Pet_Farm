/**
 * Where an element is on screen, without making the browser redo its layout every frame.
 * Measured again a few times a second, and at once when the window changes size.
 */
const MAX_AGE = 250;
const cache = new WeakMap<Element, { rect: DOMRect; at: number }>();
let resizedAt = 0;
if (typeof window !== 'undefined') for (const e of ['resize', 'orientationchange']) window.addEventListener(e, () => (resizedAt = performance.now()));

export function screenRect(el: Element) {
  const now = performance.now();
  let hit = cache.get(el);
  if (!hit || now - hit.at > MAX_AGE || hit.at <= resizedAt) cache.set(el, (hit = { rect: el.getBoundingClientRect(), at: now }));
  return hit.rect;
}
