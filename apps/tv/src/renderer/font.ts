/**
 * G0 character bitmap loader.
 *
 * Attribution: Bedstead (CC0), https://bjh21.me.uk/bedstead/
 * SAA5050 bitmaps: 9 rows × 5 px, bit 4 = leftmost pixel.
 * Teletext cell = 6 × 10 source pixels (5 px glyph + 1 px right gap, 9 glyph rows + 1 empty below).
 * Double height: the 10-row cell is scaled to 20 rows.
 *
 * English G0 national option subset applies (see apps/tv/assets/g0-english-bedstead.json).
 * Non-ASCII substitutions: 0x23=£, 0x5B=←, 0x5C=½, 0x5D=→, 0x5E=↑, 0x5F=#,
 *   0x60=—, 0x7B=¼, 0x7C=‖, 0x7D=¾, 0x7E=÷, 0x7F=solid block.
 */

// Import the Bedstead glyph table at build time (Vite/vitest JSON import).
// biome-ignore lint/style/useNodejsImportProtocol: JSON import
import glyphData from "../../assets/g0-english-bedstead.json";

/** Pre-built lookup table: code 0x20–0x7F → 9-element row array. */
const GLYPH_TABLE: Map<number, readonly number[]> = new Map();

// The JSON has a "glyphs" object keyed by uppercase hex string.
const glyphs = (glyphData as { glyphs: Record<string, number[]> }).glyphs;

for (const [hexKey, rows] of Object.entries(glyphs)) {
  const code = Number.parseInt(hexKey, 16);
  if (code >= 0x20 && code <= 0x7f && Array.isArray(rows) && rows.length === 9) {
    GLYPH_TABLE.set(code, rows as number[]);
  }
}

/**
 * Return the 9-row bitmap for a G0 character code.
 * Each element is a 5-bit row bitmask (bit 4 = leftmost pixel).
 *
 * @param code Character code 0x20–0x7F
 * @throws RangeError if code is outside the G0 range
 * @throws Error if the glyph is missing from the table
 */
export function getGlyph(code: number): readonly number[] {
  if (!Number.isInteger(code) || code < 0x20 || code > 0x7f) {
    throw new RangeError(
      `getGlyph: code ${code} (0x${code.toString(16)}) is outside G0 range 0x20–0x7F`
    );
  }
  const bitmap = GLYPH_TABLE.get(code);
  if (!bitmap) {
    throw new Error(
      `getGlyph: no glyph found for code ${code} (0x${code.toString(16)})`
    );
  }
  return bitmap;
}

/**
 * True if a glyph is available for the given code.
 * Use this as a guard to avoid catching exceptions in the renderer hot path.
 */
export function hasGlyph(code: number): boolean {
  return GLYPH_TABLE.has(code);
}
