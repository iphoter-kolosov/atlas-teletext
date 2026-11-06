/**
 * SealableAction — the exact set of fields bound by a seal (REQ-SEAL-001).
 *
 * These are the fields the human sees on the page. The bound set is fixed and
 * closed: exactly these seven keys, no more and no fewer.
 */

export interface SealableAction {
  readonly actionId: string;
  readonly kind: string;
  /** integer minor units, or null when not monetary */
  readonly amount: number | null;
  /** ISO 4217 string, or null */
  readonly currency: string | null;
  readonly recipient: string | null;
  /** integer */
  readonly pageVersion: number;
  /** epoch ms */
  readonly expiry: number;
}

/**
 * The seven bound field names, in no particular order — canonicalisation sorts them.
 * This constant is the single source of truth for which fields a seal covers.
 */
export const BOUND_FIELDS = [
  "actionId",
  "kind",
  "amount",
  "currency",
  "recipient",
  "pageVersion",
  "expiry",
] as const satisfies readonly (keyof SealableAction)[];

export type BoundField = (typeof BOUND_FIELDS)[number];
