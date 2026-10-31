/**
 * encodeTti() — encode a TeletextPage to a .tti (MRG Systems format) string.
 *
 * Source: .kiro/steering/teletext-spec.md — verified 31.10.2026 against vbit2 sources.
 *
 * Format rules:
 * - PN,mppss — m = magazine 1–8, pp = 2-char uppercase hex page, ss = 2-digit decimal subpage.
 *   Magazine 8 is written as '8' (not '0'); vbit2 rejects a leading '0'.
 * - SC,hhhh — subcode, 4 hex digits.
 * - PS,hhhh — page status, 4 hex digits (default 8000).
 * - RE,h    — region, 1 hex digit.
 * - CT,n,T  — cycle time (timed mode).
 * - OL,n,text — output row n; control codes 0x00–0x1F encoded as ESC (0x1B) + (code + 0x40).
 * - FL,r,g,y,c,l,i — Fastext links, hex page numbers;
 *   absent links written as "8FF" (teletext null-link sentinel, magazine 8 page FF).
 */

import type { Cell, FastextLink, TeletextPage } from "./page.js";

// ---------------------------------------------------------------------------
// Row encoding
// ---------------------------------------------------------------------------

/**
 * Encode a 40-cell row to the OL text representation.
 *
 * Control codes (0x00–0x1F) → ESC (0x1B) + (code + 0x40).
 * Other codes (0x20–0x7F) → passed through as-is.
 *
 * Property P3: no raw byte < 0x20 except 0x1B within a valid ESC pair.
 */
export function encodeRow(cells: readonly Cell[]): string {
  let result = "";
  const len = Math.min(cells.length, 40);
  for (let i = 0; i < len; i++) {
    const code = cells[i] ?? 0x20;
    if (code <= 0x1f) {
      // Encode as ESC + (code + 0x40)
      result += String.fromCharCode(0x1b, code + 0x40);
    } else {
      // 0x20–0x7F: safe to emit directly
      result += String.fromCharCode(code);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Fastext link formatting
// ---------------------------------------------------------------------------

/**
 * Format a Fastext link as a 3-char uppercase hex string.
 *
 * Absent links → "8FF" (the teletext null-link sentinel: magazine 8, page FF).
 * This is the conventional "no page" value used by teletext systems to signal
 * that a Fastext key has no destination. VERIFY against ETSI §9.4.2 / X/27
 * null-link encoding before the renderer is finalised.
 *
 * Present links: magazine digit + 2-char page hex.
 * Magazine 8 is written as '8' (not '0') per teletext-spec.md.
 */
function formatLink(link: FastextLink): string {
  if (!link.present) return "8FF";
  const { magazine, page } = link.address;
  const pp = page.toString(16).toUpperCase().padStart(2, "0");
  return `${magazine}${pp}`;
}

// ---------------------------------------------------------------------------
// Page encoding
// ---------------------------------------------------------------------------

/**
 * Encode a TeletextPage to a .tti format string.
 *
 * One subpage per call (this function encodes a single TeletextPage).
 * The caller is responsible for assembling multi-subpage files.
 */
export function encodeTti(page: TeletextPage): string {
  const lines: string[] = [];

  const { magazine, page: pageNum, subpage } = page.address;
  const pp = pageNum.toString(16).toUpperCase().padStart(2, "0");
  const ss = subpage.toString(10).padStart(2, "0");

  // PN,mppss — magazine 8 written as '8', not '0'
  lines.push(`PN,${magazine}${pp}${ss}`);

  // SC, PS, RE
  lines.push(`SC,${page.subcode.toString(16).toUpperCase().padStart(4, "0")}`);
  lines.push(`PS,${page.pageStatus.toString(16).toUpperCase().padStart(4, "0")}`);
  lines.push(`RE,${page.region.toString(16).toUpperCase()}`);

  // CT — cycle time, timed mode
  lines.push(`CT,${page.cycleTime},T`);

  // OL rows 0–24
  for (let rowIdx = 0; rowIdx <= 24; rowIdx++) {
    const row = page.rows[rowIdx];
    const cells = row ? row.cells : Array.from({ length: 40 }, () => 0x20);
    lines.push(`OL,${rowIdx},${encodeRow(cells)}`);
  }

  // Emit rows above 24 if the page has them (packet 28 etc.)
  for (let rowIdx = 25; rowIdx < page.rows.length; rowIdx++) {
    const row = page.rows[rowIdx];
    if (row) {
      lines.push(`OL,${rowIdx},${encodeRow(row.cells)}`);
    }
  }

  // FL — only if at least one link is present
  const anyPresent = page.fastextLinks.some((l) => l.present);
  if (anyPresent) {
    const linkValues = page.fastextLinks.map(formatLink).join(",");
    lines.push(`FL,${linkValues}`);
  }

  return lines.join("\n") + "\n";
}
