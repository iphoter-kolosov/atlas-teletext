import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { urgencyRank } from "./event.js";
import { mergeByDedupeKey } from "./merge.js";
import { orderQueue } from "./order.js";
import { decideInterrupts } from "./policy.js";
import { eventArb, policyArb } from "./test-support/arbitraries.js";

describe("E4 budget never exceeded (for non-critical interrupts)", () => {
  it("#non-critical interrupts ≤ max; critical always fires; every interrupt ≥ threshold", () => {
    fc.assert(
      fc.property(
        fc.array(eventArb, { maxLength: 20 }),
        policyArb,
        fc.integer({ min: 0, max: 4_000_000_000_000 }),
        (events, policy, now) => {
          const queued = orderQueue(mergeByDedupeKey(events));
          const { interrupts } = decideInterrupts(queued, policy, now);

          const byKey = new Map(queued.map((q) => [q.dedupeKey, q]));
          const threshold = urgencyRank[policy.interruptThreshold];
          const criticalRank = urgencyRank.critical;

          // Partition interrupts into critical (bypass) and non-critical (budgeted).
          let nonCritical = 0;
          let critical = 0;
          for (const it of interrupts) {
            const ev = byKey.get(it.eventDedupeKey);
            expect(ev).toBeDefined();
            if (!ev) continue;
            // Every interrupt's event is at/above threshold.
            expect(urgencyRank[ev.urgency]).toBeGreaterThanOrEqual(threshold);
            if (urgencyRank[ev.urgency] >= criticalRank) critical += 1;
            else nonCritical += 1;
          }

          // Only NON-critical interrupts are bounded by the daily budget; critical
          // events bypass it (REQ-AB-006). The total is budget + however many
          // critical events broke through.
          expect(nonCritical).toBeLessThanOrEqual(policy.maxInterruptionsPerDay);

          // If every eligible event is critical, the budget never applies and the
          // count can exceed max — assert that is only ever via criticals.
          expect(interrupts.length).toBeLessThanOrEqual(policy.maxInterruptionsPerDay + critical);

          // Gap: NON-critical interrupts this run fire at `now`; with priorInterrupts
          // the gap to the most recent prior must be respected. Critical interrupts
          // ignore the gap, so the check applies only when a non-critical fired.
          if (nonCritical > 0 && policy.priorInterrupts.length > 0) {
            const lastPrior = Math.max(...policy.priorInterrupts);
            expect(now - lastPrior).toBeGreaterThanOrEqual(policy.minGapMs);
          }
        },
      ),
    );
  });
});
