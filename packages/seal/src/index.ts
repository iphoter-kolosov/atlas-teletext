/**
 * @atlas/seal — public API
 *
 * Pure TypeScript over node:crypto only. No I/O, no storage, deterministic.
 * Binds a human decision to the exact action they saw (product.md mechanic 2).
 *
 * This is the server HMAC-SHA-256 seal layer. The owner's Ed25519 signature is a
 * separate, higher layer and is out of scope here (see design.md).
 */

export type { SealableAction, BoundField } from "./action.js";
export { BOUND_FIELDS } from "./action.js";
export type { SealReason } from "./errors.js";
export type { Seal } from "./seal.js";
export { seal, shortCode, computeMac } from "./seal.js";
export type { VerifyResult } from "./verify.js";
export { verify, isBroken, macEqual } from "./verify.js";
export { canonicalise } from "./canonical.js";
