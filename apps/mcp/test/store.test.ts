import { describe, expect, it } from "vitest";
import { Store } from "../src/store.js";

describe("Store", () => {
  it("scopes pages by channel: another channel cannot read them", () => {
    const store = new Store(":memory:");
    store.ensureChannel("c1", "anon", 0);
    store.ensureChannel("c2", "anon", 0);
    store.putPage({ channelId: "c1", num: "200", subpage: 0, tti: "PN,20000\n", expiry: null });
    expect(store.getPageSubpages("c1", "200")).toHaveLength(1);
    expect(store.getPageSubpages("c2", "200")).toHaveLength(0);
    store.close();
  });

  it("records a decision; the used-seal insert is atomic (second insert fails)", () => {
    const store = new Store(":memory:");
    store.ensureChannel("c1", "main", 0);
    store.putAction({
      channelId: "c1",
      actionId: "a1",
      kind: "money",
      amount: 1,
      currency: "EUR",
      recipient: "x",
      pageVersion: 1,
      expiry: 10,
      mac: "ff",
      keyId: "main",
      state: "pending",
      chosenKey: null,
      decidedAt: null,
    });
    expect(store.markSealUsed("c1", "a1", 5)).toBe(true);
    expect(store.markSealUsed("c1", "a1", 6)).toBe(false); // already used
    store.recordDecision("c1", "a1", "red", 5);
    const a = store.getAction("c1", "a1");
    expect(a?.state).toBe("decided");
    expect(a?.chosenKey).toBe("red");
    store.close();
  });

  it("sweeps pages past their expiry", () => {
    const store = new Store(":memory:");
    store.ensureChannel("c1", "anon", 0);
    store.putPage({ channelId: "c1", num: "200", subpage: 0, tti: "x", expiry: 100 });
    store.putPage({ channelId: "c1", num: "300", subpage: 0, tti: "x", expiry: null });
    const removed = store.sweepExpiredPages(200);
    expect(removed).toBe(1);
    expect(store.getPageSubpages("c1", "200")).toHaveLength(0);
    expect(store.getPageSubpages("c1", "300")).toHaveLength(1);
    store.close();
  });
});
