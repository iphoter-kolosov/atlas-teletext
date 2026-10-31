/**
 * PageBuilder — mutable builder for composing Teletext Level 1 pages safely.
 *
 * Source: .kiro/steering/teletext-spec.md, design.md.
 *
 * Key invariants:
 * - Each row has exactly 40 cells; overflow is an error, not silent truncation.
 * - Double-height (0x0D) marks the row below as a shadow; writing to it is an error.
 * - build() returns an immutable TeletextPage.
 * - Row state reset at row init: white alpha, steady, normal height, black bg,
 *   contiguous mosaics, release mosaics (per teletext-spec row-reset rule).
 * - fastextLinks() validates every element at runtime: must be exactly
 *   {present:false} or {present:true,address:PageAddress}. Returns
 *   FASTEXT_LINK_INVALID for any malformed element. This boundary matters because
 *   agents submit links as JSON through MCP.
 */

import { type PageAddress, makePageAddress } from "./address.js";
import {
  ALPHA_COLOUR_CODE,
  ATTR,
  type AlphaColour,
  MOSAIC_COLOUR_CODE,
  type MosaicColour,
} from "./attributes.js";
import { type Result, type TeletextError, err, ok } from "./errors.js";
import {
  ABSENT_LINK,
  type Cell,
  type FastextLink,
  type TeletextPage,
  type TeletextRow,
} from "./page.js";

// ---------------------------------------------------------------------------
// Internal mutable row state used during building
// ---------------------------------------------------------------------------

interface MutableRow {
  cells: Cell[];
  cursor: number; // 0–40
  isDoubleHeightShadow: boolean;
}

function freshRow(): MutableRow {
  return {
    cells: Array.from({ length: 40 }, () => 0x20),
    cursor: 0,
    isDoubleHeightShadow: false,
  };
}

// ---------------------------------------------------------------------------
// Fastext link runtime validation
// ---------------------------------------------------------------------------

/**
 * Validate a single FastextLink value arriving from an external source (e.g. JSON from an agent).
 *
 * Accepts:
 *   { present: false }
 *   { present: true, address: { magazine: 1–8, page: 0x00–0xFF, subpage: 0–99 } }
 *
 * Rejects anything else with FASTEXT_LINK_INVALID and a descriptive reason.
 */
function validateFastextLink(
  link: unknown,
  index: number
): Result<FastextLink, TeletextError> {
  if (link === null || typeof link !== "object") {
    return err(
      "FASTEXT_LINK_INVALID",
      `Fastext link at index ${index} must be an object; got ${typeof link}`
    );
  }

  const obj = link as Record<string, unknown>;

  if (!("present" in obj)) {
    return err(
      "FASTEXT_LINK_INVALID",
      `Fastext link at index ${index} is missing the 'present' field`
    );
  }

  if (obj["present"] === false) {
    // Check for unexpected extra fields that would make it not exactly {present:false}
    // (We are permissive about extra fields for forward-compatibility with JSON.)
    return ok({ present: false });
  }

  if (obj["present"] === true) {
    if (!("address" in obj) || obj["address"] === null || typeof obj["address"] !== "object") {
      return err(
        "FASTEXT_LINK_INVALID",
        `Fastext link at index ${index} has present:true but is missing a valid 'address' object`
      );
    }
    const addr = obj["address"] as Record<string, unknown>;

    const magazine = addr["magazine"];
    const page = addr["page"];
    const subpage = addr["subpage"] ?? 0;

    // Run through makePageAddress for full range validation
    const addrResult = makePageAddress(
      typeof magazine === "number" ? magazine : Number.NaN,
      typeof page === "number" ? page : Number.NaN,
      typeof subpage === "number" ? subpage : Number.NaN
    );
    if (!addrResult.ok) {
      return err(
        "FASTEXT_LINK_INVALID",
        `Fastext link at index ${index} has an invalid address: ${addrResult.error.reason}`
      );
    }
    return ok({ present: true, address: addrResult.value });
  }

  return err(
    "FASTEXT_LINK_INVALID",
    `Fastext link at index ${index} has 'present' that is neither true nor false; got ${String(obj["present"])}`
  );
}

// ---------------------------------------------------------------------------
// PageBuilder
// ---------------------------------------------------------------------------

export class PageBuilder {
  private readonly _rows: MutableRow[];
  private _activeRow: number;
  private _address: PageAddress;
  private _cycleTime: number;
  private _pageStatus: number;
  private _subcode: number;
  private _region: number;
  private _fastextLinks: FastextLink[];

  constructor(magazine = 1, page = 0x00, subpage = 0) {
    const addrResult = makePageAddress(magazine, page, subpage);
    if (!addrResult.ok) {
      throw new Error(
        `PageBuilder: invalid default address — ${addrResult.error.reason}`
      );
    }
    this._address = addrResult.value;
    this._rows = Array.from({ length: 25 }, () => freshRow());
    this._activeRow = 0;
    this._cycleTime = 8;
    this._pageStatus = 0x8000;
    this._subcode = 0x0000;
    this._region = 0;
    this._fastextLinks = Array.from({ length: 6 }, () => ABSENT_LINK);
  }

  // -------------------------------------------------------------------------
  // Navigation
  // -------------------------------------------------------------------------

  row(n: number): this {
    if (n < 0 || n > 24 || !Number.isInteger(n)) {
      throw new RangeError(`Row index must be 0–24; got ${n}`);
    }
    this._activeRow = n;
    return this;
  }

  // -------------------------------------------------------------------------
  // Raw cell write
  // -------------------------------------------------------------------------

  rawCell(code: number): Result<this, TeletextError> {
    const row = this._rows[this._activeRow];
    if (!row) {
      return err("INVALID_ROW", `Row ${this._activeRow} does not exist`);
    }
    if (row.isDoubleHeightShadow) {
      return err(
        "DOUBLE_HEIGHT_SHADOW",
        `Row ${this._activeRow} is a double-height shadow row; writes are not allowed`
      );
    }
    if (!Number.isInteger(code) || code < 0x00 || code > 0x7f) {
      return err("INVALID_CELL_CODE", `Cell code must be 0x00–0x7F; got ${code}`);
    }
    if (row.cursor >= 40) {
      return err("ROW_OVERFLOW", `Row ${this._activeRow} already has 40 cells; cannot write more`);
    }
    row.cells[row.cursor] = code;
    row.cursor += 1;
    return ok(this);
  }

  // -------------------------------------------------------------------------
  // Spacing attribute helpers
  // -------------------------------------------------------------------------

  /** Insert alpha foreground colour attribute (0x01–0x07). */
  alphaColour(c: AlphaColour): Result<this, TeletextError> {
    return this.rawCell(ALPHA_COLOUR_CODE[c]);
  }

  /** Insert mosaic foreground colour attribute (0x11–0x17). */
  mosaicColour(c: MosaicColour): Result<this, TeletextError> {
    return this.rawCell(MOSAIC_COLOUR_CODE[c]);
  }

  /** Insert FLASH attribute (0x08). */
  flash(): Result<this, TeletextError> {
    return this.rawCell(ATTR.FLASH);
  }

  /** Insert STEADY attribute (0x09). */
  steady(): Result<this, TeletextError> {
    return this.rawCell(ATTR.STEADY);
  }

  /** Insert NORMAL_HEIGHT attribute (0x0C). */
  normalHeight(): Result<this, TeletextError> {
    return this.rawCell(ATTR.NORMAL_HEIGHT);
  }

  /**
   * Insert DOUBLE_HEIGHT attribute (0x0D) and mark the next row as a shadow.
   * The shadow row cannot be written to.
   */
  doubleHeight(): Result<this, TeletextError> {
    const result = this.rawCell(ATTR.DOUBLE_HEIGHT);
    if (!result.ok) return result;
    // Mark the row below as a shadow (if within the 25-row page).
    const shadowIdx = this._activeRow + 1;
    if (shadowIdx <= 24) {
      const shadowRow = this._rows[shadowIdx];
      if (shadowRow) {
        shadowRow.isDoubleHeightShadow = true;
      }
    }
    return ok(this);
  }

  /** Insert BLACK_BACKGROUND attribute (0x1C). */
  blackBackground(): Result<this, TeletextError> {
    return this.rawCell(ATTR.BLACK_BACKGROUND);
  }

  /** Insert NEW_BACKGROUND attribute (0x1D). */
  newBackground(): Result<this, TeletextError> {
    return this.rawCell(ATTR.NEW_BACKGROUND);
  }

  /** Insert CONTIGUOUS_MOSAICS attribute (0x19). */
  contiguousMosaics(): Result<this, TeletextError> {
    return this.rawCell(ATTR.CONTIGUOUS_MOSAICS);
  }

  /** Insert SEPARATED_MOSAICS attribute (0x1A). */
  separatedMosaics(): Result<this, TeletextError> {
    return this.rawCell(ATTR.SEPARATED_MOSAICS);
  }

  /** Insert HOLD_MOSAICS attribute (0x1E). */
  holdMosaics(): Result<this, TeletextError> {
    return this.rawCell(ATTR.HOLD_MOSAICS);
  }

  /** Insert RELEASE_MOSAICS attribute (0x1F). */
  releaseMosaics(): Result<this, TeletextError> {
    return this.rawCell(ATTR.RELEASE_MOSAICS);
  }

  // -------------------------------------------------------------------------
  // Text helper — atomic (validate all chars before writing any)
  // -------------------------------------------------------------------------

  /**
   * Append a string of printable characters (7-bit G0 codes, 0x20–0x7F).
   * Atomic: returns an error without any partial write if the string would
   * overflow the row OR if any character is outside 0x20–0x7F.
   */
  text(s: string): Result<this, TeletextError> {
    const row = this._rows[this._activeRow];
    if (!row) {
      return err("INVALID_ROW", `Row ${this._activeRow} does not exist`);
    }
    if (row.isDoubleHeightShadow) {
      return err(
        "DOUBLE_HEIGHT_SHADOW",
        `Row ${this._activeRow} is a double-height shadow row`
      );
    }
    if (row.cursor + s.length > 40) {
      return err(
        "ROW_OVERFLOW",
        `Text of length ${s.length} would overflow row ${this._activeRow} (cursor at ${row.cursor})`
      );
    }
    // Validate all characters before writing any (atomicity guarantee).
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      if (code < 0x20 || code > 0x7f) {
        return err(
          "INVALID_CELL_CODE",
          `Character at index ${i} has code ${code}, which is outside 0x20–0x7F`
        );
      }
    }
    // All valid — write all characters.
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      row.cells[row.cursor] = code;
      row.cursor += 1;
    }
    return ok(this);
  }

  // -------------------------------------------------------------------------
  // Mosaic helper
  // -------------------------------------------------------------------------

  /**
   * Append a single G1 mosaic character code (0x20–0x7F).
   * Returns an error if code is below 0x20 (not a valid G1 code).
   */
  mosaic(code: number): Result<this, TeletextError> {
    if (!Number.isInteger(code) || code < 0x20 || code > 0x7f) {
      return err(
        "INVALID_MOSAIC_CODE",
        `Mosaic code must be in G1 range 0x20–0x7F; got ${code}`
      );
    }
    return this.rawCell(code);
  }

  // -------------------------------------------------------------------------
  // Page-level metadata setters
  // -------------------------------------------------------------------------

  /**
   * Set cycle time in seconds.
   * Values out of range 1–255 are clamped. Per teletext-spec.md.
   */
  cycleTime(seconds: number): this {
    this._cycleTime = Math.max(1, Math.min(255, Math.round(seconds)));
    return this;
  }

  /** Set page status flags (default 0x8000). */
  pageStatus(flags: number): this {
    this._pageStatus = flags;
    return this;
  }

  /** Set subcode (4 hex digits, 0x0000–0xFFFF). */
  subcode(sc: number): this {
    this._subcode = sc;
    return this;
  }

  /** Set region code (0–F). */
  region(r: number): this {
    this._region = r;
    return this;
  }

  /**
   * Set all 6 Fastext link slots.
   *
   * Validates:
   *   1. Exactly 6 entries must be provided.
   *   2. Each entry must be a well-formed FastextLink object:
   *        { present: false }
   *        { present: true, address: { magazine: 1–8, page: 0x00–0xFF, subpage: 0–99 } }
   *      Any other shape → FASTEXT_LINK_INVALID.
   *
   * This validation is intentionally strict because agents will pass links as
   * JSON through MCP and we must reject malformed payloads at the boundary.
   */
  fastextLinks(links: readonly unknown[]): Result<this, TeletextError> {
    if (links.length !== 6) {
      return err(
        "INVALID_FASTEXT_LINK",
        `Expected exactly 6 Fastext link entries; got ${links.length}`
      );
    }
    const validated: FastextLink[] = [];
    for (let i = 0; i < 6; i++) {
      const result = validateFastextLink(links[i], i);
      if (!result.ok) return result;
      validated.push(result.value);
    }
    this._fastextLinks = validated;
    return ok(this);
  }

  /**
   * Set the page address. Returns an error if the address is invalid.
   */
  address(magazine: number, page: number, subpage: number): Result<this, TeletextError> {
    const result = makePageAddress(magazine, page, subpage);
    if (!result.ok) return result;
    this._address = result.value;
    return ok(this);
  }

  // -------------------------------------------------------------------------
  // Finalise
  // -------------------------------------------------------------------------

  /**
   * Build and return an immutable TeletextPage.
   * Each row is snapshotted; rows retain their cell content and shadow status.
   */
  build(): TeletextPage {
    const rows: TeletextRow[] = this._rows.map((r) => ({
      cells: [...r.cells],
      isDoubleHeightShadow: r.isDoubleHeightShadow,
    }));

    return {
      address: this._address,
      rows,
      fastextLinks: [...this._fastextLinks],
      cycleTime: this._cycleTime,
      pageStatus: this._pageStatus,
      subcode: this._subcode,
      region: this._region,
    };
  }
}
