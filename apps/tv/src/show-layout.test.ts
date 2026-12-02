/**
 * REQ-SHOW-002 / REQ-SHOW-003: showLayout(vw, vh, remoteH) — pure screen maths.
 */
import { describe, expect, it } from "vitest";
import {
  SHOW_BEZEL,
  SHOW_BEZEL_PHONE,
  SHOW_CHIN,
  SHOW_GAP,
  showBezel,
  showLayout,
} from "./show-layout.js";

/** What App passes as remoteH: remote height + gap + chin. */
const below = (remote: number): number => remote + SHOW_GAP + SHOW_CHIN;

describe("showLayout", () => {
  it("1920 × 1080 with a 0 px remote: scale 2 → 1333 × 1000 (whole pixels, 4:3)", () => {
    expect(showLayout(1920, 1080, below(0))).toEqual({ scale: 2, cssW: 1333, cssH: 1000 });
  });

  it("1536 × 735 with a 56 px remote strip: 25 rows of 24 px → 800 × 600 (REQ-SHOW-026)", () => {
    const r = showLayout(1536, 735, below(56));
    // availH = 735 − 56 − 12 − 18 − 36 = 613 → cellH = floor(613 / 25) = 24
    expect(r).toEqual({ scale: 600 / 500, cssW: 800, cssH: 600 });
    expect(r.cssH + 2 * SHOW_BEZEL + below(56)).toBeLessThanOrEqual(735);
  });

  it("the screen height is always 25 whole-pixel rows, the largest that fits the height", () => {
    // availH = 1100 − 36 − 30 = 1034 → cellH 41 → 1025
    expect(showLayout(3000, 1100, 30).cssH).toBe(1025);
    expect(showLayout(3000, 1566, 30).cssH).toBe(1500); // cellH 60: the old 3× is a special case
    expect(showLayout(3000, 1565, 30).cssH).toBe(1475);
  });

  it("the width can be the limit: the largest whole-pixel cell whose 4:3 width fits", () => {
    // availW = 1400 − 36 = 1364 → cssH ≤ 1023 → cellH 40 → 1000 × 1333
    expect(showLayout(1400, 3000, 30)).toEqual({ scale: 2, cssW: 1333, cssH: 1000 });
    // availW = 1300 − 36 = 1264 → cssH ≤ 948 → cellH 37 → 925 × 1233
    expect(showLayout(1300, 3000, 30)).toEqual({ scale: 925 / 500, cssW: 1233, cssH: 925 });
  });

  it("the rounded 4:3 width counts: 1333.33 px fits into 1333 px", () => {
    expect(showLayout(1369, 3000, 30)).toEqual({ scale: 2, cssW: 1333, cssH: 1000 });
    expect(showLayout(1368, 3000, 30).cssH).toBe(975);
  });

  it("phone 390 × 844: whole-pixel cells, nearly full width (minus the bezel)", () => {
    const bezel = showBezel(390);
    expect(bezel).toBe(SHOW_BEZEL_PHONE);
    const r = showLayout(390, 844, below(230), bezel);
    // availW = 374 → cssH ≤ 280.5 → cellH 11 → 275 × 367
    expect(r).toEqual({ scale: 275 / 500, cssW: 367, cssH: 275 });
    expect(390 - 2 * bezel - r.cssW).toBeLessThan(Math.ceil((25 * 4) / 3)); // within one cell of full width
  });

  it("phone: the screen keeps the 4:3 shape (±1 px rounding)", () => {
    const r = showLayout(390, 844, below(230), SHOW_BEZEL_PHONE);
    expect(Math.abs(r.cssW / r.cssH - 4 / 3)).toBeLessThan(0.01);
  });

  it("a short, wide window shrinks to fit the height instead of overflowing it", () => {
    const r = showLayout(1536, 500, below(110));
    expect(r.scale).toBeLessThan(1);
    expect(r.cssH + 2 * SHOW_BEZEL + below(110)).toBeLessThanOrEqual(500 + 1);
  });

  it("never returns a scale below 0.25 when the height is the limit, and never a zero size", () => {
    const r = showLayout(1536, 100, below(400));
    expect(r.scale).toBe(0.25);
    expect(r.cssW).toBeGreaterThan(0);
    expect(r.cssH).toBeGreaterThan(0);
  });

  it("a viewport narrower than the bezel still never exceeds vw", () => {
    const r = showLayout(30, 800, 100, SHOW_BEZEL);
    expect(r.cssW).toBeLessThanOrEqual(30);
    expect(r.cssW).toBeGreaterThan(0);
  });

  it("rejects invalid input with a RangeError (no silent fallback)", () => {
    expect(() => showLayout(0, 800, 100)).toThrow(RangeError);
    expect(() => showLayout(800, Number.NaN, 100)).toThrow(RangeError);
    expect(() => showLayout(800, 800, -1)).toThrow(RangeError);
    expect(() => showLayout(0.5, 800, 100)).toThrow(RangeError);
  });
});

describe("showBezel", () => {
  it("is thin on phones (≤ 480 px) and full on wider screens", () => {
    expect(showBezel(480)).toBe(SHOW_BEZEL_PHONE);
    expect(showBezel(481)).toBe(SHOW_BEZEL);
    expect(showBezel(1536)).toBe(SHOW_BEZEL);
  });
});
