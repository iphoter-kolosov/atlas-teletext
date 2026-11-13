/**
 * T-GLYPH-01 (tv-ui REQ-GLYPH-004): no stroke is lost and none is invented, at any scale.
 *
 * For every printable G0 code 0x20–0x7F, normal and double height, at scale 1, 2, 3 and 2.37:
 *   (a) each source "on" pixel maps to at least one "on" output pixel;
 *   (b) no output pixel is "on" where its whole source area is "off".
 * Plus (c) the exact nearest-neighbour statement: an output pixel is on iff the source pixel
 * under its centre is on.
 *
 * The source cell is 6 × 10 (5 glyph columns + gap column, 9 rows + gap row, font.ts).
 * "Source area" of an output pixel = every source pixel its square overlaps geometrically.
 * This is computed here from first principles, not from glyph-raster's own edge() function.
 *
 * The renderer this replaced spread 5 columns over the whole 12 px cell: its column 4 covered
 * output x = 10..11, whose source area is the gap column (5), so (b) fails for every glyph with
 * a right-hand stroke (U, n, H, 0, …) — exactly the "ELR" / "irvoice" defect.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { getGlyph } from "./font.js";
import {
  GLYPH_COLS,
  GLYPH_ROWS,
  type GlyphPart,
  type PixelRect,
  SRC_COLS,
  SRC_ROWS,
  glyphRects,
} from "./glyph-raster.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Source pixel value on the 6 × 10 cell (gap column / gap row are always off). */
function sourceOn(rows: readonly number[], c: number, r: number): boolean {
  if (c < 0 || c >= GLYPH_COLS || r < 0 || r >= GLYPH_ROWS) return false;
  return ((rows[r] ?? 0) & (1 << (GLYPH_COLS - 1 - c))) !== 0;
}

/** Paint rectangles into a w × h bitmap, failing on any rectangle outside it. */
function rasterise(rects: readonly PixelRect[], w: number, h: number, yOffset = 0, into?: Uint8Array): Uint8Array {
  const out = into ?? new Uint8Array(w * (h + yOffset));
  for (const r of rects) {
    expect(Number.isInteger(r.x) && Number.isInteger(r.y) && Number.isInteger(r.w) && Number.isInteger(r.h)).toBe(true);
    expect(r.w).toBeGreaterThan(0);
    expect(r.h).toBeGreaterThan(0);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + r.w).toBeLessThanOrEqual(w);
    expect(r.y + r.h).toBeLessThanOrEqual(h);
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) out[(y + yOffset) * w + x] = 1;
    }
  }
  return out;
}

/**
 * Draw a glyph over a box of boxW × boxH output pixels.
 * "whole" draws one cell; "double" stacks the top and bottom halves (each cellH tall).
 */
function render(rows: readonly number[], cellW: number, cellH: number, mode: "whole" | "double"): {
  bitmap: Uint8Array;
  boxH: number;
} {
  if (mode === "whole") {
    return { bitmap: rasterise(glyphRects(rows, cellW, cellH, "whole"), cellW, cellH), boxH: cellH };
  }
  const boxH = 2 * cellH;
  const bitmap = new Uint8Array(cellW * boxH);
  rasterise(glyphRects(rows, cellW, cellH, "top"), cellW, cellH, 0, bitmap);
  rasterise(glyphRects(rows, cellW, cellH, "bottom"), cellW, cellH, cellH, bitmap);
  return { bitmap, boxH };
}

/** Source indices whose interval [i, i+1) overlaps the output interval [p, p+1) scaled by n/size. */
function overlapRange(p: number, n: number, size: number): [number, number] {
  const lo = (p * n) / size;
  const hi = ((p + 1) * n) / size;
  return [Math.floor(lo), Math.ceil(hi) - 1];
}

/** Returns a list of human-readable violations (empty = pass). */
function checkFidelity(rows: readonly number[], cellW: number, cellH: number, mode: "whole" | "double"): string[] {
  const { bitmap, boxH } = render(rows, cellW, cellH, mode);
  const problems: string[] = [];

  // (b) + (c): walk every output pixel.
  for (let y = 0; y < boxH; y++) {
    for (let x = 0; x < cellW; x++) {
      const on = bitmap[y * cellW + x] === 1;
      const [c0, c1] = overlapRange(x, SRC_COLS, cellW);
      const [r0, r1] = overlapRange(y, SRC_ROWS, boxH);
      let anySourceOn = false;
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (sourceOn(rows, c, r)) anySourceOn = true;
      if (on && !anySourceOn) problems.push(`(b) output (${x},${y}) on, source area c${c0}-${c1} r${r0}-${r1} all off`);

      const cc = Math.floor(((x + 0.5) * SRC_COLS) / cellW);
      const cr = Math.floor(((y + 0.5) * SRC_ROWS) / boxH);
      if (on !== sourceOn(rows, cc, cr)) problems.push(`(c) output (${x},${y}) = ${on}, centre source (${cc},${cr})`);
    }
  }

  // (a): every source on pixel has at least one on output pixel inside its area.
  for (let r = 0; r < GLYPH_ROWS; r++) {
    for (let c = 0; c < GLYPH_COLS; c++) {
      if (!sourceOn(rows, c, r)) continue;
      const x0 = Math.ceil((c * cellW) / SRC_COLS - 0.5);
      const x1 = Math.ceil(((c + 1) * cellW) / SRC_COLS - 0.5);
      const y0 = Math.ceil((r * boxH) / SRC_ROWS - 0.5);
      const y1 = Math.ceil(((r + 1) * boxH) / SRC_ROWS - 0.5);
      let found = false;
      for (let y = y0; y < y1 && !found; y++) {
        for (let x = x0; x < x1 && !found; x++) if (bitmap[y * cellW + x] === 1) found = true;
      }
      if (!found) problems.push(`(a) source (${c},${r}) on but no output pixel on`);
    }
  }
  return problems;
}

/** Whole-pixel cell sizes that scale s produces across the 40 × 25 grid (12 × 20 native cell). */
function cellSizesForScale(s: number): { widths: number[]; heights: number[] } {
  const widths = new Set<number>();
  const heights = new Set<number>();
  for (let c = 0; c < 40; c++) widths.add(Math.round((c + 1) * 12 * s) - Math.round(c * 12 * s));
  for (let r = 0; r < 25; r++) heights.add(Math.round((r + 1) * 20 * s) - Math.round(r * 20 * s));
  return { widths: [...widths].sort((a, b) => a - b), heights: [...heights].sort((a, b) => a - b) };
}

const CODES = Array.from({ length: 0x7f - 0x20 + 1 }, (_, i) => 0x20 + i);
const SCALES = [1, 2, 3, 2.37] as const;

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("T-GLYPH-01: every G0 glyph survives every scale", () => {
  it("scale 2.37 really produces more than one cell size (the non-integer case is exercised)", () => {
    const { widths, heights } = cellSizesForScale(2.37);
    expect(widths).toEqual([28, 29]);
    expect(heights).toEqual([47, 48]);
  });

  for (const s of SCALES) {
    const { widths, heights } = cellSizesForScale(s);
    for (const mode of ["whole", "double"] as const) {
      it(`scale ${s}, ${mode === "whole" ? "normal" : "double"} height: all codes 0x20–0x7F at cells ${widths.join("/")} × ${heights.join("/")}`, () => {
        const failures: string[] = [];
        for (const code of CODES) {
          const rows = getGlyph(code);
          for (const w of widths) {
            for (const h of heights) {
              const p = checkFidelity(rows, w, h, mode);
              if (p.length > 0) failures.push(`0x${code.toString(16)} @${w}×${h}: ${p.slice(0, 3).join("; ")}`);
            }
          }
        }
        expect(failures).toEqual([]);
      });
    }
  }

  it("native 12 × 20 cell: every source pixel is exactly 2 × 2 (REQ-GLYPH-003)", () => {
    for (const code of CODES) {
      for (const rect of glyphRects(getGlyph(code), 12, 20, "whole")) {
        expect(rect.x % 2).toBe(0);
        expect(rect.y % 2).toBe(0);
        expect(rect.w % 2).toBe(0);
        expect(rect.h).toBe(2);
      }
      for (const part of ["top", "bottom"] as const satisfies readonly GlyphPart[]) {
        for (const rect of glyphRects(getGlyph(code), 12, 20, part)) {
          expect(rect.y % 4).toBe(0);
          expect(rect.h).toBe(4);
        }
      }
    }
  });

  it("the gap column and gap row are never drawn (REQ-GLYPH-001)", () => {
    for (const code of CODES) {
      if (code === 0x7f) continue; // solid block covers 5 × 9; still never the gap, checked below
      for (const rect of glyphRects(getGlyph(code), 12, 20, "whole")) {
        expect(rect.x + rect.w).toBeLessThanOrEqual(10);
        expect(rect.y + rect.h).toBeLessThanOrEqual(18);
      }
    }
    for (const rect of glyphRects(getGlyph(0x7f), 12, 20, "whole")) {
      expect(rect.x + rect.w).toBeLessThanOrEqual(10);
      expect(rect.y + rect.h).toBeLessThanOrEqual(18);
    }
  });

  it("property: arbitrary bitmaps at arbitrary whole-pixel cell sizes", () => {
    const rowsArb = fc.array(fc.integer({ min: 0, max: 31 }), { minLength: 9, maxLength: 9 });
    fc.assert(
      fc.property(
        rowsArb,
        fc.integer({ min: 6, max: 80 }),
        fc.integer({ min: 10, max: 120 }),
        fc.constantFrom("whole" as const, "double" as const),
        (rows, w, h, mode) => {
          expect(checkFidelity(rows, w, h, mode)).toEqual([]);
        }
      ),
      { numRuns: 300 }
    );
  });

  it("rejects cells it cannot draw faithfully (explicit error, no silent fallback)", () => {
    const a = getGlyph(0x41);
    expect(() => glyphRects(a, 5, 20)).toThrow(RangeError);
    expect(() => glyphRects(a, 12, 9)).toThrow(RangeError);
    expect(() => glyphRects(a, 28.44, 47)).toThrow(RangeError);
    expect(() => glyphRects([1, 2, 3], 12, 20)).toThrow(RangeError);
  });
});
