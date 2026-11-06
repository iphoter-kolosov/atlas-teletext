/**
 * fast-check arbitraries for seal property tests. Non-test module so each
 * property suite imports a single shared definition (lesson from teletext-format).
 */

import { randomBytes } from "node:crypto";
import fc from "fast-check";
import type { SealableAction } from "../action.js";

/** Plausible ISO 4217-shaped currency, or null. */
const currencyArb: fc.Arbitrary<string | null> = fc.option(
  fc
    .tuple(
      fc.constantFrom(..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("")),
      fc.constantFrom(..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("")),
      fc.constantFrom(..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("")),
    )
    .map((cs) => cs.join("")),
  { nil: null },
);

/** A SealableAction with integer amount (or null) and a plausible expiry. */
export const actionArb: fc.Arbitrary<SealableAction> = fc.record({
  actionId: fc.string({ minLength: 1, maxLength: 24 }),
  kind: fc.constantFrom("money", "decision", "overnight", "people", "shop", "system"),
  amount: fc.option(fc.integer({ min: 0, max: 100_000_000 }), { nil: null }),
  currency: currencyArb,
  recipient: fc.option(fc.string({ maxLength: 32 }), { nil: null }),
  pageVersion: fc.integer({ min: 0, max: 1000 }),
  expiry: fc.integer({ min: 1, max: 4_000_000_000_000 }),
});

export interface KeyWithId {
  readonly key: Uint8Array;
  readonly keyId: string;
}

/** A random 32-byte server key with a distinct opaque id. */
export const keyArb: fc.Arbitrary<KeyWithId> = fc
  .integer({ min: 0, max: 2 ** 31 - 1 })
  .map((seed) => ({
    key: new Uint8Array(randomBytes(32)),
    keyId: `key-${seed.toString(16)}`,
  }));
