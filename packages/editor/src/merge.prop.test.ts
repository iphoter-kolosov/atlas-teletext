import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { AgentEvent } from "./event.js";
import { type MergedEvent, mergeByDedupeKey } from "./merge.js";
import { eventArb } from "./test-support/arbitraries.js";

/**
 * Represent a merged event as a single AgentEvent so it can be fed back through
 * mergeByDedupeKey for the idempotency check. The representative carries the
 * merged values and a synthetic id derived from the sorted sourceIds so that
 * re-merging reproduces the same sourceIds set.
 */
function asEvents(merged: readonly MergedEvent[]): AgentEvent[] {
  return merged.flatMap((m) =>
    m.sourceIds.map((id) => ({
      id,
      agent: "x",
      kind: m.kind,
      title: m.title,
      body: m.body,
      urgency: m.urgency,
      deadline: m.deadline,
      dedupeKey: m.dedupeKey,
      receivedAt: m.receivedAt,
      ...(m.decision ? { decision: m.decision } : {}),
    })),
  );
}

describe("E2 merge is idempotent", () => {
  it("merge(asEvents(merge(x))) equals merge(x)", () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 20 }), (events) => {
        const once = mergeByDedupeKey(events);
        const twice = mergeByDedupeKey(asEvents(once));
        expect(twice).toEqual(once);
      }),
    );
  });
});

describe("E3 merge is order-independent", () => {
  it("merge(perm(x)) equals merge(x)", () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 20 }), (events) => {
        const base = mergeByDedupeKey(events);
        const shuffled = [...events].reverse();
        expect(mergeByDedupeKey(shuffled)).toEqual(base);
      }),
    );
  });

  it("any permutation yields the same merged set", () => {
    fc.assert(
      fc.property(
        fc.array(eventArb, { maxLength: 15 }).chain((events) =>
          fc.tuple(fc.constant(events), fc.shuffledSubarray(events, { minLength: events.length })),
        ),
        ([events, permuted]) => {
          expect(mergeByDedupeKey(permuted)).toEqual(mergeByDedupeKey(events));
        },
      ),
    );
  });
});
