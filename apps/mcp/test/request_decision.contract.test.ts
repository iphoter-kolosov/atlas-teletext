import { describe, expect, it } from "vitest";
import { readDecision, requestDecision } from "../src/engine.js";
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
  options: [
    { key: "red", label: "Sign" },
    { key: "green", label: "Later" },
  ],
};

describe("request_decision", () => {
  it("seals, lays out on a 1xx page, stores pending, returns { num, sealCode }", () => {
    const engine = freshEngine();
    const r = requestDecision(engine, action, mainCtx(1000));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.num.startsWith("1")).toBe(true);
      expect(r.value.sealCode).toMatch(/^[0-9A-F]{6}$/);
    }
    expect(readDecision(engine, "pay-1", mainCtx(1000)).state).toBe("pending");
  });

  it("rejects more than 4 options", () => {
    const engine = freshEngine();
    const r = requestDecision(
      engine,
      {
        ...action,
        options: [
          { key: "red", label: "a" },
          { key: "green", label: "b" },
          { key: "yellow", label: "c" },
          { key: "cyan", label: "d" },
          { key: "red", label: "e" },
        ],
      },
      mainCtx(1000),
    );
    expect(r.ok).toBe(false);
  });

  it("rejects duplicate colour keys", () => {
    const engine = freshEngine();
    const r = requestDecision(
      engine,
      {
        ...action,
        options: [
          { key: "red", label: "a" },
          { key: "red", label: "b" },
        ],
      },
      mainCtx(1000),
    );
    expect(r.ok).toBe(false);
  });
});
