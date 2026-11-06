# Design: seal (`packages/seal`)

## Overview

`packages/seal` binds a human decision to the exact action they saw. It is a **pure** library over
`node:crypto` only — no I/O, no storage, deterministic given its inputs. Storage of the "used" set lives with
the caller (the MCP app); the package threads it through so it stays pure and testable.

Two key systems exist in the product and must not be confused:
- **Owner's Ed25519 key** (tech.md) — the human's personal signing key, a higher layer, OUT OF SCOPE here.
- **Server HMAC key** — the per-deployment secret this package uses to bind actions. This spec instructs HMAC
  with a server key, so `packages/seal` is the server-seal layer. When the owner-signature layer is built it
  will wrap a seal, not replace it.

---

## Module layout

```
packages/seal/
  src/
    action.ts     SealableAction type + field list
    canonical.ts  canonicalise(action) → Uint8Array  (sorted keys, no whitespace)
    seal.ts       seal(action, serverKey, keyId) → Seal; shortCode(seal, n)
    verify.ts     verify(action, seal, serverKey, keyId, now, usedSet) → VerifyResult
    errors.ts     reason-code union
    index.ts      public re-exports
    test-support/
      arbitraries.ts  actionArb, keyArb — non-test module
  src/
    canonical.test.ts    canonical.prop.test.ts   (S2)
    seal.test.ts
    verify.test.ts       verify.prop.test.ts      (S1, S3, S4, S5)
  package.json
  tsconfig.json
  vitest.config.ts
```

No dependency on `@atlas/teletext`; the short code is a plain string the page layer renders.

---

## Data types

```ts
export interface SealableAction {
  readonly actionId: string;
  readonly kind: string;
  readonly amount: number | null;     // integer minor units
  readonly currency: string | null;   // ISO 4217
  readonly recipient: string | null;
  readonly pageVersion: number;       // integer
  readonly expiry: number;            // epoch ms
}

export interface Seal {
  readonly actionId: string;
  readonly pageVersion: number;
  readonly expiry: number;
  readonly mac: string;               // hex, full HMAC-SHA-256
  readonly keyId: string;             // opaque id of the server key used
}

export type SealReason =
  | "SEAL_EXPIRED" | "SEAL_ALREADY_USED" | "SEAL_WRONG_KEY" | "SEAL_FIELD_CHANGED";

export type VerifyResult =
  | { ok: true; actionId: string; usedAt: number; usedSet: ReadonlySet<string> }
  | { ok: false; reason: SealReason };
```

The server key is passed as a `Buffer`/`Uint8Array` plus an opaque `keyId` string. The key bytes are never put
into `Seal`, results, logs, or errors (REQ-CR-003).

---

## `canonical.ts` — canonical serialisation

`canonicalise(action: SealableAction): Uint8Array`

The bound field set is fixed and closed (REQ-SEAL-001): exactly `actionId, kind, amount, currency, recipient,
pageVersion, expiry`. Canonicalisation does **not** trust object key order:
1. Build an array of `[key, value]` pairs for the seven known keys only (extra keys on the input are ignored;
   missing keys are a validation error before sealing).
2. Sort pairs by key (lexicographic, ASCII).
3. Serialise as JSON with no whitespace. Numbers use `JSON.stringify`'s shortest exact form (all values are
   integers or null here, so there is no float ambiguity). `null` serialises as `null`.
4. Encode UTF-8 to bytes.

Because the key set is fixed and sorted, the output depends only on the field *values*, giving S2 (key-order
independence) by construction.

---

## `seal.ts` — sealing

```ts
export function seal(action, serverKey, keyId): Seal
export function shortCode(seal: Seal, n = 6): string   // first n hex chars, uppercase
```

`seal`:
1. `canonical = canonicalise(action)`.
2. `digest = createHash("sha256").update(canonical).digest()`.
3. `mac = createHmac("sha256", serverKey).update(digest).digest("hex")`.
4. Return `{ actionId, pageVersion, expiry, mac, keyId }`.

Hashing then HMAC (per tech.md "SHA-256 then HMAC") — the digest fixes the message length fed to HMAC and keeps
the two steps explicit.

`shortCode` is display-only: `seal.mac.slice(0, n).toUpperCase()`. The page shows e.g. `SEAL 4F9A2C`.

---

## `verify.ts` — verification

```ts
export function verify(
  action: SealableAction,
  presented: Seal,
  serverKey: Buffer,
  keyId: string,
  now: number,
  usedSet: ReadonlySet<string>
): VerifyResult;
```

Order of checks (REQ-VER-003 says expiry is reported first when both apply):
1. **Expiry:** if `now > action.expiry` (and/or `presented.expiry`) → `{ ok:false, reason:"SEAL_EXPIRED" }`.
2. **Replay:** if `usedSet.has(action.actionId)` → `{ ok:false, reason:"SEAL_ALREADY_USED" }`.
3. **Wrong key:** if `keyId !== presented.keyId` → `{ ok:false, reason:"SEAL_WRONG_KEY" }`. (The key id gives a
   precise reason; if a caller does not track key ids, a key mismatch instead surfaces at step 4 as a mac
   mismatch — documented so the reason set is honest about what is distinguishable.)
4. **Recompute + compare:** `expected = seal(action, serverKey, keyId).mac`; compare `expected` vs
   `presented.mac` with `timingSafeEqual` over equal-length `Buffer`s (hex strings are equal length for the
   same algorithm; unequal length → fail fast). Mismatch → `{ ok:false, reason:"SEAL_FIELD_CHANGED" }` (any
   changed bound field changes the mac).
5. Success → `{ ok:true, actionId, usedAt: now, usedSet: new Set(usedSet).add(actionId) }`.

The returned `usedSet` is a fresh set including this `actionId`; the caller persists it. Passing the returned set
back makes a second verify fail at step 2 → S3 (verifies exactly once).

`isBroken(action, presented, serverKey, keyId, now)` (REQ-REP-002): a boolean-free helper returning the
`SealReason` (or `null` for intact) **without** consuming the seal (no used-set), so the page layer can show
"seal broken — republished" when a field or version changed.

---

## Constant-time comparison (REQ-CR-002)

```ts
function macEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  if (ab.length !== bb.length) return false;   // length check is unavoidable
  return crypto.timingSafeEqual(ab, bb);
}
```

Compare the raw bytes, not the hex strings, so `timingSafeEqual` sees fixed-width buffers.

---

## Property-test strategy (S1–S5)

| Property | File | Check |
|---|---|---|
| S1 field change invalidates | verify.prop.test.ts | for each single-field mutation, verify fails `SEAL_FIELD_CHANGED` |
| S2 canonical key-order independent | canonical.prop.test.ts | shuffle insertion order → identical bytes and mac |
| S3 verifies exactly once | verify.prop.test.ts | first verify ok; second with returned used-set → `SEAL_ALREADY_USED` |
| S4 expiry | verify.prop.test.ts | any `now > expiry` → `SEAL_EXPIRED` |
| S5 wrong key | verify.prop.test.ts | seal with key A, verify with key B (different bytes) → fails (wrong-key or mac mismatch) |

`actionArb` generates integer amounts (or null), ISO-like currency strings, string recipients, integer
pageVersion, and a plausible expiry. `keyArb` generates distinct random 32-byte keys with distinct ids.

---

## Out of scope

- The owner's Ed25519 signature layer (a wrapper above this seal) — separate future spec.
- Persistence of the used-set — owned by the MCP app (SQLite/JSON), passed in and out here.
- Key rotation and key management — the package takes a key + id; rotation is a deployment concern.
