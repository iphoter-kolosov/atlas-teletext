/**
 * computeScreenModel() — apply spacing-attribute rules to produce per-cell display state.
 *
 * Source: .kiro/steering/teletext-spec.md — Set-At/Set-After table VERIFIED 31.10.2026
 * against the zvbi Level 1 renderer (src/teletext.c); facts only, no code copied (zvbi GPL).
 * Alpha colour = alphanumeric mode: ETSI EN 300 706 §12.2.
 *
 * Per cell the processing order is:
 *   1. Apply Set-At codes (take effect on THIS cell).
 *   2. Decide the glyph for this cell.
 *   3. Apply Set-After codes (take effect AFTER this cell, i.e. from the next cell onward).
 *
 * Set-At codes   : 0x09 steady, 0x0C normal size, 0x18 conceal, 0x19 contiguous,
 *                  0x1A separated, 0x1C black background, 0x1D new background,
 *                  0x1E hold mosaics.
 *
 * Set-After codes: 0x01–0x07 alpha colour (clears conceal, switches to alphanumeric
 *                  mode, i.e. exits mosaic mode; hold state is kept),
 *                  0x08 flash, 0x0A end box, 0x0B start box, 0x0D double height,
 *                  0x11–0x17 mosaic colour (clears conceal, enters mosaic mode),
 *                  0x1B ESC (toggle G0 set), 0x1F release mosaics.
 *
 * Row-reset defaults (start of each row, per teletext-spec.md):
 *   fg = white, bg = black, flash = false, height = normal,
 *   mosaicMode = contiguous, holdMosaics = false, isMosaic = false,
 *   conceal = false, inBox = false, boxCount = 0, lastMosaicGlyph = 0x20.
 *
 * Conceal (0x18, Set-At):
 *   Marks the cell and all following cells as concealed until an alpha or mosaic
 *   colour attribute clears it (both clear conceal as a Set-After effect). The
 *   screen model exposes `conceal` per cell; the RENDERER decides visibility:
 *   a concealed cell is drawn as background only unless REVEAL is active. The
 *   screen model never hides anything itself — it only reports the state.
 *
 * Boxes: START_BOX (0x0B) and END_BOX (0x0A) need the code TWICE in a row to take effect.
 *   Internally we track the count of consecutive identical box codes; the box state
 *   changes only when count reaches 2. A single code has no visible effect.
 *
 * Double height (T-SCR-02):
 *   - Ignored on row 0 and rows ≥ 23 (teletext-spec.md).
 *   - When present on a valid row r, row r cells get height='double-top'.
 *   - Row r+1 is NOT displayed: per zvbi (verified 31.10.2026) each cell in r+1 is a
 *     copy of the cell directly above it with height changed to 'double-bottom'.
 *     Cells under a non-double column are spaces with default attributes.
 *
 * Mosaic mode and hold mosaics (T-SCR-03):
 *   - In mosaic mode, codes 0x20–0x3F and 0x60–0x7F are G1 mosaic sextants.
 *     (Bit 0x20 must be set; these ranges have bit 0x20 set by definition.)
 *     Codes 0x40–0x5F are "blast-through" G0 capitals — treated as text, not mosaics.
 *   - A mosaic code becomes the lastMosaicGlyph (held glyph).
 *   - When holdMosaics is ON and the cell is a spacing attribute (0x00–0x1F),
 *     the cell displays the lastMosaicGlyph instead of a space (if isMosaic is true).
 *   - An alpha colour attribute cell is still drawn in mosaic mode (Set-After), so it
 *     shows the held glyph; the cells after it are alphanumeric.
 */

import { ALPHA_CODE_TO_COLOUR, ATTR, type Colour, MOSAIC_CODE_TO_COLOUR } from "./attributes.js";
import type { TeletextPage } from "./page.js";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface CellDisplay {
  /** The raw 7-bit glyph code (0x00–0x7F). For attribute cells: space (0x20) or held mosaic. */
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
  /** Hold mosaics flag (as seen by this cell). */
  holdMosaics: boolean;
  /** True when the glyph should be interpreted as a G1 mosaic sextant pattern. */
  isMosaic: boolean;
  /**
   * True when the cell is concealed (0x18 conceal attribute active).
   * The screen model only reports this; the renderer hides the glyph (draws
   * background only) unless REVEAL is active. REQ-SCR-005 / tv-ui REQ-SCR-005.
   */
  conceal: boolean;
}

// ---------------------------------------------------------------------------
// Internal row state
// ---------------------------------------------------------------------------

interface RowState {
  fg: Colour;
  bg: Colour;
  flash: boolean;
  height: "normal" | "double-top" | "double-bottom";
  mosaicMode: "contiguous" | "separated";
  holdMosaics: boolean;
  isMosaic: boolean;
  conceal: boolean;
  lastMosaicGlyph: number;
  // Box state: inBox = currently inside a boxed region
  inBox: boolean;
  // lastBoxCode tracks the previous cell's box-related attribute code for the
  // "two in a row" rule (0x0A end-box, 0x0B start-box). Value is 0 if last
  // cell was not a box code.
  lastBoxCode: number;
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
    conceal: false,
    lastMosaicGlyph: 0x20,
    inBox: false,
    lastBoxCode: 0,
  };
}

// ---------------------------------------------------------------------------
// Set-At application (step 1 per cell)
// ---------------------------------------------------------------------------

/**
 * Apply Set-At attribute codes. These take effect on the CURRENT cell.
 * Set-At codes: 0x09, 0x0C, 0x18, 0x19, 0x1A, 0x1C, 0x1D, 0x1E.
 */
function applySetAt(code: number, state: RowState): void {
  switch (code) {
    case ATTR.STEADY: // 0x09
      state.flash = false;
      break;
    case ATTR.NORMAL_HEIGHT: // 0x0C
      state.height = "normal";
      break;
    case ATTR.CONCEAL: // 0x18
      state.conceal = true;
      break;
    case ATTR.CONTIGUOUS_MOSAICS: // 0x19
      state.mosaicMode = "contiguous";
      break;
    case ATTR.SEPARATED_MOSAICS: // 0x1A
      state.mosaicMode = "separated";
      break;
    case ATTR.BLACK_BACKGROUND: // 0x1C
      state.bg = "black";
      break;
    case ATTR.NEW_BACKGROUND: // 0x1D — current foreground becomes background
      state.bg = state.fg;
      break;
    case ATTR.HOLD_MOSAICS: // 0x1E
      state.holdMosaics = true;
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// Set-After application (step 3 per cell)
// ---------------------------------------------------------------------------

/**
 * Apply Set-After attribute codes. These take effect AFTER the current cell
 * (i.e. from the next cell onward).
 *
 * Set-After codes: 0x01–0x07, 0x08, 0x0A, 0x0B, 0x0D, 0x11–0x17, 0x1B, 0x1F.
 *
 * Box codes (0x0A end-box, 0x0B start-box) require two consecutive occurrences.
 * We detect that here: if the same box code appears twice in a row, toggle inBox.
 */
function applySetAfter(code: number, state: RowState): void {
  // Alpha foreground colours (0x01–0x07): Set-After
  const alphaColour = ALPHA_CODE_TO_COLOUR[code];
  if (alphaColour !== undefined) {
    state.fg = alphaColour;
    state.conceal = false;
    // ETSI EN 300 706 §12.2: alphanumeric colour codes select alphanumeric mode
    // (Set-After). Cells after this one are G0 text. holdMosaics and
    // lastMosaicGlyph are kept; this attribute cell itself was already decided.
    state.isMosaic = false;
    state.lastBoxCode = 0;
    return;
  }

  // Mosaic foreground colours (0x11–0x17): Set-After
  const mosaicColour = MOSAIC_CODE_TO_COLOUR[code];
  if (mosaicColour !== undefined) {
    state.fg = mosaicColour;
    state.conceal = false;
    state.isMosaic = true;
    state.lastBoxCode = 0;
    return;
  }

  switch (code) {
    case ATTR.FLASH: // 0x08
      state.flash = true;
      break;
    case ATTR.END_BOX: // 0x0A — takes effect only if two consecutive end-box codes
      if (state.lastBoxCode === ATTR.END_BOX) {
        state.inBox = false;
      }
      state.lastBoxCode = ATTR.END_BOX;
      return; // skip resetting lastBoxCode at the end
    case ATTR.START_BOX: // 0x0B — takes effect only if two consecutive start-box codes
      if (state.lastBoxCode === ATTR.START_BOX) {
        state.inBox = true;
      }
      state.lastBoxCode = ATTR.START_BOX;
      return; // skip resetting lastBoxCode at the end
    case ATTR.DOUBLE_HEIGHT: // 0x0D
      state.height = "double-top";
      break;
    case ATTR.ESC_SWITCH_G0: // 0x1B — toggle G0 set; not modelled in CellDisplay yet
      break;
    case ATTR.RELEASE_MOSAICS: // 0x1F
      state.holdMosaics = false;
      break;
    default:
      break;
  }
  state.lastBoxCode = 0;
}

// ---------------------------------------------------------------------------
// Single-row model computation
// ---------------------------------------------------------------------------

/**
 * Compute the display model for a single row.
 * Returns an array of 40 CellDisplay objects.
 *
 * rowIndex is needed to suppress double-height on row 0 and rows ≥ 23.
 */
function computeRowModel(cells: readonly number[], rowIndex: number): CellDisplay[] {
  const state = freshRowState();
  const result: CellDisplay[] = [];
  // Double-height is only effective on rows 1–22 (not row 0, not rows ≥ 23).
  const doubleHeightAllowed = rowIndex >= 1 && rowIndex <= 22;

  for (let i = 0; i < 40; i++) {
    const code = cells[i] ?? 0x20;

    if (code <= 0x1f) {
      // ---------------------------------------------------------------
      // Spacing attribute cell
      // ---------------------------------------------------------------

      // Step 1: Apply Set-At codes (take effect on this cell).
      applySetAt(code, state);

      // Step 2: Decide glyph.
      // Hold mosaics: if hold is on AND we're in mosaic mode, show lastMosaicGlyph.
      const displayGlyph = state.holdMosaics && state.isMosaic ? state.lastMosaicGlyph : 0x20;

      // Capture display state AFTER Set-At, BEFORE Set-After.
      const effectiveHeight =
        state.height === "double-top" && !doubleHeightAllowed ? "normal" : state.height;

      result.push({
        glyph: displayGlyph,
        fg: state.fg,
        bg: state.bg,
        flash: state.flash,
        height: effectiveHeight,
        mosaicMode: state.mosaicMode,
        holdMosaics: state.holdMosaics,
        isMosaic: state.isMosaic && state.holdMosaics, // only mosaic if hold shows mosaic here
        conceal: state.conceal,
      });

      // Step 3: Apply Set-After codes (take effect from next cell onward).
      applySetAfter(code, state);
    } else {
      // ---------------------------------------------------------------
      // Printable or mosaic character cell
      // ---------------------------------------------------------------

      // Box codes reset when we encounter a non-attribute byte.
      state.lastBoxCode = 0;

      // In mosaic mode, codes with bit 0x20 set that are in the mosaic ranges
      // (0x20–0x3F, 0x60–0x7F) are G1 mosaic sextants.
      // Codes 0x40–0x5F are blast-through G0 capitals — treated as alpha text.
      const isMosaicChar =
        state.isMosaic && ((code >= 0x20 && code <= 0x3f) || (code >= 0x60 && code <= 0x7f));

      if (isMosaicChar) {
        state.lastMosaicGlyph = code;
      }

      const effectiveHeight =
        state.height === "double-top" && !doubleHeightAllowed ? "normal" : state.height;

      result.push({
        glyph: code,
        fg: state.fg,
        bg: state.bg,
        flash: state.flash,
        height: effectiveHeight,
        mosaicMode: state.mosaicMode,
        holdMosaics: state.holdMosaics,
        isMosaic: isMosaicChar,
        conceal: state.conceal,
      });
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

/**
 * Compute the full screen model for a page.
 * Returns 25 rows × 40 cells of CellDisplay.
 *
 * Processing:
 * 1. Process each row 0–24 through the Set-At/Set-After state machine.
 * 2. After the per-row pass, a second pass handles double-height:
 *    - Any row r (1 ≤ r ≤ 22) that has at least one cell with height='double-top':
 *      row r+1 cells are replaced. Each column is handled independently:
 *      - Column c has height='double-top' in row r → row r+1 col c becomes a copy
 *        of row r col c with height changed to 'double-bottom' (zvbi behaviour,
 *        verified 31.10.2026: renderer draws bottom half of the same character).
 *      - Column c is NOT double-top in row r → row r+1 col c becomes a space with
 *        default row attributes (white fg, black bg, no flash, contiguous, no hold).
 * 3. Double height is silently ignored on row 0 and rows ≥ 23.
 */
export function computeScreenModel(page: TeletextPage): readonly (readonly CellDisplay[])[] {
  const model: CellDisplay[][] = [];

  for (let r = 0; r < 25; r++) {
    const row = page.rows[r];
    const cells = row ? row.cells : Array<number>(40).fill(0x20);
    model.push(computeRowModel(cells, r));
  }

  // Second pass: double-height propagation.
  // Row r has double-top cells → row r+1 becomes all double-bottom.
  // Only rows 1–22 can have effective double-top (enforced in computeRowModel).
  //
  // Per zvbi (verified 31.10.2026): the bottom-half cell is a copy of the top-half
  // cell with only `height` changed to 'double-bottom'. Under a non-double column
  // the bottom cell is a space with default attributes.
  for (let r = 1; r <= 22; r++) {
    const rowCells = model[r];
    if (!rowCells) continue;
    const hasDoubleTop = rowCells.some((c) => c.height === "double-top");
    if (hasDoubleTop && r + 1 <= 24) {
      const nextRow = model[r + 1];
      if (nextRow) {
        for (let c = 0; c < 40; c++) {
          const topCell = rowCells[c];
          if (topCell && topCell.height === "double-top") {
            // Bottom half: copy all visual attributes from the top cell, change height only.
            nextRow[c] = {
              glyph: topCell.glyph,
              fg: topCell.fg,
              bg: topCell.bg,
              flash: topCell.flash,
              height: "double-bottom",
              mosaicMode: topCell.mosaicMode,
              holdMosaics: topCell.holdMosaics,
              isMosaic: topCell.isMosaic,
              conceal: topCell.conceal,
            };
          } else {
            // Non-double column: space with default row attributes.
            nextRow[c] = {
              glyph: 0x20,
              fg: "white",
              bg: "black",
              flash: false,
              height: "double-bottom",
              mosaicMode: "contiguous",
              holdMosaics: false,
              isMosaic: false,
              conceal: false,
            };
          }
        }
      }
    }
  }

  return model;
}
