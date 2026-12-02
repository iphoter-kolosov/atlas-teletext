/**
 * Show mode screen maths (tv-ui REQ-SHOW-002, REQ-SHOW-003). Pure, no DOM.
 *
 * The canvas is 480 × 500; the display is 4:3, so at scale k the screen is
 * round(500·k·4/3) × 500·k CSS px (667 × 500 at 1×, 1333 × 1000 at 2×).
 *
 * `remoteH` is everything below the glass except the bezel itself: the remote's height
 * plus SHOW_GAP plus SHOW_CHIN. The bezel (2 × `bezel`) is taken off both axes.
 */
import { CANVAS_H } from "./renderer/canvas-renderer.js";

/** Bezel on each side of the glass, desktop, CSS px. */
export const SHOW_BEZEL = 18;
/** Bezel on each side, phone (width ≤ 480 px). */
export const SHOW_BEZEL_PHONE = 8;
/** Strip under the glass that carries the ON AIR lamp, CSS px. */
export const SHOW_CHIN = 18;
/** Gap between the set and the remote, CSS px. */
export const SHOW_GAP = 12;
/** Smallest fractional scale when the height is the limit; below this the page scrolls vertically instead. */
export const SHOW_MIN_SCALE = 0.25;

/** Teletext rows on the screen. */
const ROWS = 25;
/** Smallest whole-pixel cell height used; below this the screen scales fractionally. */
export const MIN_CELL_H = 6;

/** Display width at scale 1: 500 · 4/3. */
const NATIVE_CSS_W = (CANVAS_H * 4) / 3;

export interface ShowLayout {
  /** cssH / 500: the screen is 25 whole-pixel rows of cssH / 25 px (fractional only below MIN_CELL_H). */
  readonly scale: number;
  /** Screen (canvas) CSS width, whole pixels, never wider than the viewport. */
  readonly cssW: number;
  /** Screen (canvas) CSS height, whole pixels. */
  readonly cssH: number;
}

/** Bezel width for a viewport: thin on phones. */
export function showBezel(vw: number): number {
  return vw <= 480 ? SHOW_BEZEL_PHONE : SHOW_BEZEL;
}

/**
 * Largest screen made of whole-pixel cells that fits width and height (on a phone the width
 * is the limit, so the screen is nearly full width).
 * Throws a RangeError for a viewport below 1 px or a negative / non-finite remote height.
 */
export function showLayout(
  vw: number,
  vh: number,
  remoteH: number,
  bezel: number = SHOW_BEZEL
): ShowLayout {
  if (!(vw >= 1) || !Number.isFinite(vw) || !(vh > 0) || !Number.isFinite(vh)) {
    throw new RangeError(
      `showLayout: viewport ${vw}×${vh} must be at least 1 px wide and positive`
    );
  }
  if (!(remoteH >= 0) || !Number.isFinite(remoteH) || !(bezel >= 0) || !Number.isFinite(bezel)) {
    throw new RangeError(
      `showLayout: remoteH ${remoteH} and bezel ${bezel} must be finite and ≥ 0`
    );
  }

  const availW = Math.max(1, Math.floor(vw) - 2 * bezel);
  const availH = vh - remoteH - 2 * bezel;

  // Whole-pixel cells (REQ-SHOW-026): the screen is 25 rows of `cellH` CSS px, the largest
  // whole number that fits the height and, at the 4:3 display aspect, the width. Every
  // teletext row then owns exactly `cellH` screen rows, so nearest-neighbour scaling repeats
  // the same source rows in every cell (no row is a pixel taller than its neighbour).
  // Integer multiples of the canvas (cellH 20, 40, …) are a special case of this.
  const fitsWidth = (h: number): boolean => Math.round((h * 4) / 3) <= availW;
  let cellH = Math.floor(availH / ROWS);
  while (cellH > 1 && !fitsWidth(ROWS * cellH)) cellH--;
  if (cellH >= MIN_CELL_H) {
    const cssH = ROWS * cellH;
    return { scale: cssH / CANVAS_H, cssW: Math.round((cssH * 4) / 3), cssH };
  }

  // Too small for whole-pixel cells of a readable size: fractional, the width limit wins.
  const wScale = availW / NATIVE_CSS_W;
  const hScale = availH / CANVAS_H;
  const scale = Math.min(wScale, Math.max(SHOW_MIN_SCALE, hScale));
  return {
    scale,
    cssW: Math.max(1, Math.min(availW, Math.round(scale * NATIVE_CSS_W))),
    cssH: Math.max(1, Math.round(scale * CANVAS_H)),
  };
}
