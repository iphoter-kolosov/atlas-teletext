# Requirements: seal

Package: `packages/seal` — the "seal". Pure TypeScript, `node:crypto` only, no other runtime dependencies,
no I/O. Deterministic given its inputs.

Purpose (see `product.md` core mechanic 2): a human decision is bound to the **exact action** they saw. If an
agent changes any part of the action after the human pressed a colour key, the seal breaks and the page shows
it. The human signs what they see, nothing else.

Crypto note from `.kiro/steering/tech.md`: canonical JSON (sorted keys, no whitespace) → SHA-256 → signature.
The tech steering mentions Ed25519 for the owner's key; for the **server-side seal** in this package we bind
with **HMAC-SHA-256 using a server key**, per the explicit instruction for this spec. Verification uses a
constant-time comparison. (The owner's Ed25519 key is a separate, higher layer and is out of scope here; this
is recorded in design.md so the two key systems are not confused.)

---

## 1. The sealed action

### REQ-SEAL-001
WHEN an action is sealed, THE SYSTEM SHALL bind these fields and only these: `actionId` (string), `kind`
(string), `amount` (integer minor units, or `null` when not monetary), `currency` (ISO 4217 string, or `null`),
`recipient` (string, or `null`), `pageVersion` (integer), and `expiry` (epoch ms). These are the fields the
human sees on the page.

### REQ-SEAL-002
WHEN an action is serialised for sealing, THE SYSTEM SHALL produce a **canonical** byte string: JSON with keys
sorted lexicographically, no insignificant whitespace, numbers in their shortest exact form, and a fixed
encoding for `null`. The canonical form SHALL NOT depend on the order the fields were supplied.

### REQ-SEAL-003
WHEN an action is sealed, THE SYSTEM SHALL compute `digest = SHA-256(canonical)` then
`mac = HMAC-SHA-256(serverKey, digest)` and return a **seal** = `{ actionId, pageVersion, expiry, mac }`.

### REQ-SEAL-004
WHEN a seal is shown on a page, THE SYSTEM SHALL derive a **short seal code** from the mac (the first N hex
characters, N configurable, default 6, uppercase) so a human can read it off the screen. The short code is for
display only; verification always uses the full mac.

---

## 2. Verification

### REQ-VER-001
WHEN a seal is verified against an action, a server key, and the current time `now`, THE SYSTEM SHALL recompute
the mac from the action and compare it to the seal's mac using a **constant-time** comparison.

### REQ-VER-002
IF any bound field of the action differs from what was sealed, THEN verification SHALL fail with reason
`SEAL_FIELD_CHANGED` (the recomputed mac will not match).

### REQ-VER-003
IF `now > expiry`, THEN verification SHALL fail with reason `SEAL_EXPIRED`, checked before the mac comparison is
reported as the cause when both apply (expiry is reported first).

### REQ-VER-004
IF the server key used to verify differs from the key used to seal, THEN verification SHALL fail with reason
`SEAL_WRONG_KEY` (observable as a mac mismatch; the reason code distinguishes it only when the caller passes a
key id — otherwise it is reported as `SEAL_FIELD_CHANGED`/mac mismatch; see design.md).

### REQ-VER-005
WHEN a seal is presented a **second time** for the same `actionId`, THE SYSTEM SHALL fail verification with
reason `SEAL_ALREADY_USED`. A seal verifies successfully **exactly once**; the single use is recorded in a
caller-supplied "used set" passed in and returned updated (the package stays pure — it does not own storage).

### REQ-VER-006
WHEN verification succeeds, THE SYSTEM SHALL return a success result naming the `actionId` and the time of use,
and the updated used-set including this `actionId`.

### REQ-VER-007
THE SYSTEM SHALL return, on every verification, a result that **names which check failed** (one of
`SEAL_EXPIRED`, `SEAL_ALREADY_USED`, `SEAL_WRONG_KEY`, `SEAL_FIELD_CHANGED`) or success. No boolean-only result.

---

## 3. Re-publish on change

### REQ-REP-001
WHEN an action changes after publishing (any bound field, or a bumped `pageVersion`), THE SYSTEM SHALL treat the
old seal as dead: verifying the old seal against the new action fails (REQ-VER-002), and the page must be
re-sealed and re-published with a new short code.

### REQ-REP-002
THE SYSTEM SHALL provide a helper to detect a broken seal for a page so the TV/MCP layer can show "seal broken —
republished" rather than silently accepting a stale key press.

---

## 4. Crypto hygiene

### REQ-CR-001
THE SYSTEM SHALL use only `node:crypto` (`createHash`, `createHmac`, `timingSafeEqual`). No third-party crypto.

### REQ-CR-002
THE SYSTEM SHALL compare macs with `crypto.timingSafeEqual` on equal-length buffers; unequal lengths fail
without leaking timing beyond the length check.

### REQ-CR-003
THE SYSTEM SHALL never log or return the server key, and SHALL reference keys by an opaque `keyId` in results.

---

## 5. Correctness properties

### REQ-PROP-S1 (any field change invalidates)
FOR ALL actions and all single-field mutations: a seal made over the original fails to verify against the
mutated action.

### REQ-PROP-S2 (canonical form is key-order independent)
FOR ALL actions and all permutations of their field insertion order: the canonical serialisation — and
therefore the mac — is identical.

### REQ-PROP-S3 (verifies exactly once)
FOR ALL actions: the first verification (valid, unexpired, right key, unused) succeeds; a second verification
with the returned used-set fails with `SEAL_ALREADY_USED`.

### REQ-PROP-S4 (expiry)
FOR ALL actions and all `now > expiry`: verification fails with `SEAL_EXPIRED`.

### REQ-PROP-S5 (wrong key)
FOR ALL actions and all distinct key pairs: a seal made with key A fails to verify with key B.
