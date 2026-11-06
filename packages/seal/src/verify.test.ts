import { describe, expect, it } from "vitest";
import type { SealableAction } from "./action.js";
import { seal } from "./seal.js";
import { isBroken, macEqual, verify } from "./verify.js";

const action: SealableAction = {
  actionId: "a1",
  kind: "money",
  amount: 12000,
  currency: "EUR",
  recipient: "ACME Ltd",
  pageVersion: 1,
  expiry: 2_000_000_000_000,
};

const keyA = new Uint8Array(32).fill(1);
const keyB = new Uint8Array(32).fill(2);
const NOW = 1_000_000_000_000;
const EMPTY: ReadonlySet<string> = new Set();

describe("verify", () => {
  it("accepts a valid, unexpired, right-key, unused seal and returns the used-set", () => {
    const s = seal(action, keyA, "server-A");
    const r = verify(action, s, keyA, "server-A", NOW, EMPTY);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.actionId).toBe("a1");
      expect(r.usedAt).toBe(NOW);
      expect(r.usedSet.has("a1")).toBe(true);
    }
  });

  it("reports SEAL_EXPIRED first when expired", () => {
    const s = seal(action, keyA, "server-A");
    const r = verify(action, s, keyA, "server-A", action.expiry + 1, EMPTY);
    expect(r).toEqual({ ok: false, reason: "SEAL_EXPIRED" });
  });

  it("reports SEAL_ALREADY_USED when the actionId is already in the used-set", () => {
    const s = seal(action, keyA, "server-A");
    const r = verify(action, s, keyA, "server-A", NOW, new Set(["a1"]));
    expect(r).toEqual({ ok: false, reason: "SEAL_ALREADY_USED" });
  });

  it("reports SEAL_FIELD_CHANGED when a bound field is mutated", () => {
    const s = seal(action, keyA, "server-A");
    const mutated: SealableAction = { ...action, amount: 99999 };
    const r = verify(mutated, s, keyA, "server-A", NOW, EMPTY);
    expect(r).toEqual({ ok: false, reason: "SEAL_FIELD_CHANGED" });
  });

  it("reports SEAL_WRONG_KEY when the keyId differs", () => {
    const s = seal(action, keyA, "server-A");
    const r = verify(action, s, keyB, "server-B", NOW, EMPTY);
    expect(r).toEqual({ ok: false, reason: "SEAL_WRONG_KEY" });
  });

  it("fails as a field change when key bytes differ but keyId matches", () => {
    const s = seal(action, keyA, "server-A");
    const r = verify(action, s, keyB, "server-A", NOW, EMPTY);
    expect(r).toEqual({ ok: false, reason: "SEAL_FIELD_CHANGED" });
  });
});

describe("macEqual", () => {
  it("is true for equal hex strings", () => {
    expect(macEqual("abcd", "abcd")).toBe(true);
  });
  it("is false for unequal length without throwing", () => {
    expect(macEqual("ab", "abcd")).toBe(false);
  });
  it("is false for equal length but different content", () => {
    expect(macEqual("abcd", "abce")).toBe(false);
  });
});

describe("isBroken", () => {
  it("returns null for an intact seal", () => {
    const s = seal(action, keyA, "server-A");
    expect(isBroken(action, s, keyA, "server-A", NOW)).toBeNull();
  });

  it("returns SEAL_FIELD_CHANGED for a changed bound field, without consuming the seal", () => {
    const s = seal(action, keyA, "server-A");
    const mutated: SealableAction = { ...action, recipient: "someone-else" };
    expect(isBroken(mutated, s, keyA, "server-A", NOW)).toBe("SEAL_FIELD_CHANGED");
    // Still verifiable against the original action (no used-set side effect).
    expect(verify(action, s, keyA, "server-A", NOW, EMPTY).ok).toBe(true);
  });

  it("returns SEAL_FIELD_CHANGED for a bumped pageVersion", () => {
    const s = seal(action, keyA, "server-A");
    const bumped: SealableAction = { ...action, pageVersion: 2 };
    expect(isBroken(bumped, s, keyA, "server-A", NOW)).toBe("SEAL_FIELD_CHANGED");
  });
});
