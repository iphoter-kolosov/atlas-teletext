import { describe, expect, it } from "vitest";
import { pressDecisionKey, readDecision, requestDecision } from "../src/engine.js";
import { mainCtx, freshEngine } from "./helpers.js";

describe("seal dies on change (REQ-TEST-003)", () => {
  it("mutating the amount breaks the seal; read → broken; a key press → SEAL_FIELD_CHANGED, nothing recorded", () => {
    const engine = freshEngine();
    requestDecision(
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
        options: [{ key: "red", label: "Sign" }],
      },
      mainCtx(1000),
    );

    // Agent changes the amount after publishing (without re-sealing).
    engine.store.setActionAmount("main", "pay-1", 99999);

    const read = readDecision(engine, "pay-1", mainCtx(1001));
    expect(read.state).toBe("broken");
    if (read.state === "broken") expect(read.reason).toBe("SEAL_FIELD_CHANGED");

    const press = pressDecisionKey(engine, "pay-1", "red", mainCtx(1001));
    expect(press.status).toBe(400);
    expect(press.body.reason).toBe("SEAL_FIELD_CHANGED");
    // Nothing recorded.
    expect(engine.store.isSealUsed("main", "pay-1")).toBe(false);
    expect(engine.store.getAction("main", "pay-1")?.state).toBe("pending");
  });
});
