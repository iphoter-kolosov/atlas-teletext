/**
 * Typed error union for the teletext package.
 * No exceptions for expected validation failures — every error carries a reason code.
 */

export type TeletextErrorCode =
  | "ROW_OVERFLOW" // writing past cell 40
  | "DOUBLE_HEIGHT_SHADOW" // writing to a shadow row
  | "INVALID_MAGAZINE" // magazine out of range 1–8
  | "INVALID_PAGE" // page out of range 0x00–0xFF
  | "INVALID_SUBPAGE" // subpage out of range 0–99
  | "INVALID_CYCLE_TIME" // cycle time out of range 1–255 after clamping
  | "INVALID_FASTEXT_LINK" // fastext link array does not have exactly 6 entries, or an entry is malformed
  | "FASTEXT_LINK_INVALID" // an individual link object is not {present:false} or {present:true,address:PageAddress}
  | "DECODE_INVALID_PN" // PN line has bad format
  | "DECODE_INVALID_OL" // OL line has bad format
  | "INVALID_CELL_CODE" // cell code out of range 0x00–0x7F
  | "INVALID_MOSAIC_CODE" // mosaic code out of G1 range 0x20–0x7F
  | "INVALID_ROW"; // row index out of range 0–24

export interface TeletextError {
  readonly code: TeletextErrorCode;
  readonly reason: string;
}

export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };

/** Convenience constructor for a success result. */
export function ok<T>(value: T): { ok: true; value: T } {
  return { ok: true, value };
}

/** Convenience constructor for a failure result. */
export function err(code: TeletextErrorCode, reason: string): { ok: false; error: TeletextError } {
  return { ok: false, error: { code, reason } };
}
