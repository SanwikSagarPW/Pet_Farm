/** Camera pictures arrive every 33 ms, give or take: being a hair early must not cost a whole picture. */
const EARLY = 8;
const PICTURE = 1000 / 30;

/** Rounds up to whole camera pictures: anything in between would make the checks come unevenly. */
export const wholePictures = (ms: number) => Math.max(1, Math.ceil((ms - EARLY) / PICTURE)) * PICTURE;

/** A steady beat for work that must not run every frame. Missed beats are dropped, never caught up in a burst. */
export class Beat {
  private last = -Infinity;

  /** How due the next check is (1 or more = now). */
  due(now: number, every: number) {
    return (now - this.last + EARLY) / every;
  }

  take(now: number, every: number) {
    const next = this.last + every;
    this.last = Math.abs(now - next) < every / 2 ? next : now;
  }
}
