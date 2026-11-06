import { decodeTti, encodeTti } from "@atlas/teletext";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { mergeByDedupeKey } from "./merge.js";
import { orderQueue } from "./order.js";
import { buildIndexPage, layoutMagazines } from "./layout.js";
import { eventArb } from "./test-support/arbitraries.js";

describe("E6 every produced page encodes validly", () => {
  it("decodeTti(encodeTti(page)) deep-equals the page; no row exceeds 40 cells", () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 12 }), (events) => {
        const queued = orderQueue(mergeByDedupeKey(events));
        const pages = [buildIndexPage({ rows: [] }), ...layoutMagazines(queued)];
        for (const page of pages) {
          // No row exceeds 40 cells.
          for (const row of page.rows) {
            expect(row.cells.length).toBeLessThanOrEqual(40);
          }
          // Round-trips exactly.
          const decoded = decodeTti(encodeTti(page));
          expect(decoded.ok).toBe(true);
          if (decoded.ok) {
            expect(decoded.value).toHaveLength(1);
            expect(decoded.value[0]).toEqual(page);
          }
        }
      }),
    );
  });
});
