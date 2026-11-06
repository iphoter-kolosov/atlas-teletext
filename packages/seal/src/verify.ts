/**
 * verify() and isBroken() — seal verification and re-publish detection.
 *
 * Order of checks (REQ-VER-003: expiry reported first when both apply):
 *   1. expiry       → SEAL_EXPIRED
 *   2. replay       → SEAL_ALREADY_USED (used-set threaded by the caller, package stays pure)
 *   3. wrong key    → SEAL_WRONG_KEY (only distinguishable when keyId differs)
 *   4. mac compare  → SEAL_FIELD_CHANGED (any changed bound field changes the mac)
 *
 * Comparison is constant-time over equal-length buffers (REQ-CR-001/002).
 */

import { timingSafeEqual } from "node:crypto";
import type { SealableAction } from "./action.js";
import type { SealReason } from "./errors.js";
import { type Seal, computeMac } from "./seal.js";

export type VerifyResult =
  | { ok: true; actionId: string; usedAt: number; usedSet: ReadonlySet<string> }
  | { ok: false; reason: SealReason };

/**
 * Constant-time hex-mac comparison (REQ-CR-002). Compares the raw bytes so
 * timingSafeEqual sees fixed-width buffers; unequal length fails fast.
 */
export function macEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/**
 * Verify a presented seal against the current action, server key, time and
 * used-set. On success returns a fresh used-set including this actionId so the
 * caller can persist it; passing it back makes a second verify fail as replayed.
 */
export function verify(
  action: SealableAction,
  presented: Seal,
  serverKey: Uint8Array,
  keyId: string,
  now: number,
  usedSet: ReadonlySet<string>
): VerifyResult {
  // 1. Expiry (checked and reported first).
  if (now > action.expiry || now > presented.expiry) {
    return { ok: false, reason: "SEAL_EXPIRED" };
  }
  // 2. Replay.
  if (usedSet.has(action.actionId)) {
    return { ok: false, reason: "SEAL_ALREADY_USED" };
  }
  // 3. Wrong key (precise only when the caller tracks key ids).
  if (keyId !== presented.keyId) {
    return { ok: false, reason: "SEAL_WRONG_KEY" };
  }
  // 4. Recompute + constant-time compare.
  const expected = computeMac(action, serverKey);
  if (!macEqual(expected, presented.mac)) {
    return { ok: false, reason: "SEAL_FIELD_CHANGED" };
  }
  const nextUsed = new Set(usedSet);
  nextUsed.add(action.actionId);
  return { ok: true, actionId: action.actionId, usedAt: now, usedSet: nextUsed };
}

/**
 * isBroken (REQ-REP-002): return the SealReason a page would fail with — or null
 * if intact — WITHOUT consuming the seal (no used-set, no replay/one-time check),
 * so the TV/MCP layer can show "seal broken — republished" for a changed field or
 * bumped pageVersion. Expiry is reported ahead of a field change, matching verify.
 */
export function isBroken(
  action: SealableAction,
  presented: Seal,
  serverKey: Uint8Array,
  keyId: string,
  now: number
): SealReason | null {
  if (now > action.expiry || now > presented.expiry) {
    return "SEAL_EXPIRED";
  }
  if (keyId !== presented.keyId) {
    return "SEAL_WRONG_KEY";
  }
  const expected = computeMac(action, serverKey);
  if (!macEqual(expected, presented.mac)) {
    return "SEAL_FIELD_CHANGED";
  }
  return null;
}
