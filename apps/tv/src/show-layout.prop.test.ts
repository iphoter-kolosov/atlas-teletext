/**
 * T-SHOW-01 (REQ-SHOW-002, REQ-SHOW-003): properties of showLayout.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MIN_CELL_H, SHOW_BEZEL, SHOW_BEZEL_PHONE, showBezel, showLayout } from "./show-layout.js";

const viewport = fc.record({
  vw: fc.integer({ min: 1, max: 4000 }),
  vh: fc.integer({ min: 1, max: 3000 }),
  remoteH: fc.integer({ min: 0, max: 600 }),
});

describe("T-SHOW-01: showLayout properties", () => {
  it("never wider than the viewport, always a positive whole-pixel size", () => {
    fc.assert(
      fc.property(viewport, ({ vw, vh, remoteH }) => {
        const r = showLayout(vw, vh, remoteH, showBezel(vw));
        expect(r.cssW).toBeLessThanOrEqual(vw);
        expect(r.cssW).toBeGreaterThanOrEqual(1);
        expect(r.cssH).toBeGreaterThanOrEqual(1);
        expect(Number.isInteger(r.cssW)).toBe(true);
        expect(Number.isInteger(r.cssH)).toBe(true);
      }),
      { numRuns: 500 }
    );
  });

  it("25 whole-pixel rows whenever cells of MIN_CELL_H fit; the largest such cell (REQ-SHOW-026)", () => {
    fc.assert(
      fc.property(viewport, ({ vw, vh, remoteH }) => {
        const r = showLayout(vw, vh, remoteH);
        const availW = Math.max(1, Math.floor(vw) - 2 * SHOW_BEZEL);
        const availH = vh - remoteH - 2 * SHOW_BEZEL;
        const fits = (cellH: number): boolean =>
          25 * cellH <= availH && Math.round((25 * cellH * 4) / 3) <= availW;
        if (fits(MIN_CELL_H)) {
          expect(r.cssH % 25).toBe(0);
          const cellH = r.cssH / 25;
          expect(fits(cellH)).toBe(true);
          expect(fits(cellH + 1)).toBe(false);
          expect(r.cssW).toBe(Math.round((r.cssH * 4) / 3));
        }
      })
    );
  });

  it("fits the available height when height is not the minimum-scale clamp", () => {
    fc.assert(
      fc.property(viewport, ({ vw, vh, remoteH }) => {
        const bezel = showBezel(vw);
        const availH = vh - remoteH - 2 * bezel;
        const r = showLayout(vw, vh, remoteH, bezel);
        if (availH >= 500 * 0.25) {
          expect(r.cssH).toBeLessThanOrEqual(Math.ceil(availH) + 1); // +1: rounding of a fractional scale
        }
      }),
      { numRuns: 500 }
    );
  });

  it("phones with a tall viewport: the glass is within one cell of the full width", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 320, max: 480 }),
        fc.integer({ min: 900, max: 1400 }),
        (vw, vh) => {
          const r = showLayout(vw, vh, 300, SHOW_BEZEL_PHONE);
          expect(r.cssW).toBeLessThanOrEqual(vw - 2 * SHOW_BEZEL_PHONE);
          expect(vw - 2 * SHOW_BEZEL_PHONE - r.cssW).toBeLessThanOrEqual(34);
        }
      )
    );
  });

  it("is monotonic: a taller window never gives a smaller screen", () => {
    fc.assert(
      fc.property(viewport, fc.integer({ min: 0, max: 500 }), ({ vw, vh, remoteH }, extra) => {
        const a = showLayout(vw, vh, remoteH, SHOW_BEZEL);
        const b = showLayout(vw, vh + extra, remoteH, SHOW_BEZEL);
        expect(b.scale).toBeGreaterThanOrEqual(a.scale);
      }),
      { numRuns: 300 }
    );
  });
});
