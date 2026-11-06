import { describe, expect, it } from "vitest";
import type { SealableAction } from "./action.js";
import { seal, shortCode } from "./seal.js";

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

describe("seal", () => {
  it("returns actionId, pageVersion, expiry, a 64-hex mac and the keyId", () => {
    const s = seal(action, keyA, "server-A");
    expect(s.actionId).toBe("a1");
    expect(s.pageVersion).toBe(1);
    expect(s.expiry).toBe(2_000_000_000_000);
    expect(s.keyId).toBe("server-A");
    expect(s.mac).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is deterministic for the same action and key", () => {
    expect(seal(action, keyA, "server-A").mac).toBe(seal(action, keyA, "server-A").mac);
  });

  it("produces a different mac under a different key", () => {
    expect(seal(action, keyA, "server-A").mac).not.toBe(seal(action, keyB, "server-B").mac);
  });

  it("never exposes the key bytes in the seal", () => {
    const s = seal(action, keyA, "server-A");
    expect(JSON.stringify(s)).not.toContain("1,1,1");
    expect(Object.values(s)).not.toContain(keyA);
  });
});

describe("shortCode", () => {
  it("defaults to the first 6 uppercase hex chars of the mac", () => {
    const s = seal(action, keyA, "server-A");
    expect(shortCode(s)).toBe(s.mac.slice(0, 6).toUpperCase());
    expect(shortCode(s)).toMatch(/^[0-9A-F]{6}$/);
  });

  it("honours a custom length", () => {
    const s = seal(action, keyA, "server-A");
    expect(shortCode(s, 8)).toBe(s.mac.slice(0, 8).toUpperCase());
  });
});
