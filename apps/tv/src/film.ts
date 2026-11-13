/**
 * Film mode (tv-ui REQ-FILM-001…004): a recording-friendly layout enabled by `?film=1`.
 * Pure helpers; the DOM wiring lives in app.ts.
 */

/** True only when the query string carries `film=1`. Any other value (or none) is off. */
export function isFilmMode(search: string): boolean {
  return new URLSearchParams(search).get("film") === "1";
}

export interface ScreenSize {
  readonly cssW: number;
  readonly cssH: number;
}

/**
 * 4:3 screen that fills the window height (REQ-FILM-001).
 * If the window is narrower than 4:3, the width is the limit and the height follows.
 */
export function filmScreenSize(viewportW: number, viewportH: number): ScreenSize {
  if (!(viewportW > 0) || !(viewportH > 0)) {
    throw new RangeError(`filmScreenSize: viewport ${viewportW}×${viewportH} must be positive`);
  }
  const fullHeightW = Math.round((viewportH * 4) / 3);
  if (fullHeightW <= viewportW) return { cssW: fullHeightW, cssH: Math.round(viewportH) };
  return { cssW: Math.round(viewportW), cssH: Math.round((viewportW * 3) / 4) };
}
