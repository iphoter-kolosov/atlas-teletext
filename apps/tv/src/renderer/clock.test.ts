/**
 * Unit tests for the clock updater.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOLD_TEXT, buildClockCells, formatClock, startClock } from "./clock.js";
import type { TvState } from "../state/tv-state.js";
import { initialState } from "../state/tv-state.js";

describe("formatClock", () => {
  it("returns a string of exactly 8 characters", () => {
    const result = formatClock(new Date("2026-11-01T12:00:00Z"));
    expect(result).toHaveLength(8);
  });

  it("has format HH:MM:SS (digits and colons at correct positions)", () => {
    const result = formatClock(new Date("2026-11-01T12:00:00Z"));
    expect(result).toMatch(/^\d{2}:\d{2}:\d{2}$/);
  });
});

describe("buildClockCells", () => {
  it("returns exactly 8 cells", () => {
    const cells = buildClockCells("12:34:56");
    expect(cells).toHaveLength(8);
  });

  it("cell glyphs match ASCII codes of the text", () => {
    const cells = buildClockCells("12:34:56");
    const text = "12:34:56";
    for (let i = 0; i < 8; i++) {
      expect(cells[i]?.glyph).toBe(text.charCodeAt(i));
    }
  });

  it("truncates text longer than 8 characters", () => {
    const cells = buildClockCells("123456789");
    expect(cells).toHaveLength(8);
  });

  it("pads text shorter than 8 characters with spaces", () => {
    const cells = buildClockCells("HI");
    expect(cells).toHaveLength(8);
    // Last 6 cells should be spaces (0x20)
    for (let i = 2; i < 8; i++) {
      expect(cells[i]?.glyph).toBe(0x20);
    }
  });
});

describe("HOLD_TEXT", () => {
  it("is exactly 8 characters", () => {
    expect(HOLD_TEXT).toHaveLength(8);
  });

  it("starts with HOLD", () => {
    expect(HOLD_TEXT.startsWith("HOLD")).toBe(true);
  });
});

describe("startClock", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.restoreAllMocks(); });

  it("calls paintClockCells every second, not paint", () => {
    const state: TvState = initialState();
    const paintClockCells = vi.fn();
    const paint = vi.fn();

    const renderer = { paintClockCells, paint } as unknown as import("./canvas-renderer.js").CanvasRenderer;
    const stop = startClock(renderer, state);

    // Initial tick already happened
    expect(paintClockCells).toHaveBeenCalledTimes(1);
    expect(paint).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(paintClockCells).toHaveBeenCalledTimes(2);
    expect(paint).not.toHaveBeenCalled();

    vi.advanceTimersByTime(2000);
    expect(paintClockCells).toHaveBeenCalledTimes(4);
    expect(paint).not.toHaveBeenCalled();

    stop();
  });

  it("stop() cancels the interval", () => {
    const state: TvState = initialState();
    const paintClockCells = vi.fn();
    const renderer = { paintClockCells, paint: vi.fn() } as unknown as import("./canvas-renderer.js").CanvasRenderer;
    const stop = startClock(renderer, state);
    stop();
    vi.advanceTimersByTime(5000);
    expect(paintClockCells).toHaveBeenCalledTimes(1); // only the initial tick
  });

  it("paints HOLD text when state.hold is true", () => {
    const state: TvState = { ...initialState(), hold: true };
    const paintClockCells = vi.fn();
    const renderer = { paintClockCells, paint: vi.fn() } as unknown as import("./canvas-renderer.js").CanvasRenderer;
    const stop = startClock(renderer, state);
    const cells = paintClockCells.mock.calls[0]?.[0] as ReturnType<typeof buildClockCells>;
    const text = cells?.map((c) => String.fromCharCode(c.glyph)).join("");
    expect(text?.startsWith("HOLD")).toBe(true);
    stop();
  });
});
