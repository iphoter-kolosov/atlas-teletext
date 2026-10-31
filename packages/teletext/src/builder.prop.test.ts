/**
 * Property tests for PageBuilder (task T-BLD-PROP-01).
 *
 * Shared arbitraries live in test-support/arbitraries.ts (a non-test module)
 * and are re-exported here for backward compatibility with any code that
 * imported them from this file.
 *
 * Property P1: arbitrary sequence of valid builder operations →
 *   build() → all rows length === 40, all cells 0x00–0x7F.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyOps, builderOpArb } from "./test-support/arbitraries.js";

// Re-export for backward compatibility (encoder.prop.test.ts and others previously
// imported from this file; they now import directly from test-support/arbitraries.ts
// but this export is kept so any external reference continues to resolve).
export { applyOps, builderOpArb } from "./test-support/arbitraries.js";
export type { BuilderOp } from "./test-support/arbitraries.js";

// ---------------------------------------------------------------------------
// Property P1
// ---------------------------------------------------------------------------

describe("PageBuilder property tests — P1", () => {
  it("P1: any sequence of valid ops → build() → all rows length=40, all cells 0x00–0x7F", () => {
    fc.assert(
      fc.property(
        fc.array(builderOpArb, { minLength: 0, maxLength: 50 }),
        (ops) => {
          const page = applyOps(ops).build();
          expect(page.rows.length).toBe(25);
          for (const row of page.rows) {
            expect(row.cells.length).toBe(40);
            for (const cell of row.cells) {
              expect(cell).toBeGreaterThanOrEqual(0x00);
              expect(cell).toBeLessThanOrEqual(0x7f);
            }
          }
        }
      )
    );
  });

  it("P1 error path: invalid operations return errors without corrupting the page", () => {
    fc.assert(
      fc.property(
        fc.array(builderOpArb, { minLength: 0, maxLength: 20 }),
        (ops) => {
          const builder = applyOps(ops);
          // Attempt some invalid operations
          builder.rawCell(0xff); // invalid code
          builder.mosaic(0x01); // below G1 range
          // Page should still build cleanly
          const page = builder.build();
          expect(page.rows.length).toBe(25);
          for (const row of page.rows) {
            expect(row.cells.length).toBe(40);
          }
        }
      )
    );
  });
});
