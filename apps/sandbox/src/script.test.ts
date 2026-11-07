import { describe, expect, it } from "vitest";
import { ScriptError, loadRealWeek, loadScript } from "./script.js";

const goodEvent = {
  id: "x1",
  agent: "bot",
  kind: "shop",
  title: "Order",
  body: "placed",
  urgency: "low",
  deadline: null,
  dedupeKey: "x1",
  receivedAt: 1790000000000,
};

const goodScript = {
  fictional: true,
  label: "test day",
  dayStart: 1790000000000,
  now: 1790086400000,
  policy: {
    maxInterruptionsPerDay: 3,
    interruptThreshold: "high",
    minGapMs: 1000,
    dayStart: 1790000000000,
    priorInterrupts: [],
  },
  events: [goodEvent],
};

describe("loadScript", () => {
  it("loads a well-formed scripted day", () => {
    const s = loadScript(goodScript);
    expect(s.fictional).toBe(true);
    expect(s.events).toHaveLength(1);
    expect(s.policy.interruptThreshold).toBe("high");
  });

  it("rejects a day not labelled fictional", () => {
    expect(() => loadScript({ ...goodScript, fictional: false })).toThrowError(ScriptError);
    try {
      loadScript({ ...goodScript, fictional: false });
    } catch (e) {
      expect((e as ScriptError).code).toBe("SCRIPT_NOT_FICTIONAL");
    }
  });

  it("rejects a malformed event with the editor reason code", () => {
    const bad = { ...goodScript, events: [{ ...goodEvent, kind: "nonsense" }] };
    try {
      loadScript(bad);
      throw new Error("expected throw");
    } catch (e) {
      expect(e).toBeInstanceOf(ScriptError);
      expect((e as ScriptError).code).toBe("EVENT_BAD_KIND");
    }
  });
});

describe("loadRealWeek", () => {
  it("loads the real week unchanged", () => {
    const raw = {
      source: "anonymised totals",
      days: [
        {
          day: "2026-10-24",
          signatureRequests: 20,
          byKind: { deploy: 18, security: 2 },
          maxRepeatsOfOneAction: 15,
          humanHandCalls: 5,
          secretAsks: 9,
          emptyAgentAsks: 18,
        },
      ],
    };
    const week = loadRealWeek(raw);
    expect(week.source).toBe("anonymised totals");
    expect(week.days[0]?.signatureRequests).toBe(20);
    expect(week.days[0]?.byKind["deploy"]).toBe(18);
  });
});
