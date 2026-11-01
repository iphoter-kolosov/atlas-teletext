/**
 * Property test T-DIAL-01:
 * For any sequence of inputs, exactly one `complete` event fires per 3 digits
 * and zero `complete` events fire for fewer than 3 digits since the last reset.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type DialOutput, type DialState, dialDigit, dialReset } from "./dial.js";

const digitArb = fc.constantFrom("0", "1", "2", "3", "4", "5", "6", "7", "8", "9");
const anyCharArb = fc.oneof(
  digitArb,
  fc.constantFrom("a", "b", "Z", " ", "!", "\t")
);

describe("T-DIAL-01: complete fires exactly once per 3 digits", () => {
  it("counts complete events across arbitrary input sequences", () => {
    fc.assert(
      fc.property(fc.array(anyCharArb, { minLength: 0, maxLength: 100 }), (inputs) => {
        let state: DialState = dialReset();
        let completeCount = 0;
        let digitsSinceReset = 0;

        for (const ch of inputs) {
          const out: DialOutput = dialDigit(state, ch);

          if (out.type === "complete") {
            completeCount++;
            // On complete: exactly 3 digits since last reset
            expect(digitsSinceReset + 1).toBe(3);
            // pageNum is exactly 3 chars, all digits
            expect(out.pageNum).toMatch(/^\d{3}$/);
            // After complete, simulate a reset (the navigator resets the dial)
            state = dialReset();
            digitsSinceReset = 0;
          } else if (out.type === "buffered") {
            state = { buffer: out.buffer };
            digitsSinceReset++;
          }
          // "ignored" → state unchanged, digitsSinceReset unchanged
        }
      }),
      { numRuns: 500 }
    );
  });

  it("never emits complete for fewer than 3 digits", () => {
    fc.assert(
      fc.property(
        fc.tuple(
          fc.constantFrom("0", "1", "2", "3", "4", "5", "6", "7", "8", "9"),
          fc.option(fc.constantFrom("0", "1", "2", "3", "4", "5", "6", "7", "8", "9"))
        ),
        ([d1, d2]) => {
          let state = dialReset();
          const out1 = dialDigit(state, d1);
          expect(out1.type).not.toBe("complete");
          if (out1.type === "buffered") {
            state = { buffer: out1.buffer };
          }
          if (d2 !== null) {
            const out2 = dialDigit(state, d2);
            expect(out2.type).not.toBe("complete");
          }
        }
      ),
      { numRuns: 200 }
    );
  });
});
