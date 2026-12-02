/**
 * portrait.ts — Atlas's Level 1 block-mosaic portrait (REQ-LIVE-025/026).
 *
 * The portrait is a committed fixture (`fixtures/atlas-portrait.txt`): 28 pixels
 * wide (14 cells), 30, 33 or 36 high, one character per sextant pixel:
 *   `.` black  `R` red hair  `W` white skin  `C` cyan top  `B` blue visor  `K` dark (black)
 *   `Y` yellow  `M` magenta
 *
 * Each 2×3 pixel block becomes one sextant character, `0x20 | bits` with
 * top-left 0x01, top-right 0x02, mid-left 0x04, mid-right 0x08, bottom-left 0x10,
 * bottom-right 0x40 (teletext-spec.md; codes 0x20–0x3F and 0x60–0x7F).
 *
 * Row layout (14 cells):
 *   cell 0       mosaic colour attribute (colour of the first lit cell)
 *   cell 1       0x1E hold mosaics
 *   cells 2..12  the picture
 *   cell 13      blank, so the closing attribute written by the page repeats nothing
 * A colour change replaces the cell by a mosaic-colour attribute. With hold on, that
 * attribute cell repeats the previous mosaic (instead of a black gap) in the old
 * colour, and the new colour starts at the next cell. The new colour is the majority
 * non-black colour of the replaced cell's own pixels.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ATTR, MOSAIC_COLOUR_CODE, type MosaicColour } from "@atlas/teletext";

export const PORTRAIT_ALPHABET = ".RWCKYMB";
export const PORTRAIT_PX_WIDTH = 28;
export const PORTRAIT_CELL_COLS = 14;
/** Allowed heights in pixels: 10, 11 or 12 rows of sextants. */
export const PORTRAIT_PX_HEIGHTS: readonly number[] = [30, 33, 36];
/** Columns reserved for the portrait on a page: 14 cells and the closing attribute. */
export const PORTRAIT_RESERVED_COLS = 15;

export type PortraitErrorCode = "PORTRAIT_SIZE" | "PORTRAIT_ALPHABET" | "PORTRAIT_MARGIN";

export class PortraitError extends Error {
  readonly code: PortraitErrorCode;
  constructor(code: PortraitErrorCode, reason: string) {
    super(`${code}: ${reason}`);
    this.name = "PortraitError";
    this.code = code;
  }
}

const COLOUR_OF: Record<string, MosaicColour> = {
  R: "red",
  W: "white",
  C: "cyan",
  Y: "yellow",
  M: "magenta",
  B: "blue",
};

/** Tie-break order when a block has the same number of pixels of two colours. */
const TIE_ORDER: readonly string[] = ["B", "C", "R", "Y", "M", "W"];

/** Bit for pixel (row 0..2, column 0..1) inside a block. */
const BIT: readonly (readonly [number, number])[] = [
  [0x01, 0x02],
  [0x04, 0x08],
  [0x10, 0x40],
];

/** Parse and validate the fixture text. Returns the pixel rows. */
export function parsePortrait(text: string): readonly string[] {
  const rows = text.split(/\r?\n/);
  while (rows.length > 0 && rows[rows.length - 1] === "") rows.pop();
  if (!PORTRAIT_PX_HEIGHTS.includes(rows.length)) {
    throw new PortraitError("PORTRAIT_SIZE", `height must be 30, 33 or 36, got ${rows.length}`);
  }
  rows.forEach((row, y) => {
    if (row.length !== PORTRAIT_PX_WIDTH) {
      throw new PortraitError(
        "PORTRAIT_SIZE",
        `row ${y} has width ${row.length}, expected ${PORTRAIT_PX_WIDTH}`
      );
    }
    for (let x = 0; x < row.length; x++) {
      if (!PORTRAIT_ALPHABET.includes(row.charAt(x))) {
        throw new PortraitError("PORTRAIT_ALPHABET", `bad pixel at row ${y} column ${x}`);
      }
    }
  });
  return rows;
}

interface Block {
  /** Sextant bits (without the 0x20). */
  readonly bits: number;
  /** Majority non-black colour, or null when no pixel is lit. */
  readonly colour: string | null;
}

function readBlock(pixels: readonly string[], cellRow: number, cell: number): Block {
  let bits = 0;
  const counts = new Map<string, number>();
  for (let dy = 0; dy < 3; dy++) {
    const line = pixels[cellRow * 3 + dy] ?? "";
    const pair = BIT[dy] ?? [0, 0];
    for (let dx = 0; dx < 2; dx++) {
      const px = line.charAt(cell * 2 + dx);
      if (px === "." || px === "K") continue;
      bits |= pair[dx] ?? 0;
      counts.set(px, (counts.get(px) ?? 0) + 1);
    }
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const colour of TIE_ORDER) {
    const n = counts.get(colour) ?? 0;
    if (n > bestCount) {
      best = colour;
      bestCount = n;
    }
  }
  return { bits, colour: best };
}

function mosaicCode(letter: string): number {
  const colour = COLOUR_OF[letter];
  if (colour === undefined) throw new PortraitError("PORTRAIT_ALPHABET", `no colour for ${letter}`);
  return MOSAIC_COLOUR_CODE[colour];
}

/** Convert pixel rows to rows of PORTRAIT_CELL_COLS cell codes. */
export function portraitToCells(pixels: readonly string[]): number[][] {
  const out: number[][] = [];
  for (let r = 0; r < pixels.length / 3; r++) {
    const blocks: Block[] = [];
    for (let c = 0; c < PORTRAIT_CELL_COLS; c++) blocks.push(readBlock(pixels, r, c));

    const first = blocks.find((b) => b.colour !== null);
    if (first === undefined || first.colour === null) {
      out.push(new Array<number>(PORTRAIT_CELL_COLS).fill(0x20));
      continue;
    }
    for (const c of [0, 1, PORTRAIT_CELL_COLS - 1]) {
      if ((blocks[c]?.bits ?? 0) !== 0) {
        throw new PortraitError("PORTRAIT_MARGIN", `cell ${c} of row ${r} must be black`);
      }
    }

    let current: string = first.colour;
    const cells: number[] = [mosaicCode(current), ATTR.HOLD_MOSAICS];
    for (let c = 2; c < PORTRAIT_CELL_COLS; c++) {
      const block = blocks[c];
      if (block === undefined || block.colour === null) {
        cells.push(0x20 | (block?.bits ?? 0));
      } else if (block.colour === current) {
        cells.push(0x20 | block.bits);
      } else {
        current = block.colour;
        cells.push(mosaicCode(current));
      }
    }
    out.push(cells);
  }
  return out;
}

let cached: number[][] | null = null;

/** The portrait as rows of PORTRAIT_CELL_COLS cell codes, read once from the committed fixture. */
export function loadPortraitRows(): readonly (readonly number[])[] {
  if (cached === null) {
    const url = new URL("../../fixtures/atlas-portrait.txt", import.meta.url);
    cached = portraitToCells(parsePortrait(readFileSync(fileURLToPath(url), "utf8")));
  }
  return cached;
}

export function loadPortraitText(): string {
  const url = new URL("../../fixtures/atlas-portrait.txt", import.meta.url);
  return readFileSync(fileURLToPath(url), "utf8");
}
