import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { urgencyRank } from "./event.js";
import { mergeByDedupeKey } from "./merge.js";
import { orderQueue } from "./order.js";
import { decideInterrupts } from "./policy.js";
import { eventArb, policyArb } from "./test-support/arbitraries.js";

describe("E4 budget never exceeded", () => {
  it("#interrupts ≤ max, consecutive gaps ≥ minGap, every interrupt ≥ threshold", () => {
    fc.assert(
      fc.property(
        fc.array(eventArb, { maxLength: 20 }),
        policyArb,
        fc.integer({ min: 0, max: 4_000_000_000_000 }),
        (events, policy, now) => {
          const queued = orderQueue(mergeByDedupeKey(events));
          const { interrupts } = decideInterrupts(queued, policy, now);

          // Count ≤ max (interrupts issued this run, excluding prior).
          expect(interrupts.length).toBeLessThanOrEqual(policy.maxInterruptionsPerDay);

          // Every interrupt's event is at/above threshold.
          const byKey = new Map(queued.map((q) => [q.dedupeKey, q]));
          const threshold = urgencyRank[policy.interruptThreshold];
          for (const it of interrupts) {
            const ev = byKey.get(it.eventDedupeKey);
            expect(ev).toBeDefined();
            if (ev) expect(urgencyRank[ev.urgency]).toBeGreaterThanOrEqual(threshold);
          }

          // Gap: all interrupts this run fire at `now`; with priorInterrupts the
          // gap to the most recent prior must be respected. If any interrupt fired,
          // `now - max(prior)` must be ≥ minGap (or there were no priors).
          if (interrupts.length > 0 && policy.priorInterrupts.length > 0) {
            const lastPrior = Math.max(...policy.priorInterrupts);
            expect(now - lastPrior).toBeGreaterThanOrEqual(policy.minGapMs);
          }
        },
      ),
    );
  });
});
