/**
 * A small page-contract check for the sandbox tests (REQ-SB-014): a built page is
 * 25 rows × 40 cells, every cell 0x00–0x7F, and every *text* cell (anything the
 * builder wrote as G0) that is ≥ 0x20 is within 0x20–0x7F. We also round-trip the
 * page through `.tti` and require the decoded cells to match, which is the real
 * proof the page is a valid Level 1 page.
 */

import { type TeletextPage, decodeTti, encodeTti } from "@atlas/teletext";

export interface ContractResult {
  readonly ok: boolean;
  readonly reason?: string;
}

/** Check structural shape + that every cell is a legal 7-bit code. */
export function checkPageContract(page: TeletextPage): ContractResult {
  if (page.rows.length !== 25) {
    return { ok: false, reason: `expected 25 rows, got ${page.rows.length}` };
  }
  for (let r = 0; r < page.rows.length; r++) {
    const row = page.rows[r];
    if (!row) return { ok: false, reason: `row ${r} missing` };
    if (row.cells.length !== 40) {
      return { ok: false, reason: `row ${r} has ${row.cells.length} cells, expected 40` };
    }
    for (let c = 0; c < row.cells.length; c++) {
      const code = row.cells[c] ?? 0;
      if (code < 0x00 || code > 0x7f || !Number.isInteger(code)) {
        return { ok: false, reason: `row ${r} col ${c} has illegal code ${code}` };
      }
    }
  }
  if (page.fastextLinks.length !== 6) {
    return { ok: false, reason: `expected 6 fastext links, got ${page.fastextLinks.length}` };
  }
  // Round-trip: encode then decode; the single decoded page's cells must match.
  const decoded = decodeTti(encodeTti(page));
  if (!decoded.ok) return { ok: false, reason: `decode failed: ${decoded.error.reason}` };
  const back = decoded.value[0];
  if (!back) return { ok: false, reason: "decode produced no page" };
  for (let r = 0; r < 25; r++) {
    const a = page.rows[r]?.cells ?? [];
    const b = back.rows[r]?.cells ?? [];
    for (let c = 0; c < 40; c++) {
      if ((a[c] ?? 0x20) !== (b[c] ?? 0x20)) {
        return { ok: false, reason: `round-trip mismatch at row ${r} col ${c}` };
      }
    }
  }
  return { ok: true };
}

/** True when every text cell of the page is G0-only (0x20–0x7F), ignoring attrs < 0x20. */
export function isG0Only(page: TeletextPage): boolean {
  for (const row of page.rows) {
    for (const code of row.cells) {
      if (code > 0x7f) return false;
    }
  }
  return true;
}
