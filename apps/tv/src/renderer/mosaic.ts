/**
 * G1 mosaic sextant rasteriser.
 *
 * Bit layout (per teletext-spec.md §15.7 VERIFY):
 *   Bit 0x01 = top-left     Bit 0x02 = top-right
 *   Bit 0x04 = mid-left     Bit 0x08 = mid-right
 *   Bit 0x10 = bottom-left  Bit 0x40 = bottom-right
 *   Bit 0x20 = always set (strip before testing sextants)
 *
 * Contiguous: fill each active sextant's full rectangle.
 * Separated: inset each sextant by 1 px on all sides.
 */

/**
 * Paint a G1 mosaic character into a canvas rectangle.
 *
 * @param ctx  2D rendering context
 * @param x    Left edge of the cell in canvas pixels
 * @param y    Top edge of the cell in canvas pixels
 * @param w    Cell width in canvas pixels
 * @param h    Cell height in canvas pixels
 * @param glyphCode  Raw 7-bit code (bit 0x20 always set; strip it to get 6-bit pattern)
 * @param fg   Foreground CSS colour string
 * @param bg   Background CSS colour string
 * @param separated  True for separated mosaics (1 px gaps on all sextant edges)
 */
export function paintMosaic(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  glyphCode: number,
  fg: string,
  bg: string,
  separated: boolean
): void {
  // Strip the always-set bit 0x20 to get the 6-bit sextant pattern.
  const pattern = glyphCode & ~0x20;

  // Fill background first.
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);

  // Compute sub-region boundaries.
  // 2 columns × 3 rows of sextants.
  const colW0 = Math.floor(w / 2);
  const colW1 = w - colW0;
  const rowH0 = Math.floor(h / 3);
  const rowH1 = Math.floor(h / 3);
  const rowH2 = h - rowH0 - rowH1;

  const colX0 = x;
  const colX1 = x + colW0;
  const rowY0 = y;
  const rowY1 = y + rowH0;
  const rowY2 = y + rowH0 + rowH1;

  // Sextant bit → [col (0=left,1=right), row (0=top,1=mid,2=bot)]
  const sextants: ReadonlyArray<readonly [bit: number, col: 0 | 1, row: 0 | 1 | 2]> = [
    [0x01, 0, 0], // top-left
    [0x02, 1, 0], // top-right
    [0x04, 0, 1], // mid-left
    [0x08, 1, 1], // mid-right
    [0x10, 0, 2], // bottom-left
    [0x40, 1, 2], // bottom-right
  ];

  ctx.fillStyle = fg;

  for (const [bit, col, row] of sextants) {
    if (!(pattern & bit)) continue;

    // Explicit index lookup with error guard (fixes "object possibly undefined" TS error).
    const sx: number =
      col === 0 ? colX0 :
      col === 1 ? colX1 :
      (() => { throw new Error(`paintMosaic: unexpected col index ${col}`); })();
    const sw: number =
      col === 0 ? colW0 :
      col === 1 ? colW1 :
      (() => { throw new Error(`paintMosaic: unexpected col index ${col}`); })();
    const sy: number =
      row === 0 ? rowY0 :
      row === 1 ? rowY1 :
      row === 2 ? rowY2 :
      (() => { throw new Error(`paintMosaic: unexpected row index ${row}`); })();
    const sh: number =
      row === 0 ? rowH0 :
      row === 1 ? rowH1 :
      row === 2 ? rowH2 :
      (() => { throw new Error(`paintMosaic: unexpected row index ${row}`); })();

    if (separated) {
      // Inset by 1 px on all sides.
      const gap = 1;
      const ix = sx + gap;
      const iy = sy + gap;
      const iw = Math.max(0, sw - 2 * gap);
      const ih = Math.max(0, sh - 2 * gap);
      if (iw > 0 && ih > 0) {
        ctx.fillRect(ix, iy, iw, ih);
      }
    } else {
      ctx.fillRect(sx, sy, sw, sh);
    }
  }
}
