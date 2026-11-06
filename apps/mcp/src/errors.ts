/**
 * Structured error type shared by the tools and the HTTP layer.
 *
 * Every validation error carries enough detail for an agent to fix the page and
 * succeed on one retry: which row, how many cells over, which character, which
 * field (REQ-CON-005). Errors are structured JSON, never prose-only.
 */

import type { SealReason } from "@atlas/seal";

export type ContractErrorCode =
  | "SCHEMA_INVALID"
  | "ROW_OVERFLOW"
  | "CHAR_NOT_G0"
  | "LIMIT_EXCEEDED"
  | "TOKEN_REQUIRED"
  | "NOT_FOUND"
  // teletext reason codes are passed through unchanged (REQ-CON-004):
  | "INVALID_MAGAZINE"
  | "INVALID_PAGE"
  | "INVALID_SUBPAGE"
  | "INVALID_FASTEXT_LINK"
  | "FASTEXT_LINK_INVALID"
  | "INVALID_CELL_CODE"
  | "INVALID_ROW"
  | "INVALID_MOSAIC_CODE"
  | "INVALID_CYCLE_TIME"
  | "DOUBLE_HEIGHT_SHADOW"
  // seal reasons (HTTP decision path):
  | SealReason;

export interface ContractError {
  readonly code: ContractErrorCode;
  readonly reason: string;
  /** 0-based row index, when the error is row-specific. */
  readonly row?: number;
  /** number of cells over 40, for ROW_OVERFLOW. */
  readonly over?: number;
  /** 0-based column, for CHAR_NOT_G0. */
  readonly col?: number;
  /** the offending character, for CHAR_NOT_G0. */
  readonly char?: string;
  /** JSON path of the offending field, for SCHEMA_INVALID. */
  readonly field?: string;
  /** the exceeded limit, for LIMIT_EXCEEDED. */
  readonly limit?: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: ContractError };

export function ok<T>(value: T): { ok: true; value: T } {
  return { ok: true, value };
}

export function fail(error: ContractError): { ok: false; error: ContractError } {
  return { ok: false, error };
}
