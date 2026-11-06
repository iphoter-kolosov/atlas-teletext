import { formatPageAddress } from "@atlas/teletext";
import { describe, expect, it } from "vitest";
import { runDesk } from "./desk.js";
import type { UrgencyPolicy } from "./policy.js";

const policy: UrgencyPolicy = {
  maxInterruptionsPerDay: 2,
  interruptThreshold: "high",
  minGapMs: 0,
  dayStart: 0,
  priorInterrupts: [],
};

const NOW = 1_700_000_000_000;

const ev = (over: Record<string, unknown>) => ({
  id: "e",
  agent: "bot",
  kind: "money",
  title: "Title",
  body: "body text",
  urgency: "normal",
  deadline: null,
  dedupeKey: "k",
  receivedAt: 1000,
  ...over,
});

describe("runDesk", () => {
  it("produces pages (incl. 100), interrupts and heldBack for a mixed batch", () => {
    const events = [
      ev({ id: "a", kind: "money", dedupeKey: "pay", urgency: "critical", deadline: 2000 }),
      ev({ id: "b", kind: "overnight", dedupeKey: "night", urgency: "low" }),
      ev({ id: "c", kind: "money", dedupeKey: "pay", urgency: "high", deadline: 1500 }), // merges with a
    ];
    const r = runDesk(events, policy, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Page 100 present.
    expect(r.value.pages.some((p) => formatPageAddress(p.address) === "100")).toBe(true);
    // The critical merged event interrupts.
    expect(r.value.interrupts.length).toBeGreaterThanOrEqual(1);
    expect(r.value.rejected).toHaveLength(0);
  });

  it("does not drop good events when one is bad", () => {
    const events = [ev({ id: "ok1", dedupeKey: "k1" }), ev({ id: "bad", kind: "nope", dedupeKey: "k2" }), ev({ id: "ok2", dedupeKey: "k3" })];
    const r = runDesk(events, policy, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.rejected).toHaveLength(1);
    expect(r.value.rejected[0]?.index).toBe(1);
    // The two good money events still produce the money magazine page (200).
    expect(r.value.pages.some((p) => formatPageAddress(p.address) === "200")).toBe(true);
  });

  it("returns an error if every event is invalid", () => {
    const r = runDesk([ev({ kind: "nope" })], policy, NOW);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("EVENT_BAD_KIND");
  });

  it("rejects an invalid policy", () => {
    const r = runDesk([ev({})], { ...policy, maxInterruptionsPerDay: -1 }, NOW);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("POLICY_INVALID");
  });
});
