/**
 * canonicalise(action) → canonical byte string (REQ-SEAL-002).
 *
 * JSON with keys sorted lexicographically (ASCII), no insignificant whitespace,
 * integers in their shortest exact form, a fixed encoding for `null`. The output
 * depends only on the field *values*, never on input key order — giving property
 * S2 (key-order independence) by construction.
 */

import { BOUND_FIELDS, type SealableAction } from "./action.js";

/**
 * Serialise exactly the seven bound fields (extra keys on the input are ignored;
 * missing keys surface as `undefined` and would throw before sealing — callers
 * pass a well-typed SealableAction). Returns UTF-8 bytes.
 */
export function canonicalise(action: SealableAction): Uint8Array {
  // Sort the fixed, closed key set lexicographically (ASCII order).
  const keys = [...BOUND_FIELDS].sort();
  // Build an ordered object so JSON.stringify emits keys in sorted order with no whitespace.
  const ordered: Record<string, string | number | null> = {};
  for (const key of keys) {
    const value = action[key];
    // Values here are string | number | null; JSON.stringify renders each exactly.
    ordered[key] = value;
  }
  const json = JSON.stringify(ordered);
  return new TextEncoder().encode(json);
}
