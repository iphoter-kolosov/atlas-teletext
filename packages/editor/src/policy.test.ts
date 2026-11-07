import { describe, expect, it } from "vitest";
import type { MergedEvent } from "./merge.js";
import { type UrgencyPolicy, decideInterrupts, validatePolicy } from "./policy.js";

function m(over: Partial<MergedEvent>): MergedEvent {
  return {
    dedupeKey: "k",
    count: 1,
    kind: "money",
    title: "t",
    body: "b",
    urgency: "high",
    deadline: null,
    receivedAt: 1000,
    sourceIds: ["k"],
    ...over,
  };
}

const policy = (over: Partial<UrgencyPolicy>): UrgencyPolicy => ({
  maxInterruptionsPerDay: 1,
  interruptThreshold: "high",
  minGapMs: 0,
  dayStart: 0,
  priorInterrupts: [],
  ...over,
});

const NOW = 10_000;

describe("decideInterrupts", () => {
  it("below threshold is never an interrupt and not held back", () => {
    const r = decideInterrupts([m({ dedupeKey: "a", urgency: "normal" })], policy({}), NOW);
    expect(r.interrupts).toHaveLength(0);
    expect(r.heldBack).toHaveLength(0);
  });

  it("at/above threshold with budget and gap interrupts at now", () => {
    const r = decideInterrupts([m({ dedupeKey: "a", urgency: "high" })], policy({}), NOW);
    expect(r.interrupts).toEqual([{ eventDedupeKey: "a", pageNumber: "200", at: NOW }]);
  });

  it("budget spent → BUDGET_EXHAUSTED (non-critical events)", () => {
    const r = decideInterrupts(
      [m({ dedupeKey: "a", urgency: "high" }), m({ dedupeKey: "b", urgency: "high" })],
      policy({ maxInterruptionsPerDay: 1, minGapMs: 0 }),
      NOW,
    );
    expect(r.interrupts).toHaveLength(1);
    expect(r.heldBack).toEqual([{ eventDedupeKey: "b", reason: "BUDGET_EXHAUSTED" }]);
  });

  it("gap not elapsed → GAP_NOT_ELAPSED (non-critical events)", () => {
    const r = decideInterrupts(
      [m({ dedupeKey: "a", urgency: "high" })],
      policy({ maxInterruptionsPerDay: 5, minGapMs: 1000, priorInterrupts: [NOW - 500] }),
      NOW,
    );
    expect(r.interrupts).toHaveLength(0);
    expect(r.heldBack).toEqual([{ eventDedupeKey: "a", reason: "GAP_NOT_ELAPSED" }]);
  });

  it("priorInterrupts count against the daily budget (non-critical events)", () => {
    const r = decideInterrupts(
      [m({ dedupeKey: "a", urgency: "high" })],
      policy({ maxInterruptionsPerDay: 1, minGapMs: 0, priorInterrupts: [NOW - 10_000] }),
      NOW,
    );
    expect(r.interrupts).toHaveLength(0);
    expect(r.heldBack).toEqual([{ eventDedupeKey: "a", reason: "BUDGET_EXHAUSTED" }]);
  });

  // ---- Critical bypass (REQ-AB-006) ----

  it("critical interrupts even when the budget is spent", () => {
    // Budget of 1: a high event spends it, then a critical event must still fire.
    const r = decideInterrupts(
      [m({ dedupeKey: "a", urgency: "high" }), m({ dedupeKey: "b", urgency: "critical" })],
      policy({ maxInterruptionsPerDay: 1, minGapMs: 0 }),
      NOW,
    );
    const keys = r.interrupts.map((i) => i.eventDedupeKey);
    expect(keys).toContain("a");
    expect(keys).toContain("b");
    // The critical event is never held back.
    expect(r.heldBack.some((h) => h.eventDedupeKey === "b")).toBe(false);
  });

  it("critical interrupts even when the gap has not elapsed", () => {
    const r = decideInterrupts(
      [m({ dedupeKey: "c", urgency: "critical" })],
      policy({ maxInterruptionsPerDay: 5, minGapMs: 1_000_000, priorInterrupts: [NOW - 1] }),
      NOW,
    );
    expect(r.interrupts.map((i) => i.eventDedupeKey)).toEqual(["c"]);
    expect(r.heldBack).toHaveLength(0);
  });

  it("critical interrupts even when the daily budget is zero", () => {
    const r = decideInterrupts(
      [m({ dedupeKey: "c", urgency: "critical" })],
      policy({ maxInterruptionsPerDay: 0, minGapMs: 0 }),
      NOW,
    );
    expect(r.interrupts.map((i) => i.eventDedupeKey)).toEqual(["c"]);
  });

  it("decision events open page 101", () => {
    const r = decideInterrupts(
      [m({ dedupeKey: "d", kind: "money", urgency: "high", decision: { actionId: "a1", prompt: "p", options: [{ key: "red", label: "y" }] } })],
      policy({}),
      NOW,
    );
    expect(r.interrupts[0]?.pageNumber).toBe("101");
  });
});

describe("validatePolicy", () => {
  it("rejects a negative limit", () => {
    const r = validatePolicy(policy({ maxInterruptionsPerDay: -1 }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("POLICY_INVALID");
  });
  it("rejects a negative gap", () => {
    const r = validatePolicy(policy({ minGapMs: -5 }));
    expect(r.ok).toBe(false);
  });
  it("accepts a valid policy", () => {
    expect(validatePolicy(policy({})).ok).toBe(true);
  });
});
