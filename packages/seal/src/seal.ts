/**
 * seal(action, serverKey, keyId) → Seal (REQ-SEAL-003), and shortCode (REQ-SEAL-004).
 *
 * digest = SHA-256(canonical); mac = HMAC-SHA-256(serverKey, digest).
 * The server key bytes never enter the Seal, results, or logs (REQ-CR-003) —
 * only the opaque keyId is carried.
 */

import { createHash, createHmac } from "node:crypto";
import type { SealableAction } from "./action.js";
import { canonicalise } from "./canonical.js";

export interface Seal {
  readonly actionId: string;
  readonly pageVersion: number;
  readonly expiry: number;
  /** hex, full HMAC-SHA-256 */
  readonly mac: string;
  /** opaque id of the server key used */
  readonly keyId: string;
}

/**
 * Compute the mac for an action under a server key: SHA-256 then HMAC-SHA-256.
 * Shared by seal() and verify() so the two always agree.
 */
export function computeMac(action: SealableAction, serverKey: Uint8Array): string {
  const canonical = canonicalise(action);
  const digest = createHash("sha256").update(canonical).digest();
  return createHmac("sha256", serverKey).update(digest).digest("hex");
}

/** Seal an action with the server key, tagging the result with the opaque keyId. */
export function seal(
  action: SealableAction,
  serverKey: Uint8Array,
  keyId: string
): Seal {
  const mac = computeMac(action, serverKey);
  return {
    actionId: action.actionId,
    pageVersion: action.pageVersion,
    expiry: action.expiry,
    mac,
    keyId,
  };
}

/**
 * Derive a short, human-readable seal code for display on a page.
 * Default length 6, uppercase hex, a prefix of the full mac. Display only —
 * verification always uses the full mac.
 */
export function shortCode(s: Seal, n = 6): string {
  return s.mac.slice(0, n).toUpperCase();
}
