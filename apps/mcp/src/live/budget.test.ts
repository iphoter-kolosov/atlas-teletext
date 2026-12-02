import { describe, expect, it } from "vitest";
import { SLA_MS, computeBudget, toAgentEvent } from "./budget.js";
import type { LiveEvent } from "./contract.js";

const MIN = 60_000;
const HOUR = 3_600_000;
/** 2026-12-02 09:00 Budapest. */
const T0 = Date.parse("2026-12-02T08:00:00Z");

function ev(id: string, at: number, over: Partial<LiveEvent> = {}): LiveEvent {
  return { id, agent: 3, kind: "signature", phase: "asked", urgency: "normal", at, ...over };
}

const id = (n: number): string => n.toString(16).padStart(8, "0");

describe("computeBudget", () => {
  it("an ask without a done is open; a done with the same id resolves it", () => {
    const events = [ev(id(1), T0), ev(id(2), T0), ev(id(1), T0 + 15 * MIN, { phase: "done" })];
    const r = computeBudget(events, T0 + HOUR);
    expect(r.open.map((o) => o.id)).toEqual([id(2)]);
  });

  it("repeated identical lines make one open item", () => {
    const r = computeBudget([ev(id(1), T0), ev(id(1), T0), ev(id(1), T0)], T0);
    expect(r.open).toHaveLength(1);
  });

  it("deadline = at + SLA by urgency", () => {
    const r = computeBudget(
      [
        ev(id(1), T0, { urgency: "critical" }),
        ev(id(2), T0, { urgency: "high" }),
        ev(id(3), T0, { urgency: "normal" }),
        ev(id(4), T0, { urgency: "low" }),
      ],
      T0
    );
    const byId = new Map(r.open.map((o) => [o.id, o.deadline]));
    expect(byId.get(id(1))).toBe(T0 + 15 * MIN);
    expect(byId.get(id(2))).toBe(T0 + HOUR);
    expect(byId.get(id(3))).toBe(T0 + 4 * HOUR);
    expect(byId.get(id(4))).toBe(T0 + 24 * HOUR);
    expect(SLA_MS.low).toBe(24 * HOUR);
  });

  it("orders open asks by deadline, earliest first", () => {
    const r = computeBudget(
      [
        ev(id(1), T0, { urgency: "low" }),
        ev(id(2), T0 + 15 * MIN, { urgency: "high" }),
        ev(id(3), T0, { urgency: "normal" }),
      ],
      T0 + 15 * MIN
    );
    expect(r.open.map((o) => o.id)).toEqual([id(2), id(3), id(1)]);
  });

  it("marks overdue when the deadline has been reached", () => {
    const r = computeBudget([ev(id(1), T0, { urgency: "high" })], T0 + HOUR);
    expect(r.open[0]?.overdue).toBe(true);
    const r2 = computeBudget([ev(id(1), T0, { urgency: "high" })], T0 + HOUR - 15 * MIN);
    expect(r2.open[0]?.overdue).toBe(false);
  });

  it("done events never interrupt", () => {
    const r = computeBudget([ev(id(1), T0, { phase: "done", urgency: "critical" })], T0);
    expect(r.interrupts).toHaveLength(0);
  });

  it("below threshold never interrupts and is not held back", () => {
    const r = computeBudget(
      [ev(id(1), T0, { urgency: "normal" }), ev(id(2), T0 + HOUR, { urgency: "low" })],
      T0 + 2 * HOUR
    );
    expect(r.interrupts).toHaveLength(0);
    expect(r.heldBackAt).toHaveLength(0);
  });

  it("a high ask interrupts at its own time", () => {
    const r = computeBudget([ev(id(1), T0, { urgency: "high" })], T0);
    expect(r.interrupts).toEqual([{ id: id(1), at: T0, urgency: "high" }]);
  });

  it("holds a second non-critical ask inside one hour, allows it after one hour", () => {
    const r = computeBudget(
      [
        ev(id(1), T0, { urgency: "high" }),
        ev(id(2), T0 + 45 * MIN, { urgency: "high" }),
        ev(id(3), T0 + HOUR, { urgency: "high" }),
      ],
      T0 + 2 * HOUR
    );
    expect(r.interrupts.map((i) => i.id)).toEqual([id(1), id(3)]);
    expect(r.heldBackAt).toEqual([T0 + 45 * MIN]);
  });

  it("critical always breaks through, even inside the gap", () => {
    const r = computeBudget(
      [ev(id(1), T0, { urgency: "high" }), ev(id(2), T0 + 15 * MIN, { urgency: "critical" })],
      T0 + HOUR
    );
    expect(r.interrupts.map((i) => i.id)).toEqual([id(1), id(2)]);
  });

  it("at most 6 non-critical interruptions per Budapest day", () => {
    const events: LiveEvent[] = [];
    // 09:00 + k hours for k = 0..9, all on 2026-12-02 Budapest.
    for (let k = 0; k < 10; k++) events.push(ev(id(k + 1), T0 + k * HOUR, { urgency: "high" }));
    const r = computeBudget(events, T0 + 10 * HOUR);
    expect(r.interrupts).toHaveLength(6);
    expect(r.heldBackAt).toHaveLength(4);
  });

  it("critical events still pass when the day budget is spent", () => {
    const events: LiveEvent[] = [];
    for (let k = 0; k < 6; k++) events.push(ev(id(k + 1), T0 + k * HOUR, { urgency: "high" }));
    events.push(ev(id(9), T0 + 7 * HOUR, { urgency: "critical" }));
    const r = computeBudget(events, T0 + 8 * HOUR);
    expect(r.interrupts).toHaveLength(7);
  });

  it("the budget starts again on the next Budapest day", () => {
    // 22:00 UTC 2026-12-02 is 23:00 Budapest; the next day starts at 23:00 UTC.
    const lateDay = Date.parse("2026-12-02T10:00:00Z"); // 11:00 Budapest
    const events: LiveEvent[] = [];
    for (let k = 0; k < 8; k++) events.push(ev(id(k + 1), lateDay + k * HOUR, { urgency: "high" }));
    const nextDay = Date.parse("2026-12-02T23:00:00Z"); // 00:00 Budapest, 3 h after the 8th
    events.push(ev(id(20), nextDay + 4 * HOUR, { urgency: "high" }));
    const r = computeBudget(events, nextDay + 5 * HOUR);
    expect(r.interrupts.map((i) => i.id)).toContain(id(20));
  });

  it("a gap that spans midnight still holds a non-critical ask", () => {
    const beforeMidnight = Date.parse("2026-12-02T22:45:00Z"); // 23:45 Budapest
    const afterMidnight = Date.parse("2026-12-02T23:15:00Z"); // 00:15 Budapest, next day
    const r = computeBudget(
      [
        ev(id(1), beforeMidnight, { urgency: "high" }),
        ev(id(2), afterMidnight, { urgency: "high" }),
      ],
      afterMidnight
    );
    expect(r.interrupts.map((i) => i.id)).toEqual([id(1)]);
    expect(r.heldBackAt).toEqual([afterMidnight]);
  });

  it("of two asks at the same time the more urgent one gets the interruption", () => {
    const r = computeBudget(
      [ev("00000001", T0, { urgency: "high" }), ev("ffffffff", T0, { urgency: "critical" })],
      T0
    );
    expect(r.interrupts[0]?.id).toBe("ffffffff");
  });

  it("is independent of input order", () => {
    const events = [
      ev(id(1), T0, { urgency: "high" }),
      ev(id(2), T0 + 15 * MIN, { urgency: "high" }),
      ev(id(3), T0 + 2 * HOUR, { urgency: "critical" }),
      ev(id(1), T0 + 30 * MIN, { phase: "done" }),
    ];
    const a = computeBudget(events, T0 + 3 * HOUR);
    const b = computeBudget([...events].reverse(), T0 + 3 * HOUR);
    expect(b).toEqual(a);
  });
});

describe("toAgentEvent", () => {
  it("builds title and body only from the templates", () => {
    const a = toAgentEvent(ev("abcdef12", T0, { agent: 7, kind: "incident", urgency: "critical" }));
    expect(a.title).toBe("AGENT 7 RAISED AN INCIDENT");
    expect(a.body).toBe("INCIDENT");
    expect(a.agent).toBe("Agent 7");
    expect(a.dedupeKey).toBe("abcdef12");
    expect(a.deadline).toBe(T0 + 15 * MIN);
  });

  it("a done event has no deadline", () => {
    expect(toAgentEvent(ev("abcdef12", T0, { phase: "done" })).deadline).toBeNull();
  });
});
