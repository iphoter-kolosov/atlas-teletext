/**
 * screenReaderText() — extract plain text from a TeletextPage for screen readers.
 *
 * Source: .kiro/steering/teletext-spec.md, requirements.md REQ-SR-001 through REQ-SR-005.
 *
 * Rules:
 * 1. Skip double-height shadow rows entirely.
 * 2. For each non-skipped row, collect cells where: code ≥ 0x20 AND not in mosaic mode.
 * 3. Discard empty row strings.
 * 4. Join row strings with '\n'.
 *
 * Property P6: no character code < 0x20 in output.
 */

import type { TeletextPage } from "./page.js";
import { computeScreenModel } from "./screen-model.js";

/**
 * Generate screen-reader text for a TeletextPage.
 *
 * Returns a string containing only printable characters (code ≥ 0x20).
 * Non-printable cells, control codes, mosaic cells, and shadow rows are omitted.
 */
export function screenReaderText(page: TeletextPage): string {
  const model = computeScreenModel(page);
  const rowStrings: string[] = [];

  for (let r = 0; r < 25; r++) {
    const pageRow = page.rows[r];
    // Skip double-height shadow rows entirely.
    if (pageRow?.isDoubleHeightShadow) continue;

    const rowCells = model[r];
    if (!rowCells) continue;

    let rowText = "";
    for (let c = 0; c < 40; c++) {
      const cell = rowCells[c];
      if (!cell) continue;
      const { glyph, isMosaic } = cell;
      // Omit mosaic cells and control codes (< 0x20).
      if (isMosaic) continue;
      if (glyph < 0x20) continue;
      rowText += String.fromCharCode(glyph);
    }

    // Omit empty rows.
    if (rowText.trim().length > 0) {
      rowStrings.push(rowText);
    }
  }

  return rowStrings.join("\n");
}
