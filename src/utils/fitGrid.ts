export interface GridFit {
  cols: number;
  /** Tile height, picture size and text size, in px. */
  height: number;
  thumb: number;
  font: number;
}

const PAD = 10;

/** The number of columns that gives `count` tiles the biggest pictures with all of them inside w x h. */
export function fitGrid(count: number, w: number, h: number, gap: number): GridFit {
  let best: GridFit = { cols: 1, height: 0, thumb: -Infinity, font: 10 };
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const cw = (w - gap * (cols - 1)) / cols, ch = (h - gap * (rows - 1)) / rows;
    // Room for the longest word on one line, and for two lines when tiles are narrow.
    const font = Math.max(9, Math.min(20, (cw - PAD) / 5.6, ch / 5));
    const label = font * 1.15 * (cw - PAD < font * 9 ? 2 : 1);
    const thumb = Math.floor(Math.min(150, cw - PAD, ch - PAD - label));
    if (thumb > best.thumb) best = { cols, thumb, font, height: Math.floor(Math.min(ch, (thumb + label) * 1.12 + PAD)) };
  }
  return best;
}
