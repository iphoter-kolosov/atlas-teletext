import { describe, expect, it } from "vitest";
import type { MergedEvent } from "./merge.js";
import { orderQueue } from "./order.js";

function m(over: Partial<MergedEvent>): MergedEvent {
  return {
    dedupeKey: "k",
    count: 1,
    kind: "money",
    title: "t",
    body: "b",
    urgency: "normal",
    deadline: null,
    receivedAt: 1000,
    sourceIds: ["k"],
    ...over,
  };
}

describe("orderQueue", () => {
  it("sorts earlier deadline first, null deadline last", () => {
    const out = orderQueue([
      m({ dedupeKey: "late", deadline: 5000 }),
      m({ dedupeKey: "none", deadline: null }),
      m({ dedupeKey: "early", deadline: 1000 }),
    ]);
    expect(out.map((x) => x.dedupeKey)).toEqual(["early", "late", "none"]);
  });

  it("breaks equal deadline by higher urgency first", () => {
    const out = orderQueue([
      m({ dedupeKey: "lo", deadline: 1000, urgency: "low" }),
      m({ dedupeKey: "hi", deadline: 1000, urgency: "critical" }),
    ]);
    expect(out.map((x) => x.dedupeKey)).toEqual(["hi", "lo"]);
  });

  it("breaks equal deadline+urgency by earlier receivedAt", () => {
    const out = orderQueue([
      m({ dedupeKey: "b", deadline: 1000, urgency: "high", receivedAt: 2000 }),
      m({ dedupeKey: "a", deadline: 1000, urgency: "high", receivedAt: 1000 }),
    ]);
    expect(out.map((x) => x.dedupeKey)).toEqual(["a", "b"]);
  });

  it("final tiebreak by dedupeKey ascending", () => {
    const out = orderQueue([
      m({ dedupeKey: "zzz", deadline: 1000, urgency: "high", receivedAt: 1000 }),
      m({ dedupeKey: "aaa", deadline: 1000, urgency: "high", receivedAt: 1000 }),
    ]);
    expect(out.map((x) => x.dedupeKey)).toEqual(["aaa", "zzz"]);
  });
});
