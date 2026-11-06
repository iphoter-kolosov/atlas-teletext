import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { compareMerged, orderQueue } from "./order.js";
import { mergeByDedupeKey } from "./merge.js";
import { eventArb } from "./test-support/arbitraries.js";

describe("E5 ordering holds", () => {
  it("output is sorted by the REQ-Q-001 comparator for every adjacent pair", () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 20 }), (events) => {
        const queued = orderQueue(mergeByDedupeKey(events));
        for (let i = 1; i < queued.length; i++) {
          const prev = queued[i - 1];
          const cur = queued[i];
          if (!prev || !cur) continue;
          expect(compareMerged(prev, cur)).toBeLessThanOrEqual(0);
        }
      }),
    );
  });
});
