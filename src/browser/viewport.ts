// The agent's browser window takes the shape of the Chrome panel on the dashboard,
// so the picture fills the panel without being cut. Between 400 and 760 px wide,
// willhaben shows its clean one-column list (no filter column, no ad space).

export const MIN_WIDTH = 400;
export const MAX_WIDTH = 760;
const ZOOM = 1.25; // a little more page than panel pixels, so the text stays readable

export type Size = { width: number; height: number };

export const DEFAULT_VIEWPORT: Size = { width: 560, height: 760 };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function viewportFor(panel: Size): Size {
  if (!(panel.width > 0) || !(panel.height > 0)) return DEFAULT_VIEWPORT;
  const width = clamp(Math.round(panel.width * ZOOM), MIN_WIDTH, MAX_WIDTH);
  const height = clamp(Math.round((width * panel.height) / panel.width), 240, 2000);
  return { width, height };
}

export const sameSize = (a: Size, b: Size) => Math.abs(a.width - b.width) < 4 && Math.abs(a.height - b.height) < 4;
