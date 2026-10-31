/**
 * Property tests for computeScreenModel (task T-SCR-PROP-01).
 *
 * Property P5 (strengthened pass 3): for any page from the builder arbitrary,
 *   for every double-top cell at (r, c):
 *     cell (r+1, c) equals cell (r, c) in ALL fields except height === "double-bottom".
 *   Every cell in row r+1 has height === "double-bottom" when any cell in row r is double-top.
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
import { applyOps, builderOpArb } from "./test-support/arbitraries.js";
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
  it("P5: for every double-top cell (r,c), cell (r+1,c) equals it except height='double-bottom'", () => {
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
            if (!hasDoubleTop) continue;

            const nextRow = model[r + 1];
            expect(nextRow).toBeDefined();
            if (!nextRow) continue;

            for (let c = 0; c < 40; c++) {
              const top = rowCells[c];
              const bot = nextRow[c];
              expect(bot).toBeDefined();
              // Every cell in r+1 must be double-bottom (the whole row is taken over)
              expect(bot?.height).toBe("double-bottom");

              if (!top || !bot) continue;

              if (top.height === "double-top") {
                // Per zvbi (verified 31.10.2026): bottom half copies all top-half attrs
                // exactly, only changing height to 'double-bottom'.
                expect(bot.glyph).toBe(top.glyph);
                expect(bot.fg).toBe(top.fg);
                expect(bot.bg).toBe(top.bg);
                expect(bot.flash).toBe(top.flash);
                expect(bot.isMosaic).toBe(top.isMosaic);
                expect(bot.mosaicMode).toBe(top.mosaicMode);
                expect(bot.holdMosaics).toBe(top.holdMosaics);
              } else {
                // Non-double columns in a double-bottom row: space with default attrs
                expect(bot.glyph).toBe(0x20);
                expect(bot.fg).toBe("white");
                expect(bot.bg).toBe("black");
                expect(bot.flash).toBe(false);
                expect(bot.isMosaic).toBe(false);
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
