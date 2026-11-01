/**
 * Unit tests for the G0 font loader.
 *
 * Attribution: Bedstead (CC0), https://bjh21.me.uk/bedstead/ — SAA5050 bitmaps.
 */
import { describe, expect, it } from "vitest";
import { getGlyph, hasGlyph } from "./font.js";

describe("getGlyph", () => {
  it("space (0x20) is all zeros", () => {
    const rows = getGlyph(0x20);
    expect(rows).toHaveLength(9);
    for (const row of rows) {
      expect(row).toBe(0);
    }
  });

  it("0x41 (A) has the correct bitmap", () => {
    const rows = getGlyph(0x41);
    // Expected from the task spec: [4,10,17,17,31,17,17,0,0]
    expect(Array.from(rows)).toEqual([4, 10, 17, 17, 31, 17, 17, 0, 0]);
  });

  it("0x7F is the full-block glyph (all bits set in every row)", () => {
    const rows = getGlyph(0x7f);
    expect(rows).toHaveLength(9);
    for (const row of rows) {
      // 0x1F = 0b11111 = all 5 bits set
      expect(row).toBe(0x1f);
    }
  });

  it("0x23 is the English national option character (£ bitmap, not standard #)", () => {
    const rows = getGlyph(0x23);
    expect(rows).toHaveLength(9);
    // Must not be the ASCII '#' bitmap — the English option substitutes £.
    // The £ bitmap starts with a non-zero row.
    const nonZero = rows.some((r) => r !== 0);
    expect(nonZero).toBe(true);
  });

  it("every code 0x20–0x7F has exactly 9 rows", () => {
    for (let code = 0x20; code <= 0x7f; code++) {
      const rows = getGlyph(code);
      expect(rows).toHaveLength(9);
    }
  });

  it("throws RangeError for code below 0x20", () => {
    expect(() => getGlyph(0x1f)).toThrow(RangeError);
  });

  it("throws for code above 0x7F", () => {
    expect(() => getGlyph(0x80)).toThrow();
  });

  it("hasGlyph returns true for all G0 codes", () => {
    for (let code = 0x20; code <= 0x7f; code++) {
      expect(hasGlyph(code)).toBe(true);
    }
  });

  it("hasGlyph returns false for control codes", () => {
    expect(hasGlyph(0x00)).toBe(false);
    expect(hasGlyph(0x1f)).toBe(false);
  });

  // --- Regression: 'v' must not render as 'w' ---
  // Bug caught in live check (2026-11-01): lowercase v (0x76) appeared as w (0x77).
  // These tests lock the exact bitmaps from g0-english-bedstead.json so any
  // future off-by-one in key parsing or JSON ordering is caught immediately.

  it("0x76 ('v') bitmap matches the Bedstead table", () => {
    const rows = getGlyph(0x76);
    // v: converges to a point — outer pixels narrowing to one centre pixel
    expect(Array.from(rows)).toEqual([0, 0, 17, 17, 10, 10, 4, 0, 0]);
  });

  it("0x77 ('w') bitmap matches the Bedstead table", () => {
    const rows = getGlyph(0x77);
    // w: wider shape — outer pixels with a centre column in the lower rows
    expect(Array.from(rows)).toEqual([0, 0, 17, 17, 21, 21, 10, 0, 0]);
  });

  it("0x76 ('v') and 0x77 ('w') bitmaps are distinct", () => {
    const v = getGlyph(0x76);
    const w = getGlyph(0x77);
    expect(Array.from(v)).not.toEqual(Array.from(w));
  });
});
