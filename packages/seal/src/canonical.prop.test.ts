import { createHash, createHmac } from "node:crypto";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { SealableAction } from "./action.js";
import { canonicalise } from "./canonical.js";
import { actionArb } from "./test-support/arbitraries.js";

const KEY = new Uint8Array(32).fill(7);

function mac(action: SealableAction): string {
  const digest = createHash("sha256").update(canonicalise(action)).digest();
  return createHmac("sha256", KEY).update(digest).digest("hex");
}

/** Rebuild an action object with its keys shuffled into `order`. */
function reorder(action: SealableAction, order: readonly (keyof SealableAction)[]): SealableAction {
  const out: Record<string, unknown> = {};
  for (const k of order) out[k] = action[k];
  return out as unknown as SealableAction;
}

describe("S2 canonical form is key-order independent", () => {
  it("canonical bytes and mac are equal under any key permutation", () => {
    const keys: (keyof SealableAction)[] = [
      "actionId",
      "kind",
      "amount",
      "currency",
      "recipient",
      "pageVersion",
      "expiry",
    ];
    fc.assert(
      fc.property(actionArb, fc.shuffledSubarray(keys, { minLength: keys.length }), (action, order) => {
        const re = reorder(action, order);
        expect(canonicalise(re)).toEqual(canonicalise(action));
        expect(mac(re)).toBe(mac(action));
      }),
    );
  });
});
