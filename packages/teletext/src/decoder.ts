/**
 * decodeTti() — decode a .tti (MRG Systems format) string to TeletextPage[].
 *
 * Source: .kiro/steering/teletext-spec.md — verified 31.10.2026 against vbit2 sources.
 *
 * Decoding rules for OL lines (from teletext-spec.md):
 *   ESC (0x1B) + next char → code = (next & 0x3F)
 *   Bytes 0x80–0x9F → code = (byte & 0x7F)
 *   Any raw byte < 0x20 that is not ESC → end of row
 *   At most 40 cells; extra characters are dropped.
 *   Rows shorter than 40 are padded with 0x20.
 *
 * FL absent link sentinel: "8FF" (teletext null-link: magazine 8, page FF).
 * The legacy "000" value is also treated as absent for compatibility with
 * files written by older encoders.
 */

import { makePageAddress } from "./address.js";
import { type Result, type TeletextError, err, ok } from "./errors.js";
import {
  ABSENT_LINK,
  type Cell,
  type FastextLink,
  type TeletextPage,
  type TeletextRow,
  makeEmptyRow,
} from "./page.js";

// ---------------------------------------------------------------------------
// Row decoding
// ---------------------------------------------------------------------------

/**
 * Decode an OL text payload to a 40-cell array.
 *
 * Walk characters:
 * - ESC (0x1B) + next char → cell = (nextCharCode & 0x3F)
 * - 0x80–0x9F → cell = (charCode & 0x7F)
 * - charCode < 0x20 (and not ESC) → stop
 * - otherwise → cell = charCode
 * Stop at 40 cells. Pad to 40 with 0x20.
 */
export function decodeRow(text: string): Cell[] {
  const cells: Cell[] = [];
  let i = 0;
  while (i < text.length && cells.length < 40) {
    const code = text.charCodeAt(i);
    if (code === 0x1b) {
      // ESC sequence
      if (i + 1 < text.length) {
        const next = text.charCodeAt(i + 1);
        cells.push(next & 0x3f);
        i += 2;
      } else {
        // Lone ESC at end of string — skip
        i += 1;
      }
    } else if (code >= 0x80 && code <= 0x9f) {
      cells.push(code & 0x7f);
      i += 1;
    } else if (code < 0x20) {
      // Raw control byte (not ESC) — end of row
      break;
    } else {
      cells.push(code);
      i += 1;
    }
  }
  // Pad to 40 with 0x20 (space)
  while (cells.length < 40) {
    cells.push(0x20);
  }
  return cells;
}

// ---------------------------------------------------------------------------
// Shadow row reconstruction
// ---------------------------------------------------------------------------

/**
 * Determine which row indices are double-height shadow rows by scanning for
 * the DOUBLE_HEIGHT attribute (0x0D) in each row's cells.
 *
 * A row at index r+1 is a shadow if any cell in row r contains 0x0D.
 * This reconstructs the `isDoubleHeightShadow` field that is not stored in .tti.
 */
function computeShadowRows(rows: Map<number, TeletextRow>): Set<number> {
  const shadows = new Set<number>();
  for (const [idx, row] of rows) {
    if (row.cells.some((c) => c === 0x0d)) {
      shadows.add(idx + 1);
    }
  }
  return shadows;
}

// ---------------------------------------------------------------------------
// Accumulator for building pages during parsing
// ---------------------------------------------------------------------------

interface PageAccumulator {
  magazine: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  page: number;
  subpage: number;
  rows: Map<number, TeletextRow>;
  cycleTime: number;
  pageStatus: number;
  subcode: number;
  region: number;
  fastextLinks: FastextLink[];
}

function freshAccumulator(
  magazine: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8,
  page: number,
  subpage: number
): PageAccumulator {
  return {
    magazine,
    page,
    subpage,
    rows: new Map(),
    cycleTime: 8,
    pageStatus: 0x8000,
    subcode: 0x0000,
    region: 0,
    fastextLinks: Array.from({ length: 6 }, () => ABSENT_LINK),
  };
}

function finalizeAccumulator(acc: PageAccumulator): TeletextPage {
  const addrResult = makePageAddress(acc.magazine, acc.page, acc.subpage);
  if (!addrResult.ok) {
    throw new Error(
      `BUG: accumulator has invalid address — ${addrResult.error.reason}`
    );
  }

  const shadowRows = computeShadowRows(acc.rows);

  // Build 25 rows; use stored rows where present, empty rows otherwise.
  const rows: TeletextRow[] = [];
  for (let i = 0; i <= 24; i++) {
    const stored = acc.rows.get(i);
    if (stored) {
      rows.push({
        cells: stored.cells,
        isDoubleHeightShadow: shadowRows.has(i),
      });
    } else {
      rows.push(makeEmptyRow());
    }
  }
  // Append any rows beyond index 24 (packet 28 etc.) in order.
  const extraIndices = [...acc.rows.keys()].filter((k) => k > 24).sort((a, b) => a - b);
  for (const idx of extraIndices) {
    const row = acc.rows.get(idx);
    if (row) {
      rows.push({
        cells: row.cells,
        isDoubleHeightShadow: shadowRows.has(idx),
      });
    }
  }

  return {
    address: addrResult.value,
    rows,
    fastextLinks: [...acc.fastextLinks],
    cycleTime: acc.cycleTime,
    pageStatus: acc.pageStatus,
    subcode: acc.subcode,
    region: acc.region,
  };
}

// ---------------------------------------------------------------------------
// Fastext link parsing
// ---------------------------------------------------------------------------

/**
 * Parse a single Fastext hex page string (e.g. "100", "8FF", "000").
 *
 * Absent sentinels:
 *   "8FF" — the standard null-link value written by our encoder.
 *   "000" — legacy absent value (not a valid magazine digit, treated as absent).
 *
 * Otherwise: first char = magazine digit (1–8), next two = page hex.
 */
function parseFastextHex(s: string): FastextLink {
  const trimmed = s.trim().toUpperCase();
  // Both "8FF" null-link sentinel and "000" legacy absent → absent
  if (trimmed === "8FF" || trimmed === "000") return ABSENT_LINK;
  if (trimmed.length < 3) return ABSENT_LINK;
  const magChar = trimmed[0];
  if (!magChar) return ABSENT_LINK;
  const mag = Number.parseInt(magChar, 10);
  if (mag < 1 || mag > 8) return ABSENT_LINK;
  const pageHex = trimmed.slice(1, 3);
  const page = Number.parseInt(pageHex, 16);
  if (Number.isNaN(page) || page < 0 || page > 0xff) return ABSENT_LINK;
  // If the parsed address is magazine 8 page FF, it is also a null-link.
  if (mag === 8 && page === 0xff) return ABSENT_LINK;
  const addrResult = makePageAddress(mag, page, 0);
  if (!addrResult.ok) return ABSENT_LINK;
  return { present: true, address: addrResult.value };
}

// ---------------------------------------------------------------------------
// Main decoder
// ---------------------------------------------------------------------------

/**
 * Decode a .tti format string into an array of TeletextPage objects.
 * One PN line starts a new page; subsequent OL/FL/SC/PS/RE/CT lines apply
 * to the current page.
 *
 * Returns an error if the input cannot be parsed at all.
 * Individual bad lines are skipped (unknown keys) or produce partial errors.
 */
export function decodeTti(source: string): Result<TeletextPage[], TeletextError> {
  const lines = source.split(/\r?\n/);
  const pages: TeletextPage[] = [];
  let current: PageAccumulator | null = null;

  for (const line of lines) {
    if (line.trim() === "") continue;

    // Split on first comma only
    const commaIdx = line.indexOf(",");
    if (commaIdx === -1) continue; // no key,value — skip

    const key = line.slice(0, commaIdx).trim().toUpperCase();
    const value = line.slice(commaIdx + 1);

    switch (key) {
      case "PN": {
        // PN,mppss — m = magazine digit, pp = page hex, ss = subpage decimal
        // Finalize previous page if any
        if (current !== null) {
          pages.push(finalizeAccumulator(current));
        }
        const pn = value.trim();
        if (pn.length < 5) {
          return err("DECODE_INVALID_PN", `PN value too short: "${pn}"`);
        }
        const magChar = pn[0];
        if (!magChar) {
          return err("DECODE_INVALID_PN", `PN value missing magazine digit: "${pn}"`);
        }
        if (magChar === "0") {
          return err(
            "DECODE_INVALID_PN",
            `PN magazine digit '0' is not valid; magazine 8 must be written as '8' (vbit2 rejects '0')`
          );
        }
        const mag = Number.parseInt(magChar, 10);
        if (Number.isNaN(mag) || mag < 1 || mag > 8) {
          return err(
            "DECODE_INVALID_PN",
            `PN_BAD_MAGAZINE: magazine digit must be '1'..'8'; got '${magChar}'`
          );
        }
        const pageHex = pn.slice(1, 3);
        const pageNum = Number.parseInt(pageHex, 16);
        if (Number.isNaN(pageNum) || pageNum < 0 || pageNum > 0xff) {
          return err("DECODE_INVALID_PN", `PN page hex invalid: "${pageHex}"`);
        }
        const subpageStr = pn.slice(3, 5);
        const subpageNum = Number.parseInt(subpageStr, 10);
        if (Number.isNaN(subpageNum) || subpageNum < 0 || subpageNum > 99) {
          return err(
            "DECODE_INVALID_PN",
            `PN subpage decimal invalid: "${subpageStr}"`
          );
        }
        current = freshAccumulator(
          mag as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8,
          pageNum,
          subpageNum
        );
        break;
      }

      case "SC": {
        if (current === null) break;
        const sc = Number.parseInt(value.trim(), 16);
        if (!Number.isNaN(sc)) current.subcode = sc;
        break;
      }

      case "PS": {
        if (current === null) break;
        const ps = Number.parseInt(value.trim(), 16);
        if (!Number.isNaN(ps)) current.pageStatus = ps;
        break;
      }

      case "RE": {
        if (current === null) break;
        const re = Number.parseInt(value.trim(), 16);
        if (!Number.isNaN(re)) current.region = re;
        break;
      }

      case "CT": {
        if (current === null) break;
        // CT,n,T|C — split value on comma
        const parts = value.split(",");
        const nStr = parts[0]?.trim();
        if (nStr) {
          const n = Number.parseInt(nStr, 10);
          if (!Number.isNaN(n)) {
            current.cycleTime = Math.max(1, Math.min(255, n));
          }
        }
        break;
      }

      case "OL": {
        if (current === null) break;
        // OL,n,text — split on first comma to get row index and text
        const olCommaIdx = value.indexOf(",");
        if (olCommaIdx === -1) break;
        const rowIdxStr = value.slice(0, olCommaIdx).trim();
        const rowText = value.slice(olCommaIdx + 1);
        const rowIdx = Number.parseInt(rowIdxStr, 10);
        if (Number.isNaN(rowIdx) || rowIdx < 0) break;
        const cells = decodeRow(rowText);
        // isDoubleHeightShadow is recomputed in finalizeAccumulator via computeShadowRows
        current.rows.set(rowIdx, { cells, isDoubleHeightShadow: false });
        break;
      }

      case "FL": {
        if (current === null) break;
        // FL,r,g,y,c,l,i — six comma-separated hex values
        const parts = value.split(",");
        if (parts.length >= 6) {
          current.fastextLinks = parts.slice(0, 6).map((p) => parseFastextHex(p.trim()));
        }
        break;
      }

      default:
        // Unknown key — silently skip (DS, SP, DE, MS, PF per teletext-spec.md)
        break;
    }
  }

  // Finalize last page
  if (current !== null) {
    pages.push(finalizeAccumulator(current));
  }

  return ok(pages);
}
