/**
 * Reason-code union for seal verification failures.
 * No boolean-only results: every verification names the check that failed (REQ-VER-007).
 */

export type SealReason =
  | "SEAL_EXPIRED"
  | "SEAL_ALREADY_USED"
  | "SEAL_WRONG_KEY"
  | "SEAL_FIELD_CHANGED";
