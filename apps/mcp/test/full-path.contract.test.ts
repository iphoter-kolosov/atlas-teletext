import { describe, expect, it } from "vitest";
import { pressDecisionKey, readDecision, requestDecision } from "../src/engine.js";
import { mainCtx, freshEngine } from "./helpers.js";

describe("full path: publish decision → press key → read (REQ-TEST-002)", () => {
  it("records the decision and reports it decided with the chosen key", () => {
    const engine = freshEngine();
    const pub = requestDecision(
      engine,
      {
        actionId: "pay-1",
        kind: "money",
        amount: 12000,
        currency: "EUR",
        recipient: "ACME Ltd",
        pageVersion: 1,
        expiry: 2_000_000_000_000,
        prompt: "Sign payment",
        options: [
          { key: "red", label: "Sign" },
          { key: "green", label: "Later" },
        ],
      },
      mainCtx(1000),
    );
    expect(pub.ok).toBe(true);

    const press = pressDecisionKey(engine, "pay-1", "red", mainCtx(1001));
    expect(press.status).toBe(200);

    const state = readDecision(engine, "pay-1", mainCtx(1002));
    expect(state.state).toBe("decided");
    if (state.state === "decided") expect(state.key).toBe("red");
  });
});
