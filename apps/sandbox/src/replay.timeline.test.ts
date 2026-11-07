/**
 * replay.timeline.test.ts — the test that would have caught "one interruption all
 * day". It is written from the RULES (attention-budget REQ-AB-002/006), not from
 * the code's output: a small hand-authored script with events at known times and
 * an exact, hand-computed list of which events interrupt and which wait.
 *
 * Policy for the small script: threshold = high, max = 2 per day, gap = 30 min.
 *
 * Events (times are minutes from dayStart):
 *   A  high      00:00   -> INTERRUPT (first; budget 0/2, gap satisfied)
 *   B  normal    00:10   -> waits on a page (below threshold, never held back)
 *   C  high      00:20   -> HELD: GAP_NOT_ELAPSED (20 min < 30 min since A)
 *   D  high      00:40   -> INTERRUPT (40 min since A >= 30; budget 1/2)
 *   E  high      01:20   -> HELD: BUDGET_EXHAUSTED (budget now 2/2)
 *   F  critical  01:40   -> INTERRUPT (critical bypasses budget AND gap, REQ-AB-006)
 *
 * Expected: after = 3 (A, D, F); held = C (gap), E (budget); B waits; before = 6.
 */

import type { AgentEvent, UrgencyPolicy } from "@atlas/editor";
import { describe, expect, it } from "vitest";
import { replay } from "./replay.js";
import type { RealWeek, ReplayScript } from "./script.js";

const DAY_START = 1_790_000_000_000;
const MIN = 60_000;

function ev(
  id: string,
  min: number,
  urgency: AgentEvent["urgency"],
  kind: AgentEvent["kind"] = "system",
): AgentEvent {
  return {
    id,
    agent: "bot",
    kind,
    title: `Event ${id}`,
    body: `Body ${id}`,
    urgency,
    deadline: null,
    dedupeKey: id,
    receivedAt: DAY_START + min * MIN,
  };
}

const policy: UrgencyPolicy = {
  maxInterruptionsPerDay: 2,
  interruptThreshold: "high",
  minGapMs: 30 * MIN, // 30 minutes
  dayStart: DAY_START,
  priorInterrupts: [],
};

const script: ReplayScript = {
  fictional: true,
  label: "hand-computed timeline",
  dayStart: DAY_START,
  now: DAY_START + 24 * 60 * MIN,
  policy,
  events: [
    ev("A", 0, "high"),
    ev("B", 10, "normal"),
    ev("C", 20, "high"),
    ev("D", 40, "high"),
    ev("E", 80, "high"),
    ev("F", 100, "critical"),
  ],
};

const realWeek: RealWeek = {
  source: "timeline test totals",
  days: [
    {
      day: "2026-10-24",
      signatureRequests: 1,
      byKind: {},
      maxRepeatsOfOneAction: 1,
      humanHandCalls: 0,
      secretAsks: 0,
      emptyAgentAsks: 0,
    },
  ],
};

describe("replay walks the day in arrival order (hand-computed)", () => {
  const r = replay(script, realWeek);

  it("interrupts are exactly A, D, F in fired order", () => {
    expect(r.interrupts.map((i) => i.eventDedupeKey)).toEqual(["A", "D", "F"]);
    expect(r.after).toBe(3);
  });

  it("C is held for the gap and E for the budget; B is never held (below threshold)", () => {
    const held = new Map(r.heldBack.map((h) => [h.eventDedupeKey, h.reason]));
    expect(held.get("C")).toBe("GAP_NOT_ELAPSED");
    expect(held.get("E")).toBe("BUDGET_EXHAUSTED");
    expect(held.has("B")).toBe(false);
    expect(held.has("A")).toBe(false);
    expect(held.has("D")).toBe(false);
    expect(held.has("F")).toBe(false);
  });

  it("the critical event F interrupts even though the budget was already spent", () => {
    // By the time F arrives, A and D have spent the budget of 2. The critical
    // bypass (REQ-AB-006) is the only reason F reaches the owner.
    expect(r.interrupts.map((i) => i.eventDedupeKey)).toContain("F");
    expect(r.heldBack.some((h) => h.eventDedupeKey === "F")).toBe(false);
  });

  it("before = 6, after = 3, waited = 3, and before = after + waited", () => {
    expect(r.before).toBe(6);
    expect(r.after).toBe(3);
    expect(r.waited).toBe(3);
    expect(r.before).toBe(r.after + r.waited);
  });

  it("more than one interruption happens across the day (the bug this guards)", () => {
    expect(r.after).toBeGreaterThan(1);
  });
});
