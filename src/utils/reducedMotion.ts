const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

/** The system's "reduce motion" setting, read live so a change applies without reloading. */
export const reducedMotion = () => !!query?.matches;
