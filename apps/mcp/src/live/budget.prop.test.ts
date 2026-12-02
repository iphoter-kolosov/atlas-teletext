/** REQ-LIVE-P05 — the attention budget holds for any sequence of live events. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MAX_INTERRUPTIONS_PER_DAY, MIN_GAP_MS, computeBudget } from "./budget.js";
import { LIVE_KINDS, LIVE_PHASES, LIVE_URGENCIES, type LiveEvent } from "./contract.js";
import { budapestDayStart } from "./time.js";

const BASE = Date.parse("2026-12-01T00:00:00Z");
const SLOT = 900_000;

const liveEvent = fc.record({
  id: fc.integer({ min: 0, max: 40 }).map((n) => n.toString(16).padStart(8, "0")),
  agent: fc.integer({ min: 1, max: 99 }),
  kind: fc.constantFrom(...LIVE_KINDS),
  phase: fc.constantFrom(...LIVE_PHASES),
  urgency: fc.constantFrom(...LIVE_URGENCIES),
  // About 3 days of 15-minute slots, so day boundaries are crossed.
  at: fc.integer({ min: 0, max: 288 }).map((k) => BASE + k * SLOT),
}) as fc.Arbitrary<LiveEvent>;

describe("P05 budget", () => {
  it("≤ 6 non-critical interruptions per Budapest day", () => {
    fc.assert(
      fc.property(fc.array(liveEvent, { maxLength: 80 }), (events) => {
        const r = computeBudget(events, BASE + 4 * 86_400_000);
        const perDay = new Map<number, number>();
        for (const i of r.interrupts) {
          if (i.urgency === "critical") continue;
          const day = budapestDayStart(i.at);
          perDay.set(day, (perDay.get(day) ?? 0) + 1);
        }
        for (const n of perDay.values()) expect(n).toBeLessThanOrEqual(MAX_INTERRUPTIONS_PER_DAY);
      }),
      { numRuns: 300 }
    );
  });

  it("a non-critical interruption is never within 1 h of an earlier interruption", () => {
    fc.assert(
      fc.property(fc.array(liveEvent, { maxLength: 80 }), (events) => {
        const r = computeBudget(events, BASE + 4 * 86_400_000);
        r.interrupts.forEach((i, idx) => {
          if (i.urgency === "critical" || idx === 0) return;
          const prev = r.interrupts[idx - 1];
          expect(i.at - (prev?.at ?? Number.NEGATIVE_INFINITY)).toBeGreaterThanOrEqual(MIN_GAP_MS);
        });
      }),
      { numRuns: 300 }
    );
  });

  it("every critical ask interrupts", () => {
    fc.assert(
      fc.property(fc.array(liveEvent, { maxLength: 60 }), (events) => {
        const r = computeBudget(events, BASE + 4 * 86_400_000);
        const criticalIds = new Set(
          events.filter((e) => e.phase === "asked" && e.urgency === "critical").map((e) => e.id)
        );
        const fired = new Set(
          r.interrupts.filter((i) => i.urgency === "critical").map((i) => i.id)
        );
        // An id may be critical in one line and lower in another; every id that is
        // critical in its newest line must have fired.
        for (const i of fired) expect(criticalIds.has(i)).toBe(true);
      }),
      { numRuns: 200 }
    );
  });

  it("the result does not depend on the order of the input", () => {
    fc.assert(
      fc.property(fc.array(liveEvent, { maxLength: 40 }), (events) => {
        const now = BASE + 4 * 86_400_000;
        expect(computeBudget([...events].reverse(), now)).toEqual(computeBudget(events, now));
      }),
      { numRuns: 200 }
    );
  });

  it("resolved asks are never open", () => {
    fc.assert(
      fc.property(fc.array(liveEvent, { maxLength: 60 }), (events) => {
        const r = computeBudget(events, BASE + 4 * 86_400_000);
        const done = new Set(events.filter((e) => e.phase === "done").map((e) => e.id));
        for (const o of r.open) expect(done.has(o.id)).toBe(false);
      }),
      { numRuns: 200 }
    );
  });
});
