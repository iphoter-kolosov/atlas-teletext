/**
 * Unit tests for the mosaic rasteriser.
 * Uses an OffscreenCanvas (available in jsdom with the canvas package not needed
 * because we only test the ctx.fillRect calls via a mock).
 */
import { describe, expect, it, vi } from "vitest";
import { paintMosaic } from "./mosaic.js";

/** Build a mock CanvasRenderingContext2D that records fillRect calls. */
function mockCtx() {
  const calls: Array<{ style: string; x: number; y: number; w: number; h: number }> = [];
  let currentStyle = "";
  const ctx = {
    get fillStyle() { return currentStyle; },
    set fillStyle(s: string) { currentStyle = s; },
    fillRect(x: number, y: number, w: number, h: number) {
      calls.push({ style: currentStyle, x, y, w, h });
    },
    _calls: calls,
  };
  return ctx as unknown as CanvasRenderingContext2D & { _calls: typeof calls };
}

describe("paintMosaic", () => {
  const W = 12;
  const H = 20;

  it("0x7F (all 6 bits set) fills all 6 sextants with fg", () => {
    const ctx = mockCtx();
    paintMosaic(ctx, 0, 0, W, H, 0x7f, "#fff", "#000", false);
    // First call is the background fill
    const bgCall = ctx._calls[0];
    expect(bgCall?.style).toBe("#000");
    // Subsequent calls are the 6 fg sextants
    const fgCalls = ctx._calls.slice(1);
    expect(fgCalls).toHaveLength(6);
    for (const c of fgCalls) {
      expect(c.style).toBe("#fff");
    }
  });

  it("0x20 (no bits after strip) fills only background", () => {
    const ctx = mockCtx();
    paintMosaic(ctx, 0, 0, W, H, 0x20, "#fff", "#000", false);
    // Only the background rect should be drawn
    expect(ctx._calls).toHaveLength(1);
    expect(ctx._calls[0]?.style).toBe("#000");
  });

  it("separated mode draws fewer/smaller rects (1 px gap each side)", () => {
    const ctx = mockCtx();
    paintMosaic(ctx, 0, 0, W, H, 0x7f, "#fff", "#000", true);
    const fgCalls = ctx._calls.slice(1);
    expect(fgCalls).toHaveLength(6);
    // Each sextant is inset by 1 px on all sides relative to contiguous
    const ctxC = mockCtx();
    paintMosaic(ctxC, 0, 0, W, H, 0x7f, "#fff", "#000", false);
    const fgContiguous = ctxC._calls.slice(1);
    // At least one separated sextant should be strictly smaller than its contiguous counterpart
    const allSmaller = fgCalls.every((sc, i) => {
      const cc = fgContiguous[i];
      if (!cc) return false;
      return sc.w < cc.w || sc.h < cc.h;
    });
    expect(allSmaller).toBe(true);
  });

  it("bit 0x01 (top-left) is in the top-left quarter of the cell", () => {
    const ctx = mockCtx();
    // Only top-left bit set: 0x01 | 0x20 = 0x21
    paintMosaic(ctx, 0, 0, W, H, 0x21, "#fff", "#000", false);
    const fgCalls = ctx._calls.filter((c) => c.style === "#fff");
    expect(fgCalls).toHaveLength(1);
    const r = fgCalls[0];
    expect(r).toBeDefined();
    if (r) {
      expect(r.x).toBe(0);
      expect(r.y).toBe(0);
      // Width should be roughly half
      expect(r.w).toBeCloseTo(W / 2, 0);
    }
  });

  it("bit 0x40 (bottom-right) is in the bottom-right quarter of the cell", () => {
    const ctx = mockCtx();
    // Only bottom-right bit set: 0x40 | 0x20 = 0x60
    paintMosaic(ctx, 0, 0, W, H, 0x60, "#fff", "#000", false);
    const fgCalls = ctx._calls.filter((c) => c.style === "#fff");
    expect(fgCalls).toHaveLength(1);
    const r = fgCalls[0];
    expect(r).toBeDefined();
    if (r) {
      // Should start at the right half horizontally
      expect(r.x).toBeGreaterThan(0);
      // Should start in the bottom third vertically
      expect(r.y).toBeGreaterThan(Math.floor(H / 3));
    }
  });
});
