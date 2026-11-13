/**
 * Glyph rasteriser: turns a 9-row × 5-bit Bedstead bitmap into whole-pixel rectangles.
 *
 * Geometry (tv-ui REQ-GLYPH-001…003):
 *   A teletext cell is 6 × 10 source pixels: 5 glyph columns + 1 empty gap column on the
 *   right, 9 glyph rows + 1 empty row below (font.ts). The cell is mapped onto the
 *   destination box with the pixel-centre rule: output pixel p belongs to the source pixel
 *   under its centre, floor((p + 0.5) · n / size). Equivalently, source boundary i sits at
 *   edge(i) = ceil(i · size / n − 0.5) ("round half down"; Math.round would disagree with
 *   the centre rule on exact .5 boundaries, e.g. a 29 px cell at boundary 3 = 14.5).
 *   Edges are monotone and size ≥ n, so every source pixel owns at least one output pixel
 *   and every output pixel belongs to exactly one source pixel: no stroke can vanish and
 *   no pixel turns on where its source area is off.
 *
 *   At the native cell (12 × 20) the factor is exactly 2 in both directions (4 vertically
 *   at double height), so there is no rounding at all.
 *
 * Pure: no DOM, no canvas.
 */

export const SRC_COLS = 6;
export const SRC_ROWS = 10;
export const GLYPH_COLS = 5;
export const GLYPH_ROWS = 9;

export interface PixelRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export type GlyphPart = "whole" | "top" | "bottom";

/**
 * Output position of source boundary `i` when `n` source pixels cover `size` output pixels.
 * Pixel-centre rule (see file header). `i * size` is an exact integer, so ties are exact.
 */
export function edge(i: number, n: number, size: number): number {
  // `+ 0` turns Math.ceil(-0.5) === -0 into 0, so edge 0 is a plain zero for callers and tests.
  return Math.ceil((i * size) / n - 0.5) + 0;
}

/**
 * Rectangles (relative to the cell origin) that draw one glyph.
 *
 * @param rows   9 row bitmasks, bit 4 = leftmost pixel
 * @param cellW  destination cell width in whole pixels (≥ 6)
 * @param cellH  destination cell height in whole pixels (≥ 10)
 * @param part   "whole": glyph fills one cell.
 *               "top" / "bottom": the glyph is drawn over a box of 2 × cellH and only the
 *               upper / lower cell-sized half is returned (double height).
 * @throws RangeError for non-integer or too-small cells, or a bitmap that is not 9 rows.
 */
export function glyphRects(
  rows: readonly number[],
  cellW: number,
  cellH: number,
  part: GlyphPart = "whole"
): PixelRect[] {
  if (!Number.isInteger(cellW) || !Number.isInteger(cellH)) {
    throw new RangeError(`glyphRects: cell size ${cellW}×${cellH} must be whole pixels`);
  }
  if (cellW < SRC_COLS || cellH < SRC_ROWS) {
    throw new RangeError(
      `glyphRects: cell ${cellW}×${cellH} is smaller than the ${SRC_COLS}×${SRC_ROWS} source cell`
    );
  }
  if (rows.length !== GLYPH_ROWS) {
    throw new RangeError(`glyphRects: expected ${GLYPH_ROWS} rows, got ${rows.length}`);
  }

  const boxH = part === "whole" ? cellH : 2 * cellH;
  const clipTop = part === "bottom" ? cellH : 0;
  const clipBottom = part === "top" ? cellH : boxH;
  const out: PixelRect[] = [];

  for (let r = 0; r < GLYPH_ROWS; r++) {
    const mask = rows[r] ?? 0;
    if (mask === 0) continue;

    const y0 = Math.max(edge(r, SRC_ROWS, boxH), clipTop);
    const y1 = Math.min(edge(r + 1, SRC_ROWS, boxH), clipBottom);
    if (y1 <= y0) continue;

    // Merge horizontal runs of "on" pixels into single rectangles.
    let c = 0;
    while (c < GLYPH_COLS) {
      if ((mask & (1 << (GLYPH_COLS - 1 - c))) === 0) {
        c++;
        continue;
      }
      let end = c;
      while (end + 1 < GLYPH_COLS && (mask & (1 << (GLYPH_COLS - 2 - end))) !== 0) end++;
      const x0 = edge(c, SRC_COLS, cellW);
      const x1 = edge(end + 1, SRC_COLS, cellW);
      out.push({ x: x0, y: y0 - clipTop, w: x1 - x0, h: y1 - y0 });
      c = end + 1;
    }
  }
  return out;
}
