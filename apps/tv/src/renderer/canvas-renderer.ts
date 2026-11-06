/**
 * CanvasRenderer — draws a CellDisplay[][] onto an HTMLCanvasElement.
 *
 * Native (unscaled) cell size: 12 × 20 px.
 * Full canvas native: 480 × 500 px (40 cols × 12 px, 25 rows × 20 px).
 *
 * Scale: largest integer k ≥ 1 s.t. k×480 ≤ viewportW AND k×500 ≤ viewportH.
 * If no integer ≥ 1 fits, use min(viewportW/480, viewportH/500).
 *
 * CSS display size uses 4:3 CRT aspect ratio derived from height:
 *   CSS_W = round(CANVAS_H * scale * 4/3)   ≈ 667 at k=1
 *   CSS_H = CANVAS_H * scale                = 500 at k=1
 * The canvas pixels are horizontally stretched to match the CRT look.
 *
 * Double height:
 *   double-top → draw upper half of the glyph scaled ×2 vertically.
 *   double-bottom → draw lower half of the same glyph scaled ×2 vertically.
 *   Both halves together cover exactly 2 native cell heights (40 px total).
 *
 * Conceal (REQ-SCR-005): a cell with `conceal = true` is drawn as background
 *   only (glyph/mosaic suppressed) unless REVEAL is active (`reveal = true`).
 */

import type { CellDisplay } from "@atlas/teletext";
import { COLOUR_MAP } from "./colours.js";
import { getGlyph, hasGlyph } from "./font.js";
import { paintMosaic } from "./mosaic.js";

// Native cell dimensions
export const CELL_W = 12;
export const CELL_H = 20;
export const CANVAS_W = CELL_W * 40; // 480
export const CANVAS_H = CELL_H * 25; // 500

/** Glyph pixel grid: 5 wide × 9 tall. Bit 4 (0x10) = leftmost pixel per row. */
const GLYPH_PX_W = 5;
const GLYPH_PX_H = 9;

export class CanvasRenderer {
  private _canvas: HTMLCanvasElement | null = null;
  private _ctx: CanvasRenderingContext2D | null = null;
  private _scale = 1;

  // Expose scale for external consumers (e.g. responsive resize)
  get scale(): number {
    return this._scale;
  }

  /**
   * Mount the renderer to a canvas element.
   * Sets the canvas native size and CSS dimensions.
   *
   * The native canvas is 480×500 px (CANVAS_W × CANVAS_H).
   * CSS display size uses a 4:3 CRT aspect ratio derived from the CSS height:
   *   CSS_H = CANVAS_H * scale            (= 500 at k=1)
   *   CSS_W = round(CSS_H * 4/3)          (≈ 667 at k=1)
   * This horizontally stretches the canvas to match a real CRT teletext display
   * (REQ-SCR-008 / design.md "4:3 pixel aspect like a CRT").
   */
  mount(canvas: HTMLCanvasElement, viewportW: number, viewportH: number): void {
    this._canvas = canvas;
    this._ctx = canvas.getContext("2d");
    this._scale = this.computeScale(viewportW, viewportH);

    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;

    // CSS display: 4:3 based on height.
    const cssH = CANVAS_H * this._scale;
    const cssW = Math.round(cssH * (4 / 3));
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    canvas.style.imageRendering = "pixelated";
  }

  /**
   * Compute the appropriate scale factor for a viewport.
   * Returns the largest integer k ≥ 1 that fits (based on native canvas size),
   * or the largest fractional scale if no integer ≥ 1 fits.
   */
  computeScale(viewportW: number, viewportH: number): number {
    const kMax = Math.min(Math.floor(viewportW / CANVAS_W), Math.floor(viewportH / CANVAS_H));
    if (kMax >= 1) return kMax;
    return Math.min(viewportW / CANVAS_W, viewportH / CANVAS_H);
  }

  /**
   * Paint the full 40×25 page.
   * Only accesses model[0..24][0..39] — satisfies T-RENDER-01.
   *
   * @param model       CellDisplay grid from computeScreenModel
   * @param reveal       When true, concealed cells are shown normally (REVEAL active).
   * @param flashPhase   True = flash "on" phase; false = flash "off" (cells invisible)
   */
  paint(
    model: readonly (readonly CellDisplay[])[],
    reveal: boolean,
    flashPhase: boolean
  ): void {
    const ctx = this._ctx;
    if (!ctx) return;

    for (let r = 0; r <= 24; r++) {
      const row = model[r];
      if (!row) continue;
      for (let c = 0; c <= 39; c++) {
        const cell = row[c];
        if (!cell) continue;

        // Conceal: unless REVEAL is active, a concealed cell shows background only.
        // Flash: during the "off" phase, the cell shows background only.
        const hidden = (cell.conceal && !reveal) || (cell.flash && !flashPhase);
        const effectiveFg = hidden ? cell.bg : cell.fg;

        this._drawCell(ctx, r, c, effectiveFg, cell.bg, cell, hidden);
      }
    }
  }

  /**
   * Repaint only the clock area: columns 32–39 of row 0.
   * `cells` is indexed 0–7 corresponding to columns 32–39.
   */
  paintClockCells(cells: readonly CellDisplay[]): void {
    const ctx = this._ctx;
    if (!ctx) return;

    const r = 0;
    for (let c = 32; c <= 39; c++) {
      const cell = cells[c - 32];
      if (!cell) continue;
      this._drawCell(ctx, r, c, cell.fg, cell.bg, cell, false);
    }
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private _drawCell(
    ctx: CanvasRenderingContext2D,
    r: number,
    c: number,
    fg: CellDisplay["fg"],
    bg: CellDisplay["bg"],
    cell: CellDisplay,
    hidden: boolean
  ): void {
    const x = c * CELL_W;
    const y = r * CELL_H;
    const fgHex = COLOUR_MAP[fg];
    const bgHex = COLOUR_MAP[bg];

    // Always fill background first.
    ctx.fillStyle = bgHex;
    ctx.fillRect(x, y, CELL_W, CELL_H);

    // When hidden (conceal without reveal, or flash-off phase), draw nothing on
    // top: the cell is background only. This is what makes REVEAL work.
    if (hidden) return;

    if (cell.height === "double-top" || cell.height === "double-bottom") {
      this._drawDoubleHeightGlyph(ctx, x, y, fgHex, cell);
    } else if (cell.isMosaic) {
      paintMosaic(
        ctx,
        x,
        y,
        CELL_W,
        CELL_H,
        cell.glyph,
        fgHex,
        bgHex,
        cell.mosaicMode === "separated"
      );
    } else if (cell.glyph >= 0x20 && hasGlyph(cell.glyph)) {
      this._drawGlyph(ctx, x, y, CELL_H, cell.glyph, fgHex);
    }
  }

  /**
   * Draw a double-height glyph half.
   * The full glyph is scaled to 40 px tall; this cell shows either the top or bottom 20 px.
   */
  private _drawDoubleHeightGlyph(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    fg: string,
    cell: CellDisplay
  ): void {
    if (cell.glyph < 0x20 || !hasGlyph(cell.glyph)) return;

    const glyph = getGlyph(cell.glyph);
    const isTop = cell.height === "double-top";

    // At double height the glyph fills 2 × CELL_H = 40 px vertically.
    // double-top occupies the visual row; double-bottom is the row below (y = top + CELL_H).
    // yAnchor: where the full 40 px glyph starts relative to the current canvas y.
    const yAnchor = isTop ? y : y - CELL_H;

    const pixelW = CELL_W / GLYPH_PX_W; // horizontal pixel size
    const doublePixelH = (2 * CELL_H) / GLYPH_PX_H; // vertical pixel size at double scale

    ctx.fillStyle = fg;

    const cellTop = y;
    const cellBot = y + CELL_H;

    for (let row = 0; row < GLYPH_PX_H; row++) {
      const bitmask = glyph[row] ?? 0;
      if (!bitmask) continue;

      const gy = yAnchor + Math.round(row * doublePixelH);
      const gh = Math.round((row + 1) * doublePixelH) - Math.round(row * doublePixelH);

      const drawTop = Math.max(gy, cellTop);
      const drawBot = Math.min(gy + gh, cellBot);
      if (drawBot <= drawTop) continue;

      for (let bit = 0; bit < GLYPH_PX_W; bit++) {
        if (!(bitmask & (1 << (GLYPH_PX_W - 1 - bit)))) continue;
        const gx = x + Math.round(bit * pixelW);
        const gw = Math.round((bit + 1) * pixelW) - Math.round(bit * pixelW);
        ctx.fillRect(gx, drawTop, gw, drawBot - drawTop);
      }
    }
  }

  /**
   * Draw a normal-height G0 glyph.
   */
  private _drawGlyph(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    cellH: number,
    code: number,
    fg: string
  ): void {
    const glyph = getGlyph(code);
    ctx.fillStyle = fg;

    for (let row = 0; row < GLYPH_PX_H; row++) {
      const bitmask = glyph[row] ?? 0;
      if (!bitmask) continue;

      const gy = y + Math.round((row * cellH) / GLYPH_PX_H);
      const gh =
        Math.round(((row + 1) * cellH) / GLYPH_PX_H) -
        Math.round((row * cellH) / GLYPH_PX_H);

      for (let bit = 0; bit < GLYPH_PX_W; bit++) {
        if (!(bitmask & (1 << (GLYPH_PX_W - 1 - bit)))) continue;
        const gx = x + Math.round((bit * CELL_W) / GLYPH_PX_W);
        const gw =
          Math.round(((bit + 1) * CELL_W) / GLYPH_PX_W) -
          Math.round((bit * CELL_W) / GLYPH_PX_W);
        ctx.fillRect(gx, gy, gw, gh);
      }
    }
  }
}
