/**
 * Film mode helpers (tv-ui REQ-FILM-001, REQ-FILM-004).
 */
import { describe, expect, it } from "vitest";
import { filmScreenSize, isFilmMode } from "./film.js";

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
  it("fills the full height at 4:3 on a 16:9 window", () => {
    expect(filmScreenSize(1920, 1080)).toEqual({ cssW: 1440, cssH: 1080 });
    expect(filmScreenSize(1280, 720)).toEqual({ cssW: 960, cssH: 720 });
  });

  it("is limited by the width on a window narrower than 4:3", () => {
    expect(filmScreenSize(1000, 1080)).toEqual({ cssW: 1000, cssH: 750 });
  });

  it("rejects a zero or negative viewport", () => {
    expect(() => filmScreenSize(0, 1080)).toThrow(RangeError);
    expect(() => filmScreenSize(1920, -1)).toThrow(RangeError);
  });
});
