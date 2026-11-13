/**
 * Film mode helpers (tv-ui REQ-FILM-001, REQ-FILM-004).
 */
import { describe, expect, it } from "vitest";
import { FILM_MIN_INSET, filmScreenSize, isFilmMode } from "./film.js";

describe("isFilmMode", () => {
  it("is on only for film=1", () => {
    expect(isFilmMode("?film=1")).toBe(true);
    expect(isFilmMode("?lang=en&film=1")).toBe(true);
  });

  it("is off without the flag or with any other value", () => {
    for (const q of ["", "?", "?film=0", "?film=true", "?film=", "?films=1", "?FILM=1"]) {
      expect(isFilmMode(q)).toBe(false);
    }
  });
});

describe("filmScreenSize", () => {
  it("1920 × 1080: 35 × 42 px cells, 1400 × 1050 box, 15 px above and below", () => {
    expect(filmScreenSize(1920, 1080)).toEqual({
      cssW: 1400,
      cssH: 1050,
      cellW: 35,
      cellH: 42,
      offsetX: 260,
      offsetY: 15,
    });
  });

  it("1366 × 768: 25 × 30 px cells, 1000 × 750 box, 9 px above and below", () => {
    expect(filmScreenSize(1366, 768)).toEqual({
      cssW: 1000,
      cssH: 750,
      cellW: 25,
      cellH: 30,
      offsetX: 183,
      offsetY: 9,
    });
  });

  it("1280 × 720: the cell width is rounded down, the height follows to stay 4:3", () => {
    const s = filmScreenSize(1280, 720);
    expect([s.cssW, s.cssH]).toEqual([920, 675]);
    expect([s.offsetX, s.offsetY]).toEqual([180, 22]);
  });

  it("is limited by the width on a window narrower than 4:3", () => {
    const s = filmScreenSize(1000, 1080);
    expect([s.cssW, s.cssH, s.offsetX]).toEqual([1000, 750, 0]);
    expect(s.offsetY).toBe(165);
  });

  it("always uses whole-pixel cells and integer offsets, inside the window with the inset", () => {
    for (const [w, h] of [
      [1920, 1080],
      [1366, 768],
      [1280, 720],
      [1000, 1080],
      [800, 600],
      [2560, 1440],
      [1921, 1081],
      [1365, 767],
    ] as const) {
      const s = filmScreenSize(w, h);
      expect(s.cssW).toBe(40 * s.cellW);
      expect(s.cssH).toBe(25 * s.cellH);
      expect(Number.isInteger(s.offsetX) && Number.isInteger(s.offsetY)).toBe(true);
      expect(s.offsetX).toBeGreaterThanOrEqual(0);
      expect(s.offsetX + s.cssW).toBeLessThanOrEqual(w);
      expect(s.offsetY).toBeGreaterThanOrEqual(FILM_MIN_INSET);
      expect(s.offsetY + s.cssH).toBeLessThanOrEqual(h - FILM_MIN_INSET);
    }
  });

  it("rejects a zero or negative viewport", () => {
    expect(() => filmScreenSize(0, 1080)).toThrow(RangeError);
    expect(() => filmScreenSize(1920, -1)).toThrow(RangeError);
  });

  it("rejects a window too small for one pixel per cell, with no silent fallback", () => {
    expect(() => filmScreenSize(1920, 20)).toThrow(RangeError);
    expect(() => filmScreenSize(30, 1080)).toThrow(RangeError);
  });
});
