/**
 * replay.dayscript.test.ts — assertions on the REAL scripted day fixture and the
 * page it drives. These guard the two defects the architect found:
 *
 *  1. "One interruption in a full day cannot be right, and the 2 critical events
 *     must reach the owner." We assert every critical event's dedupeKey is in the
 *     interrupts, and that `after` is at least the number of critical events.
 *  2. "Page 300 summed to 56 of 60 because the hours after 20 did not fit." We
 *     assert the page-300 histogram sums to the number of scripted events.
 */

import { describe, expect, it } from "vitest";
import { loadDayScript, loadRealWeekFixture } from "./index.js";
import { eventsPerTwoHourGroup } from "./pages.js";
import { replay } from "./replay.js";

describe("the scripted day fixture", () => {
  const script = loadDayScript();
  const r = replay(script, loadRealWeekFixture());

  const criticalEvents = script.events.filter((e) => e.urgency === "critical");
  const criticalKeys = new Set(criticalEvents.map((e) => e.dedupeKey));

  it("fires more than one interruption across the day", () => {
    // The pre-fix bug produced exactly 1; a full day with 12 high + 2 critical
    // events and a budget of 6 must produce several.
    expect(r.after).toBeGreaterThan(1);
  });

  it("every critical event reaches the owner (its dedupeKey interrupts)", () => {
    const interruptKeys = new Set(r.interrupts.map((i) => i.eventDedupeKey));
    for (const key of criticalKeys) {
      expect(interruptKeys.has(key), `critical ${key} must interrupt`).toBe(true);
    }
    // No critical event is ever held back (the critical bypass, REQ-AB-006).
    for (const h of r.heldBack) {
      expect(criticalKeys.has(h.eventDedupeKey), `critical ${h.eventDedupeKey} must not be held`).toBe(
        false,
      );
    }
  });

  it("after is at least the number of critical events", () => {
    expect(r.after).toBeGreaterThanOrEqual(criticalEvents.length);
  });

  it("after equals the known value for the fixture (6) and the counters add up", () => {
    // Hand-check: 8 high merged events + 1 critical merged event are eligible; with
    // a budget of 6 and a 30-minute gap spaced well under the real arrival times,
    // 6 break through (3 high before the critical, the critical, then 2 more high),
    // the last 3 high events are held for BUDGET_EXHAUSTED.
    expect(r.after).toBe(6);
    expect(r.before).toBe(60);
    expect(r.waited).toBe(54);
    expect(r.before).toBe(r.after + r.waited);
  });

  it("page 300 histogram sums to the scripted event count (nothing falls off)", () => {
    const groups = eventsPerTwoHourGroup(script);
    const sum = groups.reduce((a, b) => a + b, 0);
    expect(sum).toBe(script.events.length);
    expect(groups).toHaveLength(12);
  });
});
