/**
 * PageAddress — the three-component address of a teletext page.
 *
 * Source: .kiro/steering/teletext-spec.md
 * - Magazine: 1–8 (magazine 8 is '8' in PN/FL fields; '0' only inside broadcast header)
 * - Page: 0x00–0xFF (two hex digits)
 * - Subpage: 0–99 decimal
 *
 * §9.3 ETSI EN 300 706 V1.2.1
 */

import { type Result, type TeletextError, err, ok } from "./errors.js";

export interface PageAddress {
  readonly magazine: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  readonly page: number; // 0x00–0xFF
  readonly subpage: number; // 0–99 decimal
}

/**
 * Construct and validate a PageAddress.
 *
 * Returns an error if any argument is out of range:
 *   magazine: must be 1–8
 *   page: must be 0x00–0xFF
 *   subpage: must be 0–99
 */
export function makePageAddress(
  magazine: number,
  page: number,
  subpage: number
): Result<PageAddress, TeletextError> {
  if (!Number.isInteger(magazine) || magazine < 1 || magazine > 8) {
    return err(
      "INVALID_MAGAZINE",
      `Magazine must be an integer in the range 1–8; got ${magazine}`
    );
  }
  if (!Number.isInteger(page) || page < 0x00 || page > 0xff) {
    return err(
      "INVALID_PAGE",
      `Page must be an integer in the range 0x00–0xFF; got ${page}`
    );
  }
  if (!Number.isInteger(subpage) || subpage < 0 || subpage > 99) {
    return err(
      "INVALID_SUBPAGE",
      `Subpage must be an integer in the range 0–99; got ${subpage}`
    );
  }

  return ok({
    magazine: magazine as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8,
    page,
    subpage,
  });
}

/**
 * Format a page address as the human-readable 3-char teletext convention.
 * Magazine 1, page 0x00 → "100"
 * Magazine 8, page 0xFF → "8FF"
 *
 * VERIFY: decimal-digit display convention against ETSI EN 300 706 §9.3.
 */
export function formatPageAddress(addr: PageAddress): string {
  const pp = addr.page.toString(16).toUpperCase().padStart(2, "0");
  return `${addr.magazine}${pp}`;
}

/**
 * The wildcard subpage address used in Fastext FL links.
 * Per teletext-spec.md: "subpage = any (0x3F7F)"
 */
export const FASTEXT_SUBPAGE_ANY = 0x3f7f;
