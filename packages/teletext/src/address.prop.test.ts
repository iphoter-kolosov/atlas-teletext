/**
 * Property tests for address.ts (task T-ADDR-01).
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { makePageAddress } from "./address.js";

describe("makePageAddress property tests", () => {
  it("always succeeds for valid ranges (magazine 1–8, page 0–255, subpage 0–99)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 99 }),
        (magazine, page, subpage) => {
          const result = makePageAddress(magazine, page, subpage);
          expect(result.ok).toBe(true);
          if (result.ok) {
            expect(result.value.magazine).toBe(magazine);
            expect(result.value.page).toBe(page);
            expect(result.value.subpage).toBe(subpage);
          }
        }
      )
    );
  });

  it("always fails for magazine out of range", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.integer({ max: 0 }),
          fc.integer({ min: 9 })
        ),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 99 }),
        (magazine, page, subpage) => {
          const result = makePageAddress(magazine, page, subpage);
          expect(result.ok).toBe(false);
          if (!result.ok) {
            expect(result.error.code).toBe("INVALID_MAGAZINE");
          }
        }
      )
    );
  });

  it("always fails for page out of range", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }),
        fc.oneof(
          fc.integer({ max: -1 }),
          fc.integer({ min: 256 })
        ),
        fc.integer({ min: 0, max: 99 }),
        (magazine, page, subpage) => {
          const result = makePageAddress(magazine, page, subpage);
          expect(result.ok).toBe(false);
          if (!result.ok) {
            expect(result.error.code).toBe("INVALID_PAGE");
          }
        }
      )
    );
  });

  it("always fails for subpage out of range", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }),
        fc.integer({ min: 0, max: 255 }),
        fc.oneof(
          fc.integer({ max: -1 }),
          fc.integer({ min: 100 })
        ),
        (magazine, page, subpage) => {
          const result = makePageAddress(magazine, page, subpage);
          expect(result.ok).toBe(false);
          if (!result.ok) {
            expect(result.error.code).toBe("INVALID_SUBPAGE");
          }
        }
      )
    );
  });
});
