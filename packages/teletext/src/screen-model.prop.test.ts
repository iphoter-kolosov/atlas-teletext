/**
 * Property tests for computeScreenModel (task T-SCR-PROP-01).
 *
 * Property P5: for any page from the builder arbitrary,
 *   if any cell in row r has height='double-top', then every cell in row r+1
 *   has height='double-bottom' and glyph=0x20 (independently-authored content replaced).
 *
 * Additional structural properties:
 * - Model always returns exactly 25 rows × 40 cells.
 * - height field is always one of the three legal values.
 * - fg and bg are always a known Colour string.
 * - glyph is always 0x00–0x7F.
 * - double-top never appears on row 0 or rows 23–24.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyOps, builderOpArb } from "./builder.prop.test.js";
import { computeScreenModel } from "./screen-model.js";

const KNOWN_COLOURS = new Set([
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
]);
const KNOWN_HEIGHTS = new Set(["normal", "double-top", "double-bottom"]);

describe("computeScreenModel — property tests (T-SCR-PROP-01)", () => {
  it("P5: if any cell in row r is double-top, all cells in row r+1 are double-bottom with glyph=0x20", () => {
    fc.assert(
      fc.property(
        fc.array(builderOpArb, { minLength: 0, maxLength: 50 }),
        (ops) => {
          const page = applyOps(ops).build();
          const model = computeScreenModel(page);

          for (let r = 0; r < 24; r++) {
            const rowCells = model[r];
            if (!rowCells) continue;
            const hasDoubleTop = rowCells.some((c) => c.height === "double-top");
            if (hasDoubleTop) {
              const nextRow = model[r + 1];
              expect(nextRow).toBeDefined();
              for (let c = 0; c < 40; c++) {
                expect(nextRow?.[c]?.height).toBe("double-bottom");
                expect(nextRow?.[c]?.glyph).toBe(0x20);
              }
            }
          }
        }
      )
    );
  });

  it("model always has exactly 25 rows of 40 cells each", () => {
    fc.assert(
      fc.property(
        fc.array(builderOpArb, { minLength: 0, maxLength: 50 }),
        (ops) => {
          const page = applyOps(ops).build();
          const model = computeScreenModel(page);
          expect(model.length).toBe(25);
          for (const row of model) {
            expect(row.length).toBe(40);
          }
        }
      )
    );
  });

  it("all height values are one of normal | double-top | double-bottom", () => {
    fc.assert(
      fc.property(
        fc.array(builderOpArb, { minLength: 0, maxLength: 50 }),
        (ops) => {
          const page = applyOps(ops).build();
          const model = computeScreenModel(page);
          for (const row of model) {
            for (const cell of row) {
              expect(KNOWN_HEIGHTS.has(cell.height)).toBe(true);
            }
          }
        }
      )
    );
  });

  it("all fg and bg values are known Colour strings", () => {
    fc.assert(
      fc.property(
        fc.array(builderOpArb, { minLength: 0, maxLength: 50 }),
        (ops) => {
          const page = applyOps(ops).build();
          const model = computeScreenModel(page);
          for (const row of model) {
            for (const cell of row) {
              expect(KNOWN_COLOURS.has(cell.fg)).toBe(true);
              expect(KNOWN_COLOURS.has(cell.bg)).toBe(true);
            }
          }
        }
      )
    );
  });

  it("all glyph values are in range 0x00–0x7F", () => {
    fc.assert(
      fc.property(
        fc.array(builderOpArb, { minLength: 0, maxLength: 50 }),
        (ops) => {
          const page = applyOps(ops).build();
          const model = computeScreenModel(page);
          for (const row of model) {
            for (const cell of row) {
              expect(cell.glyph).toBeGreaterThanOrEqual(0x00);
              expect(cell.glyph).toBeLessThanOrEqual(0x7f);
            }
          }
        }
      )
    );
  });

  it("double-top never appears on row 0 or rows 23–24 (suppressed by spec)", () => {
    fc.assert(
      fc.property(
        fc.array(builderOpArb, { minLength: 0, maxLength: 50 }),
        (ops) => {
          const page = applyOps(ops).build();
          const model = computeScreenModel(page);
          // Row 0: double height ignored on header row
          for (const cell of model[0] ?? []) {
            expect(cell.height).not.toBe("double-top");
          }
          // Row 23: double height suppressed (rowIndex >= 23 → doubleHeightAllowed=false)
          for (const cell of model[23] ?? []) {
            expect(cell.height).not.toBe("double-top");
          }
          // Row 24: also suppressed
          for (const cell of model[24] ?? []) {
            expect(cell.height).not.toBe("double-top");
          }
        }
      )
    );
  });
});
