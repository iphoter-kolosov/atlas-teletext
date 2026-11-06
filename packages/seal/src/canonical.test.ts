import { describe, expect, it } from "vitest";
import type { SealableAction } from "./action.js";
import { canonicalise } from "./canonical.js";

const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const base: SealableAction = {
  actionId: "a1",
  kind: "money",
  amount: 12000,
  currency: "EUR",
  recipient: "ACME Ltd",
  pageVersion: 3,
  expiry: 1_700_000_000_000,
};

describe("canonicalise", () => {
  it("is independent of key insertion order", () => {
    // Build an action with a different key insertion order but identical values.
    const reordered: SealableAction = {
      expiry: base.expiry,
      recipient: base.recipient,
      pageVersion: base.pageVersion,
      currency: base.currency,
      amount: base.amount,
      kind: base.kind,
      actionId: base.actionId,
    };
    expect(canonicalise(reordered)).toEqual(canonicalise(base));
  });

  it("serialises null fields as null and integers exactly", () => {
    const action: SealableAction = {
      actionId: "x",
      kind: "decision",
      amount: null,
      currency: null,
      recipient: null,
      pageVersion: 0,
      expiry: 1234567890,
    };
    const s = decode(canonicalise(action));
    expect(s).toContain('"amount":null');
    expect(s).toContain('"currency":null');
    expect(s).toContain('"recipient":null');
    expect(s).toContain('"expiry":1234567890');
  });

  it("emits no whitespace and keys in sorted order", () => {
    const s = decode(canonicalise(base));
    // No *insignificant* whitespace: none adjacent to JSON structural characters
    // (`{ } [ ] , :`). Whitespace inside string values (e.g. "ACME Ltd") is data
    // and must be preserved, so a blanket /\s/ check would be wrong here.
    expect(s).not.toMatch(/[{}[\],:]\s|\s[{}[\],:]/);
    expect(s).toBe(
      '{"actionId":"a1","amount":12000,"currency":"EUR","expiry":1700000000000,"kind":"money","pageVersion":3,"recipient":"ACME Ltd"}',
    );
  });
});
