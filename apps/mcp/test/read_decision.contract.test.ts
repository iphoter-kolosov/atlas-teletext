import { describe, expect, it } from "vitest";
import { pressDecisionKey, readDecision, requestDecision } from "../src/engine.js";
import { mainCtx, freshEngine } from "./helpers.js";

const action = {
  actionId: "pay-1",
  kind: "money",
  amount: 12000,
  currency: "EUR",
  recipient: "ACME Ltd",
  pageVersion: 1,
  expiry: 2_000_000_000_000,
  prompt: "Sign payment",
  options: [{ key: "red", label: "Sign" }],
};

describe("read_decision — each state is named, never a bare boolean", () => {
  it("unknown for an unseen actionId", () => {
    const engine = freshEngine();
    expect(readDecision(engine, "nope", mainCtx(1)).state).toBe("unknown");
  });

  it("pending after request_decision", () => {
    const engine = freshEngine();
    requestDecision(engine, action, mainCtx(1000));
    expect(readDecision(engine, "pay-1", mainCtx(1000)).state).toBe("pending");
  });

  it("decided after a key press", () => {
    const engine = freshEngine();
    requestDecision(engine, action, mainCtx(1000));
    pressDecisionKey(engine, "pay-1", "red", mainCtx(1001));
    const d = readDecision(engine, "pay-1", mainCtx(1002));
    expect(d.state).toBe("decided");
    if (d.state === "decided") expect(d.key).toBe("red");
  });

  it("expired after the expiry time", () => {
    const engine = freshEngine();
    requestDecision(engine, { ...action, expiry: 2000 }, mainCtx(1000));
    expect(readDecision(engine, "pay-1", mainCtx(3000)).state).toBe("expired");
  });

  it("broken after a bound field is mutated", () => {
    const engine = freshEngine();
    requestDecision(engine, action, mainCtx(1000));
    // Mutate the stored action's amount to simulate a re-publish without re-seal.
    engine.store.setActionAmount("main", "pay-1", 99999);
    const d = readDecision(engine, "pay-1", mainCtx(1000));
    expect(d.state).toBe("broken");
    if (d.state === "broken") expect(d.reason).toBe("SEAL_FIELD_CHANGED");
  });
});
