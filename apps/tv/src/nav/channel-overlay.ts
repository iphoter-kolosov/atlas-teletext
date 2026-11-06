/**
 * channel-overlay.ts — stamp "Your channel: KEY" onto the index page (100).
 *
 * The visitor's sandbox channel key is a client-side value (sessionStorage), so
 * it is overlaid onto the decoded index page before render, the same mechanism
 * `result-overlay.ts` uses for a decision result. A judge reads the key here and
 * on the remote panel, then connects their agent to `…/mcp?channel=<key>`
 * (mcp-contract REQ-SAFE-011). Pure: returns a new page, never mutates the input.
 */
import { ALPHA_COLOUR_CODE, type TeletextPage, type TeletextRow } from "@atlas/teletext";
import { getChannelKey } from "../api/channel.js";

/** A spare row on the index page (100) for the channel line. */
const CHANNEL_ROW = 19;

/**
 * Return a copy of the index page with "Your channel: KEY" stamped in cyan on a
 * spare row. When there is no channel key (non-browser context) the page is
 * returned unchanged.
 */
export function overlayChannelLine(page: TeletextPage): TeletextPage {
  const key = getChannelKey();
  if (!key) return page;
  const label = `Your channel: ${key}`.slice(0, 39);
  const cells: number[] = new Array(40).fill(0x20);
  cells[0] = ALPHA_COLOUR_CODE.cyan; // one-cell colour attribute
  for (let i = 0; i < label.length && i + 1 < 40; i++) {
    cells[i + 1] = label.charCodeAt(i) & 0x7f;
  }
  const row: TeletextRow = { cells, isDoubleHeightShadow: false };
  const rows = page.rows.map((r, i) => (i === CHANNEL_ROW ? row : r));
  return { ...page, rows };
}
