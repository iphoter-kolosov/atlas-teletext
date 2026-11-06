/**
 * result-overlay.ts — overlay a decision result line onto a displayed page.
 *
 * The page is an immutable TeletextPage decoded from .tti; after a decision press
 * we must show the outcome ("SIGNED", "LATER", a seal reason) without reloading.
 * This returns a copy of the page with the result line stamped on the result row
 * in white, so the renderer and the screen-reader mirror both pick it up.
 */
import { ALPHA_COLOUR_CODE, type TeletextPage, type TeletextRow } from "@atlas/teletext";

/** Display row for the decision result line (above the Fastext prompt row 24). */
const RESULT_ROW = 23;

/** Stamp `text` (≤ 39 cells) on the result row in white; returns a new page. */
export function overlayResultLine(page: TeletextPage, text: string): TeletextPage {
  const label = text.slice(0, 39);
  const cells: number[] = new Array(40).fill(0x20);
  cells[0] = ALPHA_COLOUR_CODE.white; // one-cell colour attribute
  for (let i = 0; i < label.length && i + 1 < 40; i++) {
    cells[i + 1] = label.charCodeAt(i) & 0x7f;
  }
  const row: TeletextRow = { cells, isDoubleHeightShadow: false };
  const rows = page.rows.map((r, i) => (i === RESULT_ROW ? row : r));
  return { ...page, rows };
}
