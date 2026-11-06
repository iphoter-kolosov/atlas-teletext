import { describe, expect, it } from "vitest";
import type { AgentEvent } from "./event.js";
import { mergeByDedupeKey } from "./merge.js";

function ev(over: Partial<AgentEvent>): AgentEvent {
  return {
    id: "e1",
    agent: "a",
    kind: "money",
    title: "t",
    body: "b",
    urgency: "normal",
    deadline: null,
    dedupeKey: "k",
    receivedAt: 1000,
    ...over,
  };
}

describe("mergeByDedupeKey", () => {
  it("merges two events with the same key: count, newest title/body, highest urgency, earliest deadline", () => {
    const a = ev({ id: "a", title: "old", body: "oldbody", urgency: "low", deadline: 5000, receivedAt: 1000 });
    const b = ev({ id: "b", title: "new", body: "newbody", urgency: "high", deadline: 3000, receivedAt: 2000 });
    const [m] = mergeByDedupeKey([a, b]);
    expect(m).toBeDefined();
    if (!m) return;
    expect(m.count).toBe(2);
    expect(m.title).toBe("new");
    expect(m.body).toBe("newbody");
    expect(m.urgency).toBe("high");
    expect(m.deadline).toBe(3000);
    expect(m.sourceIds).toEqual(["a", "b"]);
  });

  it("keeps sourceIds sorted ascending", () => {
    const [m] = mergeByDedupeKey([ev({ id: "z" }), ev({ id: "a" }), ev({ id: "m" })]);
    expect(m?.sourceIds).toEqual(["a", "m", "z"]);
  });

  it("does not merge events with different keys", () => {
    const merged = mergeByDedupeKey([ev({ id: "a", dedupeKey: "k1" }), ev({ id: "b", dedupeKey: "k2" })]);
    expect(merged).toHaveLength(2);
  });

  it("takes the decision from the newest event that has one", () => {
    const a = ev({
      id: "a",
      receivedAt: 1000,
      decision: { actionId: "old", prompt: "p", options: [{ key: "red", label: "r" }] },
    });
    const b = ev({
      id: "b",
      receivedAt: 2000,
      decision: { actionId: "new", prompt: "p", options: [{ key: "green", label: "g" }] },
    });
    const c = ev({ id: "c", receivedAt: 3000 }); // newest overall but no decision
    const [m] = mergeByDedupeKey([a, b, c]);
    expect(m?.decision?.actionId).toBe("new");
  });
});
