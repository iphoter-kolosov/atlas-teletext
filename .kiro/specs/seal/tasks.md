# Tasks: seal

Package: `packages/seal`. `node:crypto` only. Each task ≤ 1 hour, test-first. All start unchecked — the
architect reviews this spec before any implementation.

---

## [ ] T-SETUP-01 — Scaffold `packages/seal`

- `package.json` (name `@atlas/seal`, `"type":"module"`, `"exports":"./src/index.ts"`, no runtime deps; devDeps
  vitest + fast-check matching the teletext package).
- `tsconfig.json` (strict, ESM, Node 22), `vitest.config.ts`.
- Empty `src/index.ts`, `src/errors.ts`, `src/action.ts`.
- Confirm `pnpm --filter @atlas/seal test` runs (zero tests acceptable).

**Depends on:** nothing.

---

## [ ] T-ACT-01 — `SealableAction` type and the fixed field set

Define `SealableAction` and a `BOUND_FIELDS` constant listing exactly the seven keys.
Unit test: `BOUND_FIELDS` has the seven keys and no others.

**Depends on:** T-SETUP-01

---

## [ ] T-CAN-01 — `canonicalise`

Write `canonical.test.ts` first:
- Two actions with the same values but different key insertion order produce identical bytes.
- `null` fields serialise as `null`; integer amount serialises exactly.
- Output has no whitespace and keys are in sorted order.

Implement `canonicalise(action): Uint8Array`.

**Depends on:** T-ACT-01

---

## [ ] T-CAN-PROP-01 — Canonical property S2

Write `canonical.prop.test.ts` (+ `test-support/arbitraries.ts` with `actionArb`):
- S2: for any action and any permutation of insertion order, canonical bytes (and the resulting mac) are equal.

**Depends on:** T-CAN-01

---

## [ ] T-SEAL-01 — `seal` and `shortCode`

Write `seal.test.ts` first:
- `seal(action, key, keyId)` returns `{ actionId, pageVersion, expiry, mac(hex 64), keyId }`.
- Same action + key → same mac (deterministic). Different key → different mac.
- `shortCode(seal)` default length 6, uppercase hex, prefix of the mac.

Implement `seal` (SHA-256 then HMAC-SHA-256) and `shortCode`.

**Depends on:** T-CAN-01

---

## [ ] T-VER-01 — `verify` happy path and failure reasons

Write `verify.test.ts` first:
- Valid, unexpired, right key, unused → `ok:true`, returns used-set containing `actionId`.
- `now > expiry` → `SEAL_EXPIRED` (checked first).
- `usedSet` already has `actionId` → `SEAL_ALREADY_USED`.
- Mutated field → `SEAL_FIELD_CHANGED`.
- Different key bytes → fails (wrong-key when keyId differs, else mac mismatch).
- Constant-time compare on equal-length buffers; unequal length fails without throwing.

Implement `verify` and the `macEqual` constant-time helper.

**Depends on:** T-SEAL-01

---

## [ ] T-VER-02 — `isBroken` (re-publish detection)

Write tests:
- Intact seal → `null`.
- Any changed bound field or bumped `pageVersion` → the matching `SealReason`, without consuming the seal
  (used-set untouched).

Implement `isBroken`.

**Depends on:** T-VER-01

---

## [ ] T-VER-PROP-01 — Properties S1, S3, S4, S5

Write `verify.prop.test.ts` (+ `keyArb`):
- S1: every single-field mutation → `SEAL_FIELD_CHANGED`.
- S3: first verify ok; second with the returned used-set → `SEAL_ALREADY_USED`.
- S4: any `now > expiry` → `SEAL_EXPIRED`.
- S5: seal with key A, verify with distinct key B → fails.

**Depends on:** T-VER-02

---

## [ ] T-IDX-01 — Public exports

Export from `src/index.ts`: `SealableAction`, `Seal`, `SealReason`, `VerifyResult`, `canonicalise`, `seal`,
`shortCode`, `verify`, `isBroken`, `BOUND_FIELDS`.
Confirm `pnpm --filter @atlas/seal build`, `test --run`, and `tsc --noEmit` all pass.

**Depends on:** all prior.

---

## Dependency summary

```
T-SETUP-01
└── T-ACT-01
    └── T-CAN-01
        ├── T-CAN-PROP-01 (S2)
        └── T-SEAL-01
            └── T-VER-01
                └── T-VER-02
                    └── T-VER-PROP-01 (S1, S3, S4, S5)
T-IDX-01 ← all
```
