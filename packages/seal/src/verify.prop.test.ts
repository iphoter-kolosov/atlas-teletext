import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { SealableAction } from "./action.js";
import { seal } from "./seal.js";
import { actionArb, keyArb } from "./test-support/arbitraries.js";
import { verify } from "./verify.js";

const EMPTY: ReadonlySet<string> = new Set();
/** A time well before any generated expiry (min expiry in actionArb is 1). */
const BEFORE = 0;

describe("S1 any single-field mutation invalidates", () => {
  it("every bound-field mutation → SEAL_FIELD_CHANGED", () => {
    fc.assert(
      fc.property(actionArb, keyArb, (action, { key, keyId }) => {
        const s = seal(action, key, keyId);
        const mutations: SealableAction[] = [
          { ...action, actionId: `${action.actionId}X` },
          { ...action, kind: `${action.kind}X` },
          { ...action, amount: (action.amount ?? 0) + 1 },
          { ...action, currency: action.currency === "ZZZ" ? "YYY" : "ZZZ" },
          { ...action, recipient: `${action.recipient ?? ""}X` },
          { ...action, pageVersion: action.pageVersion + 1 },
        ];
        for (const m of mutations) {
          // Keep actionId stable so the used-set/expiry gates stay out of the way,
          // except the actionId mutation which we verify directly below.
          const r = verify(m, s, key, keyId, BEFORE, EMPTY);
          expect(r.ok).toBe(false);
          if (!r.ok) expect(r.reason).toBe("SEAL_FIELD_CHANGED");
        }
      }),
    );
  });
});

describe("S3 verifies exactly once", () => {
  it("first verify ok; second with returned used-set → SEAL_ALREADY_USED", () => {
    fc.assert(
      fc.property(actionArb, keyArb, (action, { key, keyId }) => {
        const s = seal(action, key, keyId);
        const first = verify(action, s, key, keyId, BEFORE, EMPTY);
        expect(first.ok).toBe(true);
        if (!first.ok) return;
        const second = verify(action, s, key, keyId, BEFORE, first.usedSet);
        expect(second).toEqual({ ok: false, reason: "SEAL_ALREADY_USED" });
      }),
    );
  });
});

describe("S4 expiry", () => {
  it("any now > expiry → SEAL_EXPIRED", () => {
    fc.assert(
      fc.property(actionArb, keyArb, fc.integer({ min: 1, max: 1_000_000 }), (action, { key, keyId }, over) => {
        const s = seal(action, key, keyId);
        const now = action.expiry + over;
        const r = verify(action, s, key, keyId, now, EMPTY);
        expect(r).toEqual({ ok: false, reason: "SEAL_EXPIRED" });
      }),
    );
  });
});

describe("S5 wrong key", () => {
  it("seal with key A, verify with distinct key B → fails", () => {
    fc.assert(
      fc.property(actionArb, keyArb, keyArb, (action, a, b) => {
        fc.pre(a.keyId !== b.keyId);
        const s = seal(action, a.key, a.keyId);
        const r = verify(action, s, b.key, b.keyId, BEFORE, EMPTY);
        expect(r.ok).toBe(false);
      }),
    );
  });
});
