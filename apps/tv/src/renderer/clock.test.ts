/**
 * Unit tests for the clock updater.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type CellDisplay,
  computeScreenModel,
  decodeTti,
} from "@atlas/teletext";
import {
  CLOCK_FG,
  HOLD_TEXT,
  buildClockCells,
  formatClock,
  paintClock,
  startClock,
} from "./clock.js";
import { CELL_H, CELL_W, CanvasRenderer } from "./canvas-renderer.js";
import { COLOUR_MAP } from "./colours.js";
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

  it("defaults the foreground to the yellow clock colour (REQ-HDR-001)", () => {
    const cells = buildClockCells("12:34:56");
    expect(CLOCK_FG).toBe("yellow");
    for (const cell of cells) {
      expect(cell.fg).toBe("yellow");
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
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls paintClockCells every second, not paint", () => {
    const state: TvState = initialState();
    const paintClockCells = vi.fn();
    const paint = vi.fn();

    const renderer = { paintClockCells, paint } as unknown as CanvasRenderer;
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
    const renderer = { paintClockCells, paint: vi.fn() } as unknown as CanvasRenderer;
    const stop = startClock(renderer, state);
    stop();
    vi.advanceTimersByTime(5000);
    expect(paintClockCells).toHaveBeenCalledTimes(1); // only the initial tick
  });

  it("paints HOLD text when state.hold is true", () => {
    const state: TvState = { ...initialState(), hold: true };
    const paintClockCells = vi.fn();
    const renderer = { paintClockCells, paint: vi.fn() } as unknown as CanvasRenderer;
    const stop = startClock(renderer, state);
    const cells = paintClockCells.mock.calls[0]?.[0] as ReturnType<typeof buildClockCells>;
    const text = cells?.map((c) => String.fromCharCode(c.glyph)).join("");
    expect(text?.startsWith("HOLD")).toBe(true);
    stop();
  });
});

// ---------------------------------------------------------------------------
// Regression: clock survives a full page repaint (defect fix 2026-11-06).
//
// Before the fix, App.repaint() painted the whole page and did NOT repaint the
// clock afterwards. FLASH_TICK fires repaint() every 500 ms, so the full paint
// overwrote row 0 cols 32–39 (the clock area) and the clock was effectively
// never visible. The fix makes App.repaint() call paintClock() right after
// paint(). These tests pin that ordering at the renderer level: paint() alone
// leaves no clock in the header area, and paintClock() restores it on top.
// ---------------------------------------------------------------------------

interface RecordedFill {
  style: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function makeRecordingCanvas(): { canvas: HTMLCanvasElement; fills: RecordedFill[] } {
  const fills: RecordedFill[] = [];
  let currentStyle = "";
  const ctx = {
    get fillStyle() {
      return currentStyle;
    },
    set fillStyle(s: string) {
      currentStyle = s;
    },
    fillRect(x: number, y: number, w: number, h: number) {
      fills.push({ style: currentStyle, x, y, w, h });
    },
  } as unknown as CanvasRenderingContext2D;
  const canvas = {
    width: 0,
    height: 0,
    style: { width: "", height: "", imageRendering: "" },
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
  return { canvas, fills };
}

// A page whose header row (row 0) fills cols 32–39 with a non-yellow glyph "X"
// in the default white foreground — i.e. whatever the page itself draws there.
const headerFiller = `${" ".repeat(32)}XXXXXXXX`;
const CLOCK_PAGE_TTI = `PN,10000\nPS,8000\nCT,8,T\nOL,0,${headerFiller}\n`;

/** Fills landing inside row 0, columns 32–39 (the clock area), in native px. */
function clockAreaFills(fills: readonly RecordedFill[]): RecordedFill[] {
  const xMin = 32 * CELL_W;
  const xMax = 40 * CELL_W;
  return fills.filter((f) => f.y >= 0 && f.y < CELL_H && f.x >= xMin && f.x < xMax);
}

describe("clock survives a full page repaint", () => {
  function loadClockPage() {
    const res = decodeTti(CLOCK_PAGE_TTI);
    expect(res.ok).toBe(true);
    if (!res.ok) throw new Error("decode failed");
    const page = res.value[0];
    expect(page).toBeDefined();
    if (!page) throw new Error("no page");
    const model: readonly (readonly CellDisplay[])[] = computeScreenModel(page);
    return model;
  }

  it("paint() alone draws no yellow in the clock area (documents the bug)", () => {
    const model = loadClockPage();
    const { canvas, fills } = makeRecordingCanvas();
    const renderer = new CanvasRenderer();
    renderer.mount(canvas, 480, 500);

    renderer.paint(model, false, true);

    const yellow = COLOUR_MAP.yellow;
    const clockFills = clockAreaFills(fills);
    expect(clockFills.some((f) => f.style === yellow)).toBe(false);
  });

  it("paintClock() after paint() puts the yellow clock on top, uncovered", () => {
    const model = loadClockPage();
    const { canvas, fills } = makeRecordingCanvas();
    const renderer = new CanvasRenderer();
    renderer.mount(canvas, 480, 500);

    renderer.paint(model, false, true);
    // The fix: repaint the clock immediately after the full page paint.
    paintClock(renderer, initialState(), new Date("2026-11-06T09:08:07Z"));

    const yellow = COLOUR_MAP.yellow;
    const clockFills = clockAreaFills(fills);
    const yellowFills = clockFills.filter((f) => f.style === yellow);
    // Clock glyph strokes (yellow) must be present...
    expect(yellowFills.length).toBeGreaterThan(0);

    // ...and nothing from the page may be drawn in the clock area after the last
    // yellow stroke (i.e. the clock is on top, not clobbered).
    const lastYellow = yellowFills[yellowFills.length - 1] as RecordedFill;
    const lastYellowIdx = fills.lastIndexOf(lastYellow);
    const afterInClockArea = clockAreaFills(fills.slice(lastYellowIdx + 1));
    expect(afterInClockArea.length).toBe(0);
  });
});
