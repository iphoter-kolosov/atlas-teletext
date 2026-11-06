import { describe, expect, it } from "vitest";
import { urgencyRank, validateEvent } from "./event.js";

const valid = {
  id: "e1",
  agent: "payments-bot",
  kind: "money",
  title: "Sign payment",
  body: "EUR 12000 to ACME",
  urgency: "high",
  deadline: 1_700_000_000_000,
  dedupeKey: "pay-acme",
  receivedAt: 1_699_000_000_000,
};

describe("validateEvent", () => {
  it("accepts a fully valid event", () => {
    const r = validateEvent(valid);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.kind).toBe("money");
  });

  it("accepts null deadline", () => {
    const r = validateEvent({ ...valid, deadline: null });
    expect(r.ok).toBe(true);
  });

  it("rejects a missing required field with EVENT_MISSING_FIELD", () => {
    const { title: _t, ...rest } = valid;
    const r = validateEvent(rest);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("EVENT_MISSING_FIELD");
  });

  it("rejects missing receivedAt", () => {
    const { receivedAt: _r, ...rest } = valid;
    const r = validateEvent(rest);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("EVENT_MISSING_FIELD");
  });

  it("rejects a bad kind with EVENT_BAD_KIND", () => {
    const r = validateEvent({ ...valid, kind: "weather" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("EVENT_BAD_KIND");
  });

  it("rejects a bad urgency with EVENT_BAD_URGENCY", () => {
    const r = validateEvent({ ...valid, urgency: "panic" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("EVENT_BAD_URGENCY");
  });

  it("rejects a decision with 5 options", () => {
    const r = validateEvent({
      ...valid,
      decision: {
        actionId: "a1",
        prompt: "choose",
        options: [
          { key: "red", label: "a" },
          { key: "green", label: "b" },
          { key: "yellow", label: "c" },
          { key: "cyan", label: "d" },
          { key: "red", label: "e" },
        ],
      },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("EVENT_BAD_DECISION");
  });

  it("rejects duplicate colour keys in a decision", () => {
    const r = validateEvent({
      ...valid,
      decision: {
        actionId: "a1",
        prompt: "choose",
        options: [
          { key: "red", label: "a" },
          { key: "red", label: "b" },
        ],
      },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("EVENT_BAD_DECISION");
  });

  it("validates good events in a batch even when one is bad (no batch-wide drop)", () => {
    const batch = [valid, { ...valid, kind: "nope" }, { ...valid, id: "e3" }];
    const results = batch.map(validateEvent);
    expect(results[0]?.ok).toBe(true);
    expect(results[1]?.ok).toBe(false);
    expect(results[2]?.ok).toBe(true);
  });
});

describe("urgencyRank", () => {
  it("orders low < normal < high < critical", () => {
    expect(urgencyRank.low).toBeLessThan(urgencyRank.normal);
    expect(urgencyRank.normal).toBeLessThan(urgencyRank.high);
    expect(urgencyRank.high).toBeLessThan(urgencyRank.critical);
  });
});
