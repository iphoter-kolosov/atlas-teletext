import { describe, expect, it } from "vitest";
import type { LiveEvent } from "./contract.js";
import { buildLiveView, situationOf } from "./view.js";

const MIN = 60_000;
const HOUR = 3_600_000;
/** 2026-12-02 12:00 Budapest. */
const NOON = Date.parse("2026-12-02T11:00:00Z");
const id = (n: number): string => n.toString(16).padStart(8, "0");

function ev(n: number, at: number, over: Partial<LiveEvent> = {}): LiveEvent {
  return { id: id(n), agent: 3, kind: "signature", phase: "asked", urgency: "normal", at, ...over };
}

function view(events: LiveEvent[], now = NOON, onAir = true) {
  return buildLiveView({ events, onAir, accepted: events.length, rejected: 0, now });
}

describe("buildLiveView", () => {
  it("the board holds the last 6 events, newest first", () => {
    const events = Array.from({ length: 9 }, (_, k) => ev(k + 1, NOON - (9 - k) * 15 * MIN));
    const v = view(events);
    expect(v.board).toHaveLength(6);
    expect(v.board[0]?.id).toBe(id(9));
    expect(v.board[5]?.id).toBe(id(4));
  });

  it("counts per kind and phase for today only", () => {
    const yesterday = NOON - 20 * HOUR;
    const v = view([
      ev(1, NOON - HOUR, { kind: "deploy" }),
      ev(2, NOON - HOUR, { kind: "deploy", phase: "done" }),
      ev(3, NOON - HOUR, { kind: "job" }),
      ev(4, yesterday, { kind: "job" }),
    ]);
    expect(v.today.asked.deploy).toBe(1);
    expect(v.today.done.deploy).toBe(1);
    expect(v.today.asked.job).toBe(1);
    expect(v.today.asked.signature).toBe(0);
  });

  it("buckets today's events by Budapest hour", () => {
    const v = view([
      ev(1, Date.parse("2026-12-02T08:15:00Z")),
      ev(2, Date.parse("2026-12-02T08:30:00Z")),
    ]);
    expect(v.today.hourly[9]).toBe(2);
    expect(v.today.hourly.reduce((a, b) => a + b, 0)).toBe(2);
  });

  it("counts interruptions today and held back", () => {
    const v = view([
      ev(1, NOON - 3 * HOUR, { urgency: "high" }),
      ev(2, NOON - 3 * HOUR + 15 * MIN, { urgency: "high" }),
    ]);
    expect(v.interruptionsToday).toBe(1);
    expect(v.today.heldBack).toBe(1);
    expect(v.budget).toBe(6);
  });

  it("an ask resolved by a done leaves the open list", () => {
    const v = view([ev(1, NOON - HOUR), ev(1, NOON - 30 * MIN, { phase: "done" })]);
    expect(v.open).toHaveLength(0);
  });

  it("counts overdue asks", () => {
    const v = view([ev(1, NOON - 2 * HOUR, { urgency: "high" })]);
    expect(v.overdue).toBe(1);
  });
});

describe("situationOf priority", () => {
  const day = NOON;
  const night = Date.parse("2026-12-02T22:00:00Z"); // 23:00 Budapest

  it("off air wins over everything", () => {
    expect(situationOf(false, true, 9, 5, day)).toBe("offAir");
  });
  it("critical open beats spent budget and waiting", () => {
    expect(situationOf(true, true, 9, 5, day)).toBe("critical");
  });
  it("spent budget beats waiting", () => {
    expect(situationOf(true, false, 6, 5, day)).toBe("budgetSpent");
  });
  it("one and many waiting", () => {
    expect(situationOf(true, false, 0, 1, day)).toBe("waitingOne");
    expect(situationOf(true, false, 0, 3, day)).toBe("waitingMany");
  });
  it("night only when nothing else applies", () => {
    expect(situationOf(true, false, 0, 0, night)).toBe("night");
    expect(situationOf(true, false, 0, 2, night)).toBe("waitingMany");
  });
  it("quiet by day", () => {
    expect(situationOf(true, false, 0, 0, day)).toBe("quiet");
  });
});
