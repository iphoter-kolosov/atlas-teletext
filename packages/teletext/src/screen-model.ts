/**
 * computeScreenModel() — apply spacing-attribute rules to produce per-cell display state.
 *
 * Source: .kiro/steering/teletext-spec.md
 *
 * NOTE: The Set-At / Set-After table from ETSI EN 300 706 §12.2 has not yet been
 * fully verified (task T-VERIFY-03 is pending). This implementation uses the
 * row-reset defaults from teletext-spec.md and applies attributes in a
 * straightforward manner. The screen model tasks (T-SCR-01 through T-SCR-03)
 * are in scope for a later pass once the Set-At/Set-After table is verified.
 *
 * Row reset defaults (per teletext-spec.md):
 *   fg = white, bg = black, flash = false, height = normal,
 *   mosaicMode = contiguous, holdMosaics = false, isMosaic = false
 */

import {
  ALPHA_CODE_TO_COLOUR,
  ATTR,
  type Colour,
  MOSAIC_CODE_TO_COLOUR,
} from "./attributes.js";
import type { TeletextPage } from "./page.js";

export interface CellDisplay {
  /** The raw 7-bit glyph code (0x00–0x7F). */
  glyph: number;
  /** Foreground colour. */
  fg: Colour;
  /** Background colour. */
  bg: Colour;
  /** Flash flag. */
  flash: boolean;
  /** Height rendering mode. */
  height: "normal" | "double-top" | "double-bottom";
  /** Mosaic rendering mode. */
  mosaicMode: "contiguous" | "separated";
  /** Hold mosaics flag. */
  holdMosaics: boolean;
  /** True when the glyph should be interpreted as a G1 mosaic sextant pattern. */
  isMosaic: boolean;
}

interface RowState {
  fg: Colour;
  bg: Colour;
  flash: boolean;
  height: "normal" | "double-top" | "double-bottom";
  mosaicMode: "contiguous" | "separated";
  holdMosaics: boolean;
  isMosaic: boolean;
  lastMosaicGlyph: number;
}

function freshRowState(): RowState {
  return {
    fg: "white",
    bg: "black",
    flash: false,
    height: "normal",
    mosaicMode: "contiguous",
    holdMosaics: false,
    isMosaic: false,
    lastMosaicGlyph: 0x20,
  };
}

/**
 * Compute the display model for a single row.
 * Returns an array of 40 CellDisplay objects.
 *
 * NOTE: Set-At vs Set-After timing (ETSI EN 300 706 §12.2) is VERIFY-pending.
 * This pass applies all attributes as "Set-After" (attribute takes effect on the
 * cell FOLLOWING the attribute cell) which is the predominant behaviour for most
 * attribute codes. The renderer must be updated once T-VERIFY-03 is complete.
 */
function computeRowModel(cells: readonly number[], isDoubleHeightShadow: boolean): CellDisplay[] {
  const state = freshRowState();
  const result: CellDisplay[] = [];

  if (isDoubleHeightShadow) {
    // Shadow rows are rendered by the double-height pass, not here.
    // Emit 40 cells with default state and the glyph code.
    for (let i = 0; i < 40; i++) {
      result.push({
        glyph: cells[i] ?? 0x20,
        fg: "white",
        bg: "black",
        flash: false,
        height: "double-bottom",
        mosaicMode: "contiguous",
        holdMosaics: false,
        isMosaic: false,
      });
    }
    return result;
  }

  for (let i = 0; i < 40; i++) {
    const code = cells[i] ?? 0x20;

    if (code <= 0x1f) {
      // Spacing attribute
      // Determine display glyph for this attribute cell.
      // Hold mosaics: if active and this is a mosaic-mode row, show last mosaic glyph.
      const displayGlyph =
        state.holdMosaics && state.isMosaic ? state.lastMosaicGlyph : 0x20;

      const cellDisplay: CellDisplay = {
        glyph: displayGlyph,
        fg: state.fg,
        bg: state.bg,
        flash: state.flash,
        height: state.height,
        mosaicMode: state.mosaicMode,
        holdMosaics: state.holdMosaics,
        isMosaic: state.isMosaic,
      };
      result.push(cellDisplay);

      // Apply attribute to state (Set-After: takes effect after this cell).
      applyAttribute(code, state);
    } else {
      // Printable / mosaic character
      if (state.isMosaic && code >= 0x20 && code <= 0x7f) {
        state.lastMosaicGlyph = code;
      }
      result.push({
        glyph: code,
        fg: state.fg,
        bg: state.bg,
        flash: state.flash,
        height: state.height,
        mosaicMode: state.mosaicMode,
        holdMosaics: state.holdMosaics,
        isMosaic: state.isMosaic,
      });
    }
  }

  return result;
}

/**
 * Apply a spacing attribute code to the running row state.
 * VERIFY: Set-At vs Set-After per ETSI EN 300 706 §12.2 before using in renderer.
 */
function applyAttribute(code: number, state: RowState): void {
  // Alpha foreground colours (0x01–0x07)
  const alphaColour = ALPHA_CODE_TO_COLOUR[code];
  if (alphaColour !== undefined) {
    state.fg = alphaColour;
    state.isMosaic = false;
    return;
  }

  // Mosaic foreground colours (0x11–0x17)
  const mosaicColour = MOSAIC_CODE_TO_COLOUR[code];
  if (mosaicColour !== undefined) {
    state.fg = mosaicColour;
    state.isMosaic = true;
    return;
  }

  switch (code) {
    case ATTR.FLASH:
      state.flash = true;
      break;
    case ATTR.STEADY:
      state.flash = false;
      break;
    case ATTR.NORMAL_HEIGHT:
      state.height = "normal";
      break;
    case ATTR.DOUBLE_HEIGHT:
      state.height = "double-top";
      break;
    case ATTR.CONTIGUOUS_MOSAICS:
      state.mosaicMode = "contiguous";
      break;
    case ATTR.SEPARATED_MOSAICS:
      state.mosaicMode = "separated";
      break;
    case ATTR.HOLD_MOSAICS:
      state.holdMosaics = true;
      break;
    case ATTR.RELEASE_MOSAICS:
      state.holdMosaics = false;
      break;
    case ATTR.BLACK_BACKGROUND:
      state.bg = "black";
      break;
    case ATTR.NEW_BACKGROUND:
      // New background: current foreground becomes background.
      state.bg = state.fg;
      break;
    // END_BOX, START_BOX, CONCEAL, ESC_SWITCH_G0: tracked but not modelled here.
    default:
      break;
  }
}

/**
 * Compute the full screen model for a page.
 * Returns 25 rows × 40 cells of CellDisplay.
 *
 * After the per-row pass, a second pass propagates double-height:
 * wherever row r has any cell with height='double-top', all cells of row r+1
 * become height='double-bottom'.
 */
export function computeScreenModel(page: TeletextPage): readonly (readonly CellDisplay[])[] {
  const model: CellDisplay[][] = [];

  for (let r = 0; r < 25; r++) {
    const row = page.rows[r];
    const cells = row ? row.cells : [];
    const isShadow = row ? row.isDoubleHeightShadow : false;
    model.push(computeRowModel(cells, isShadow));
  }

  // Second pass: propagate double-height-top → double-bottom on next row.
  for (let r = 0; r < 24; r++) {
    const rowCells = model[r];
    if (!rowCells) continue;
    const hasDoubleTop = rowCells.some((c) => c.height === "double-top");
    if (hasDoubleTop) {
      const nextRowCells = model[r + 1];
      if (nextRowCells) {
        for (let c = 0; c < 40; c++) {
          const cell = nextRowCells[c];
          if (cell) {
            nextRowCells[c] = { ...cell, height: "double-bottom" };
          }
        }
      }
    }
  }

  return model;
}
