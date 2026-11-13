/**
 * Film mode (tv-ui REQ-FILM-001…006): a recording-friendly layout enabled by `?film=1`.
 * Pure helpers; the DOM wiring lives in app.ts.
 */

/** True only when the query string carries `film=1`. Any other value (or none) is off. */
export function isFilmMode(search: string): boolean {
  return new URLSearchParams(search).get("film") === "1";
}

/**
 * Smallest gap, in screen pixels, between the top of row 0 / the bottom of row 24 and
 * the window edge (REQ-FILM-001). Row 0 starts with the header and the clock; with no
 * gap their tops sat on the edge and a few pixels of slack clipped them at 1920 × 1080.
 */
export const FILM_MIN_INSET = 4;

export interface ScreenSize {
  /** Screen box width in CSS px: 40 · cellW. */
  readonly cssW: number;
  /** Screen box height in CSS px: 25 · cellH. */
  readonly cssH: number;
  /** Width of one character cell on screen, whole pixels. */
  readonly cellW: number;
  /** Height of one character row on screen, whole pixels. */
  readonly cellH: number;
  /** Left edge of the box in the window, whole pixels. */
  readonly offsetX: number;
  /** Top edge of the box in the window, whole pixels. */
  readonly offsetY: number;
}

const COLS = 40;
const ROWS = 25;

/**
 * 4:3 screen made of whole-pixel cells (REQ-FILM-001).
 *
 * - cellH = largest integer with 25·cellH ≤ vh − 2·FILM_MIN_INSET, so every row, the first
 *   and the last included, lies fully inside the window with at least FILM_MIN_INSET above
 *   and below.
 * - cellW = min(floor(5·cellH/6), floor(vw/40)): 40·cellW : 25·cellH = 4:3 exactly when
 *   cellH is a multiple of 6 (5/6 is the cell aspect), otherwise within one cell of it.
 *   When the width is the limit, cellH shrinks to floor(6·cellW/5) to stay 4:3.
 * - The offsets are integers, so the box sits on whole screen pixels.
 *
 * Throws a RangeError when the window cannot hold one pixel per cell (no silent fallback).
 */
export function filmScreenSize(viewportW: number, viewportH: number): ScreenSize {
  if (!(viewportW > 0) || !(viewportH > 0)) {
    throw new RangeError(`filmScreenSize: viewport ${viewportW}×${viewportH} must be positive`);
  }
  const vw = Math.floor(viewportW);
  const vh = Math.floor(viewportH);
  const cellHByHeight = Math.floor((vh - 2 * FILM_MIN_INSET) / ROWS);
  const cellW = Math.min(Math.floor((cellHByHeight * 5) / 6), Math.floor(vw / COLS));
  if (cellHByHeight < 1 || cellW < 1) {
    throw new RangeError(
      `filmScreenSize: viewport ${vw}×${vh} is too small for ${COLS}×${ROWS} cells with a ${FILM_MIN_INSET}px inset`
    );
  }
  const cellH = Math.min(cellHByHeight, Math.floor((cellW * 6) / 5));
  const cssW = COLS * cellW;
  const cssH = ROWS * cellH;
  return {
    cssW,
    cssH,
    cellW,
    cellH,
    offsetX: Math.floor((vw - cssW) / 2),
    offsetY: Math.floor((vh - cssH) / 2),
  };
}
