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
  const colW = [Math.floor(w / 2), w - Math.floor(w / 2)]; // [left width, right width]
  const rowH = [Math.floor(h / 3), Math.floor(h / 3), h - 2 * Math.floor(h / 3)]; // [top, mid, bot]

  const colX = [x, x + colW[0]];
  const rowY = [y, y + rowH[0], y + rowH[0] + rowH[1]];

  // Sextant bit → [row, col]
  const sextants: Array<[number, number, number]> = [
    [0x01, 0, 0], // top-left
    [0x02, 0, 1], // top-right
    [0x04, 1, 0], // mid-left
    [0x08, 1, 1], // mid-right
    [0x10, 2, 0], // bottom-left
    [0x40, 2, 1], // bottom-right
  ];

  ctx.fillStyle = fg;

  for (const [bit, row, col] of sextants) {
    if (!(pattern & bit)) continue;

    const sx = colX[col] ?? x;
    const sy = rowY[row] ?? y;
    const sw = colW[col] ?? Math.floor(w / 2);
    const sh = rowH[row] ?? Math.floor(h / 3);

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
