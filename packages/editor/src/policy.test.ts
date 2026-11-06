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
    urgency: "critical",
    deadline: null,
    receivedAt: 1000,
    sourceIds: ["k"],
    ...over,
  };
}

const policy = (over: Partial<UrgencyPolicy>): UrgencyPolicy => ({
  maxInterruptionsPerDay: 1,
  interruptThreshold: "critical",
  minGapMs: 0,
  dayStart: 0,
  priorInterrupts: [],
  ...over,
});

const NOW = 10_000;

describe("decideInterrupts", () => {
  it("below threshold is never an interrupt and not held back", () => {
    const r = decideInterrupts([m({ dedupeKey: "a", urgency: "high" })], policy({}), NOW);
    expect(r.interrupts).toHaveLength(0);
    expect(r.heldBack).toHaveLength(0);
  });

  it("at/above threshold with budget and gap interrupts at now", () => {
    const r = decideInterrupts([m({ dedupeKey: "a", urgency: "critical" })], policy({}), NOW);
    expect(r.interrupts).toEqual([{ eventDedupeKey: "a", pageNumber: "200", at: NOW }]);
  });

  it("budget spent → BUDGET_EXHAUSTED", () => {
    const r = decideInterrupts(
      [m({ dedupeKey: "a" }), m({ dedupeKey: "b" })],
      policy({ maxInterruptionsPerDay: 1, minGapMs: 0 }),
      NOW,
    );
    expect(r.interrupts).toHaveLength(1);
    expect(r.heldBack).toEqual([{ eventDedupeKey: "b", reason: "BUDGET_EXHAUSTED" }]);
  });

  it("gap not elapsed → GAP_NOT_ELAPSED", () => {
    const r = decideInterrupts(
      [m({ dedupeKey: "a" })],
      policy({ maxInterruptionsPerDay: 5, minGapMs: 1000, priorInterrupts: [NOW - 500] }),
      NOW,
    );
    expect(r.interrupts).toHaveLength(0);
    expect(r.heldBack).toEqual([{ eventDedupeKey: "a", reason: "GAP_NOT_ELAPSED" }]);
  });

  it("priorInterrupts count against the daily budget", () => {
    const r = decideInterrupts(
      [m({ dedupeKey: "a" })],
      policy({ maxInterruptionsPerDay: 1, minGapMs: 0, priorInterrupts: [NOW - 10_000] }),
      NOW,
    );
    expect(r.interrupts).toHaveLength(0);
    expect(r.heldBack).toEqual([{ eventDedupeKey: "a", reason: "BUDGET_EXHAUSTED" }]);
  });

  it("decision events open page 101", () => {
    const r = decideInterrupts(
      [m({ dedupeKey: "d", kind: "money", decision: { actionId: "a1", prompt: "p", options: [{ key: "red", label: "y" }] } })],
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
