/**
 * Property tests for PageBuilder (task T-BLD-PROP-01).
 *
 * Defines and exports BuilderOp arbitrary for use by other prop tests.
 *
 * Property P1: arbitrary sequence of valid builder operations →
 *   build() → all rows length === 40, all cells 0x00–0x7F.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { PageBuilder } from "./builder.js";
import type { FastextLink } from "./page.js";

// ---------------------------------------------------------------------------
// Builder operation types (exported for use by encoder.prop.test.ts etc.)
// ---------------------------------------------------------------------------

/** Represents a single builder operation to replay. */
export type BuilderOp =
  | { type: "row"; n: number }
  | { type: "rawCell"; code: number }
  | { type: "text"; s: string }
  | { type: "alphaColour"; c: "red" | "green" | "yellow" | "blue" | "magenta" | "cyan" | "white" }
  | { type: "mosaicColour"; c: "red" | "green" | "yellow" | "blue" | "magenta" | "cyan" | "white" }
  | { type: "flash" }
  | { type: "steady" }
  | { type: "normalHeight" }
  | { type: "doubleHeight" }
  | { type: "blackBackground" }
  | { type: "newBackground" }
  | { type: "contiguousMosaics" }
  | { type: "separatedMosaics" }
  | { type: "holdMosaics" }
  | { type: "releaseMosaics" }
  | { type: "mosaic"; code: number }
  | { type: "cycleTime"; seconds: number }
  | { type: "pageStatus"; flags: number }
  | { type: "subcode"; sc: number }
  | { type: "region"; r: number };

const colourArb = fc.constantFrom(
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white"
) as fc.Arbitrary<"red" | "green" | "yellow" | "blue" | "magenta" | "cyan" | "white">;

/**
 * Arbitrary for a single builder operation.
 * Only generates valid operations (within stated constraints).
 */
export const builderOpArb: fc.Arbitrary<BuilderOp> = fc.oneof(
  fc.record({ type: fc.constant("row" as const), n: fc.integer({ min: 0, max: 24 }) }),
  fc.record({
    type: fc.constant("rawCell" as const),
    code: fc.integer({ min: 0x00, max: 0x7f }),
  }),
  fc.record({
    type: fc.constant("text" as const),
    // Short strings to avoid hitting overflow frequently; tests overflow separately.
    s: fc
      .string({ minLength: 0, maxLength: 5 })
      .filter((s) => [...s].every((c) => c.charCodeAt(0) >= 0x20 && c.charCodeAt(0) <= 0x7f)),
  }),
  fc.record({ type: fc.constant("alphaColour" as const), c: colourArb }),
  fc.record({ type: fc.constant("mosaicColour" as const), c: colourArb }),
  fc.constant({ type: "flash" as const }),
  fc.constant({ type: "steady" as const }),
  fc.constant({ type: "normalHeight" as const }),
  fc.constant({ type: "doubleHeight" as const }),
  fc.constant({ type: "blackBackground" as const }),
  fc.constant({ type: "newBackground" as const }),
  fc.constant({ type: "contiguousMosaics" as const }),
  fc.constant({ type: "separatedMosaics" as const }),
  fc.constant({ type: "holdMosaics" as const }),
  fc.constant({ type: "releaseMosaics" as const }),
  fc.record({
    type: fc.constant("mosaic" as const),
    code: fc.integer({ min: 0x20, max: 0x7f }),
  }),
  fc.record({
    type: fc.constant("cycleTime" as const),
    seconds: fc.integer({ min: 1, max: 255 }),
  }),
  fc.record({
    type: fc.constant("pageStatus" as const),
    flags: fc.integer({ min: 0, max: 0xffff }),
  }),
  fc.record({
    type: fc.constant("subcode" as const),
    sc: fc.integer({ min: 0, max: 0xffff }),
  }),
  fc.record({ type: fc.constant("region" as const), r: fc.integer({ min: 0, max: 15 }) })
);

/**
 * Apply a sequence of builder ops to a PageBuilder, ignoring errors (they are expected).
 */
export function applyOps(ops: readonly BuilderOp[]): PageBuilder {
  const builder = new PageBuilder();
  for (const op of ops) {
    switch (op.type) {
      case "row":
        builder.row(op.n);
        break;
      case "rawCell":
        builder.rawCell(op.code);
        break;
      case "text":
        builder.text(op.s);
        break;
      case "alphaColour":
        builder.alphaColour(op.c);
        break;
      case "mosaicColour":
        builder.mosaicColour(op.c);
        break;
      case "flash":
        builder.flash();
        break;
      case "steady":
        builder.steady();
        break;
      case "normalHeight":
        builder.normalHeight();
        break;
      case "doubleHeight":
        builder.doubleHeight();
        break;
      case "blackBackground":
        builder.blackBackground();
        break;
      case "newBackground":
        builder.newBackground();
        break;
      case "contiguousMosaics":
        builder.contiguousMosaics();
        break;
      case "separatedMosaics":
        builder.separatedMosaics();
        break;
      case "holdMosaics":
        builder.holdMosaics();
        break;
      case "releaseMosaics":
        builder.releaseMosaics();
        break;
      case "mosaic":
        builder.mosaic(op.code);
        break;
      case "cycleTime":
        builder.cycleTime(op.seconds);
        break;
      case "pageStatus":
        builder.pageStatus(op.flags);
        break;
      case "subcode":
        builder.subcode(op.sc);
        break;
      case "region":
        builder.region(op.r);
        break;
    }
  }
  return builder;
}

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
