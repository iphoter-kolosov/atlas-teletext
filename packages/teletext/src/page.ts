/**
 * Core immutable value types for a Teletext Level 1 page.
 *
 * Source: .kiro/steering/teletext-spec.md, ETSI EN 300 706 V1.2.1 §9.3.
 * - 25 rows indexed 0–24.
 * - Row 0: header (page number, service name, clock).
 * - Rows 1–23: display rows.
 * - Row 24: Fastext prompt row. (§9.3)
 * - Each row: 40 cells of 7-bit codes (0x00–0x7F).
 */

import type { PageAddress } from "./address.js";

/** A single 7-bit cell value (0x00–0x7F). */
export type Cell = number;

/** One row of a teletext page: exactly 40 cells. */
export interface TeletextRow {
  /** Exactly 40 cells, each in the range 0x00–0x7F. */
  readonly cells: readonly Cell[];
  /**
   * True when this row has been designated a "double-height shadow" row —
   * the row below a DOUBLE_HEIGHT (0x0D) attribute row. Its cells are not
   * independently authored; the renderer shows a repeat of the row above.
   */
  readonly isDoubleHeightShadow: boolean;
}

/**
 * A Fastext link slot. Either absent or pointing to a valid page address.
 * When present, the subpage is treated as "any" (0x3F7F) per teletext-spec.
 */
export type FastextLink = { present: false } | { present: true; address: PageAddress };

/**
 * An immutable Teletext Level 1 page.
 *
 * rows.length === 25 (indices 0–24).
 * fastextLinks.length === 6 (red, green, yellow, cyan, link-5, index).
 */
export interface TeletextPage {
  readonly address: PageAddress;
  /** Exactly 25 rows, each with exactly 40 cells. */
  readonly rows: readonly TeletextRow[];
  /** Exactly 6 Fastext link slots: red, green, yellow, cyan, link-5, index. */
  readonly fastextLinks: readonly FastextLink[];
  /** Cycle time in seconds, clamped to 1–255. Default 8. */
  readonly cycleTime: number;
  /** Page status flags (default 0x8000 per teletext-spec). */
  readonly pageStatus: number;
  /** Subcode (4 hex digits, default 0x0000). */
  readonly subcode: number;
  /** Region code 0–F (default 0). */
  readonly region: number;
}

/**
 * Create a fresh empty row: 40 cells of 0x20 (space), not a shadow.
 */
export function makeEmptyRow(): TeletextRow {
  return {
    cells: Array.from({ length: 40 }, () => 0x20),
    isDoubleHeightShadow: false,
  };
}

/**
 * Absent Fastext link sentinel — shared instance for use in builders.
 */
export const ABSENT_LINK: FastextLink = { present: false };
