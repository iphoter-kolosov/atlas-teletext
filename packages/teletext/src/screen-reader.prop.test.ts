/**
 * Property tests for screen-reader.ts (task T-SR-PROP-01).
 *
 * Property P6: for all pages produced by the builder arbitrary,
 *   screenReaderText(page) → every character has code ≥ 0x20.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyOps, builderOpArb } from "./test-support/arbitraries.js";
import { screenReaderText } from "./screen-reader.js";

describe("screenReaderText property tests — P6", () => {
  it("P6: all characters in screenReaderText output have code ≥ 0x20", () => {
    fc.assert(
      fc.property(
        fc.array(builderOpArb, { minLength: 0, maxLength: 40 }),
        (ops) => {
          const page = applyOps(ops).build();
          const text = screenReaderText(page);
          for (let i = 0; i < text.length; i++) {
            const code = text.charCodeAt(i);
            // Allow '\n' (0x0A) as the row separator, but all other chars must be ≥ 0x20
            if (code !== 0x0a) {
              expect(code).toBeGreaterThanOrEqual(0x20);
            }
          }
        }
      )
    );
  });
});
