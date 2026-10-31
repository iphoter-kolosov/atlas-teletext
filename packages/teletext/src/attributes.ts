/**
 * Spacing attribute constants for Teletext Level 1.
 *
 * Source: .kiro/steering/teletext-spec.md (citing ETSI EN 300 706 V1.2.1).
 *
 * Codes 0x00–0x1F are "spacing attributes": each occupies one cell in a row
 * and displays as a space (unless hold-mosaics is active).
 *
 * Intentionally ABSENT from this object (Level 2.5+ only, NOT Level 1):
 *   0x00  alpha black
 *   0x0E  double width
 *   0x0F  double size
 *   0x10  mosaic black
 *
 * Set-At / Set-After timing — VERIFIED 31.10.2026 against zvbi Level 1 renderer.
 * Full table documented in screen-model.ts and teletext-spec.md.
 */

export const ATTR = {
  /** 0x01 — Alpha red foreground colour. Set-After. §teletext-spec table. */
  ALPHA_RED: 0x01,
  /** 0x02 — Alpha green foreground colour. Set-After. */
  ALPHA_GREEN: 0x02,
  /** 0x03 — Alpha yellow foreground colour. Set-After. */
  ALPHA_YELLOW: 0x03,
  /** 0x04 — Alpha blue foreground colour. Set-After. */
  ALPHA_BLUE: 0x04,
  /** 0x05 — Alpha magenta foreground colour. Set-After. */
  ALPHA_MAGENTA: 0x05,
  /** 0x06 — Alpha cyan foreground colour. Set-After. */
  ALPHA_CYAN: 0x06,
  /** 0x07 — Alpha white foreground colour. Set-After. */
  ALPHA_WHITE: 0x07,
  /** 0x08 — Flash. Set-After. */
  FLASH: 0x08,
  /** 0x09 — Steady (cancels flash). Set-At. */
  STEADY: 0x09,
  /** 0x0A — End box. Set-After (requires two consecutive). */
  END_BOX: 0x0a,
  /** 0x0B — Start box. Set-After (requires two consecutive). */
  START_BOX: 0x0b,
  /** 0x0C — Normal height. Set-At. */
  NORMAL_HEIGHT: 0x0c,
  /** 0x0D — Double height. Set-After. Row below becomes non-displayed. Set-At on rows 0 and ≥23. */
  DOUBLE_HEIGHT: 0x0d,
  // 0x0E (double width) and 0x0F (double size) are Level 2.5+ only — NOT exported.
  /** 0x11 — Mosaic red foreground colour. Set-After (enters mosaic mode). */
  MOSAIC_RED: 0x11,
  /** 0x12 — Mosaic green foreground colour. Set-After. */
  MOSAIC_GREEN: 0x12,
  /** 0x13 — Mosaic yellow foreground colour. Set-After. */
  MOSAIC_YELLOW: 0x13,
  /** 0x14 — Mosaic blue foreground colour. Set-After. */
  MOSAIC_BLUE: 0x14,
  /** 0x15 — Mosaic magenta foreground colour. Set-After. */
  MOSAIC_MAGENTA: 0x15,
  /** 0x16 — Mosaic cyan foreground colour. Set-After. */
  MOSAIC_CYAN: 0x16,
  /** 0x17 — Mosaic white foreground colour. Set-After. */
  MOSAIC_WHITE: 0x17,
  /** 0x18 — Conceal (hidden text). Set-At. */
  CONCEAL: 0x18,
  /** 0x19 — Contiguous mosaics (solid sextant blocks). Set-At. */
  CONTIGUOUS_MOSAICS: 0x19,
  /** 0x1A — Separated mosaics (sextant blocks with gaps). Set-At. */
  SEPARATED_MOSAICS: 0x1a,
  /** 0x1B — ESC: switch G0 set (national option subset). Set-After. */
  ESC_SWITCH_G0: 0x1b,
  /** 0x1C — Black background. Set-At. */
  BLACK_BACKGROUND: 0x1c,
  /** 0x1D — New background (current foreground colour becomes background). Set-At. */
  NEW_BACKGROUND: 0x1d,
  /** 0x1E — Hold mosaics (show last mosaic glyph in spacing attribute cells). Set-At. */
  HOLD_MOSAICS: 0x1e,
  /** 0x1F — Release mosaics (cancel hold). Set-After. */
  RELEASE_MOSAICS: 0x1f,
} as const;

export type AttrValue = (typeof ATTR)[keyof typeof ATTR];

/**
 * The seven alpha foreground colours, in attribute-code order.
 * Index corresponds to (ATTR.ALPHA_xxx - 0x01).
 */
export const ALPHA_COLOURS = ["red", "green", "yellow", "blue", "magenta", "cyan", "white"] as const;
export type AlphaColour = (typeof ALPHA_COLOURS)[number];

/**
 * The seven mosaic foreground colours, in attribute-code order.
 * Index corresponds to (ATTR.MOSAIC_xxx - 0x11).
 */
export const MOSAIC_COLOURS = [
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
] as const;
export type MosaicColour = (typeof MOSAIC_COLOURS)[number];

/** Map from alpha colour name to attribute code. */
export const ALPHA_COLOUR_CODE: Record<AlphaColour, number> = {
  red: ATTR.ALPHA_RED,
  green: ATTR.ALPHA_GREEN,
  yellow: ATTR.ALPHA_YELLOW,
  blue: ATTR.ALPHA_BLUE,
  magenta: ATTR.ALPHA_MAGENTA,
  cyan: ATTR.ALPHA_CYAN,
  white: ATTR.ALPHA_WHITE,
};

/** Map from mosaic colour name to attribute code. */
export const MOSAIC_COLOUR_CODE: Record<MosaicColour, number> = {
  red: ATTR.MOSAIC_RED,
  green: ATTR.MOSAIC_GREEN,
  yellow: ATTR.MOSAIC_YELLOW,
  blue: ATTR.MOSAIC_BLUE,
  magenta: ATTR.MOSAIC_MAGENTA,
  cyan: ATTR.MOSAIC_CYAN,
  white: ATTR.MOSAIC_WHITE,
};

/**
 * The 7 display colours as an enum-like constant.
 * Index 0 = black, indices 1–7 match the attribute colour codes minus offset.
 * Used in the screen model.
 */
export type Colour = "black" | "red" | "green" | "yellow" | "blue" | "magenta" | "cyan" | "white";

/**
 * Map from alpha attribute code (0x01–0x07) to Colour.
 * Set-After: these codes take effect on the cell FOLLOWING the attribute cell.
 * Verified 31.10.2026 against zvbi.
 */
export const ALPHA_CODE_TO_COLOUR: Record<number, Colour> = {
  0x01: "red",
  0x02: "green",
  0x03: "yellow",
  0x04: "blue",
  0x05: "magenta",
  0x06: "cyan",
  0x07: "white",
};

/**
 * Map from mosaic attribute code (0x11–0x17) to Colour.
 * Set-After: these codes enter mosaic mode and take effect from the next cell.
 */
export const MOSAIC_CODE_TO_COLOUR: Record<number, Colour> = {
  0x11: "red",
  0x12: "green",
  0x13: "yellow",
  0x14: "blue",
  0x15: "magenta",
  0x16: "cyan",
  0x17: "white",
};
