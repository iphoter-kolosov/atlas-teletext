/**
 * Clock updater — paints only columns 32–39 of row 0.
 * Does NOT call computeScreenModel or renderer.paint — only paintClockCells.
 * Satisfies REQ-HDR-004 (clock repaints without a full page re-render).
 *
 * Defect fix 2026-11-06 (clock vanished after the 4:3 pass):
 *   The clock paints directly into row 0 cols 32–39, but App.repaint() repaints
 *   the whole page (including row 0 cols 32–39) and FLASH_TICK fires repaint()
 *   every 500 ms — so the clock was overwritten within half a second of every
 *   tick and was effectively never visible. The fix exposes `paintClock(...)`
 *   so App.repaint() can repaint the clock immediately after every full paint,
 *   keeping the clock always on top. See clock.test.ts "survives a full repaint".
 */
import type { CellDisplay, Colour } from "@atlas/teletext";
import type { CanvasRenderer } from "./canvas-renderer.js";
import type { TvState } from "../state/tv-state.js";

/** Budapest time zone per product requirements. */
const TIMEZONE = "Europe/Budapest";

/**
 * Clock foreground colour. REQ-HDR-001: the header clock is yellow (top right).
 * Kept as a named constant so the colour is asserted in tests and cannot drift.
 */
export const CLOCK_FG: Colour = "yellow";

/** Format a Date as "HH:MM:SS" in the Budapest time zone. */
export function formatClock(date: Date): string {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  return fmt.format(date);
}

/**
 * Build 8 CellDisplay cells for the clock area (columns 32–39 of row 0).
 * When HOLD is active, paints "HOLD    " (8 chars).
 * Otherwise paints the formatted clock "HH:MM:SS".
 */
export function buildClockCells(text: string, fg: Colour = CLOCK_FG, bg: Colour = "black"): readonly CellDisplay[] {
  // Clamp to exactly 8 characters.
  const padded = text.slice(0, 8).padEnd(8, " ");
  return Array.from({ length: 8 }, (_, i) => ({
    glyph: padded.charCodeAt(i),
    fg,
    bg,
    flash: false,
    height: "normal" as const,
    mosaicMode: "contiguous" as const,
    holdMosaics: false,
    isMosaic: false,
    conceal: false,
  }));
}

/** The 8-char string shown when HOLD is active. */
export const HOLD_TEXT = "HOLD    ";

/**
 * Current clock text for the given state: "HOLD    " while held, otherwise the
 * live Budapest time. `now` defaults to the current time (injectable for tests).
 */
export function clockText(state: TvState, now: Date = new Date()): string {
  return state.hold ? HOLD_TEXT : formatClock(now);
}

/**
 * Paint the clock area (row 0, cols 32–39) once, from the given state.
 *
 * This is the single source of truth for clock painting. It is called by the
 * per-second interval in `startClock` AND by App.repaint() after every full
 * page paint, so the clock is never left overwritten by a page repaint.
 */
export function paintClock(renderer: CanvasRenderer, state: TvState, now: Date = new Date()): void {
  renderer.paintClockCells(buildClockCells(clockText(state, now)));
}

/**
 * Start the clock: update columns 32–39 of row 0 every second.
 * Returns an unsubscribe / stop function.
 */
export function startClock(renderer: CanvasRenderer, state: TvState): () => void {
  function tick(): void {
    paintClock(renderer, state);
  }

  tick(); // paint immediately
  const id = setInterval(tick, 1000);
  return () => clearInterval(id);
}
