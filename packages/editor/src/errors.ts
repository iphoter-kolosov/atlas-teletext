/**
 * Typed error union for the editor package (mirrors teletext errors.ts style).
 * No exceptions for expected validation failures — every error carries a reason code.
 */

export type EditorErrorCode =
  | "EVENT_MISSING_FIELD"
  | "EVENT_BAD_KIND"
  | "EVENT_BAD_URGENCY"
  | "EVENT_BAD_DECISION"
  | "POLICY_INVALID";

export interface EditorError {
  readonly code: EditorErrorCode;
  readonly reason: string;
}

export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };

export function ok<T>(value: T): { ok: true; value: T } {
  return { ok: true, value };
}

export function err(code: EditorErrorCode, reason: string): { ok: false; error: EditorError } {
  return { ok: false, error: { code, reason } };
}
