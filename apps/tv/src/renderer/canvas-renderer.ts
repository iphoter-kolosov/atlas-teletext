/**
 * CanvasRenderer — draws a CellDisplay[][] onto an HTMLCanvasElement.
 *
 * Native (unscaled) cell size: 12 × 20 px.
 * Full canvas native size: 480 × 500 px (40 cols × 12 px, 25 rows × 20 px).
 *
 * Scale: largest integer k ≥ 1 s.t. k×480 ≤ viewportW AND k×500 ≤ viewportH.
 * If no integer ≥ 1 fits, use min(viewportW/480, viewportH/500).
 * Show mode (REQ-SHOW-002/003) passes its own size from showLayout via `options.size`, which wins.
 *
 * CSS display size uses 4:3 CRT aspect ratio derived from height:
 *   CSS_W = round(CANVAS_H * scale * 4/3)   ≈ 667 at k=1
 *   CSS_H = CANVAS_H * scale                = 500 at k=1
 * The canvas pixels are horizontally stretched to match the CRT look.
 * Film mode (REQ-FILM-001): CSS size = 4:3 box filling the window height (film.ts).
 *
 * Glyph geometry (REQ-GLYPH-001…003): the 12 × 20 cell is the 6 × 10 source cell at exactly 2×,
 *   so each source pixel is a 2 × 2 block (2 × 4 at double height) and the 6th column and the
 *   10th row stay empty. See glyph-raster.ts. The earlier code divided the cell by 5 × 9
 *   (2.4 × 2.22 px per source pixel, no gap column), so a letter's right stroke touched the next
 *   letter's left stroke ("EUR" read as "ELR", "invoice" as "irvoice").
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
import { filmScreenSize } from "../film.js";
import { COLOUR_MAP } from "./colours.js";
import { getGlyph, hasGlyph } from "./font.js";
import { type GlyphPart, glyphRects } from "./glyph-raster.js";
import { paintMosaic } from "./mosaic.js";

// Native cell dimensions
export const CELL_W = 12;
export const CELL_H = 20;
export const CANVAS_W = CELL_W * 40; // 480
export const CANVAS_H = CELL_H * 25; // 500

export interface MountOptions {
  /** Film mode (REQ-FILM-001): fill the window height at 4:3 instead of the integer scale. */
  readonly film?: boolean;
  /** Show mode (REQ-SHOW-002/003): a ready-made size from showLayout; wins over the integer-scale rule. */
  readonly size?: { readonly scale: number; readonly cssW: number; readonly cssH: number };
}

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
   * In film mode the CSS size comes from filmScreenSize and `scale` = CSS_H / CANVAS_H.
   * In show mode (`options.size`) the CSS size and scale come from showLayout.
   */
  mount(
    canvas: HTMLCanvasElement,
    viewportW: number,
    viewportH: number,
    options: MountOptions = {}
  ): void {
    this._canvas = canvas;
    this._ctx = canvas.getContext("2d");

    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;

    let cssW: number;
    let cssH: number;
    if (options.film === true) {
      const size = filmScreenSize(viewportW, viewportH);
      cssW = size.cssW;
      cssH = size.cssH;
      this._scale = cssH / CANVAS_H;
    } else if (options.size) {
      cssW = options.size.cssW;
      cssH = options.size.cssH;
      this._scale = options.size.scale;
    } else {
      this._scale = this.computeScale(viewportW, viewportH);
      // CSS display: 4:3 based on height.
      cssH = CANVAS_H * this._scale;
      cssW = Math.round(cssH * (4 / 3));
    }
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
  paint(model: readonly (readonly CellDisplay[])[], reveal: boolean, flashPhase: boolean): void {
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
      if (cell.glyph >= 0x20 && hasGlyph(cell.glyph)) {
        const part: GlyphPart = cell.height === "double-top" ? "top" : "bottom";
        this._drawGlyph(ctx, x, y, cell.glyph, fgHex, part);
      }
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
      this._drawGlyph(ctx, x, y, cell.glyph, fgHex, "whole");
    }
  }

  /**
   * Draw a G0 glyph: normal height, or the top / bottom half of a double-height glyph.
   * All geometry comes from glyphRects (whole-pixel rectangles on the 6 × 10 source cell).
   */
  private _drawGlyph(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    code: number,
    fg: string,
    part: GlyphPart
  ): void {
    ctx.fillStyle = fg;
    for (const rect of glyphRects(getGlyph(code), CELL_W, CELL_H, part)) {
      ctx.fillRect(x + rect.x, y + rect.y, rect.w, rect.h);
    }
  }
}
