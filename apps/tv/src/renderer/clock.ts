/**
 * Clock updater — paints only columns 32–39 of row 0 every second.
 * Does NOT call computeScreenModel or renderer.paint — only paintClockCells.
 * Satisfies REQ-HDR-004.
 */
import type { CellDisplay, Colour } from "@atlas/teletext";
import type { CanvasRenderer } from "./canvas-renderer.js";
import type { TvState } from "../state/tv-state.js";

/** Budapest time zone per product requirements. */
const TIMEZONE = "Europe/Budapest";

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
export function buildClockCells(text: string, fg: Colour = "white", bg: Colour = "black"): readonly CellDisplay[] {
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
  }));
}

/** The 8-char string shown when HOLD is active. */
export const HOLD_TEXT = "HOLD    ";

/**
 * Start the clock: update columns 32–39 of row 0 every second.
 * Returns an unsubscribe / stop function.
 */
export function startClock(renderer: CanvasRenderer, state: TvState): () => void {
  function tick(): void {
    const text = state.hold ? HOLD_TEXT : formatClock(new Date());
    const cells = buildClockCells(text);
    renderer.paintClockCells(cells);
  }

  tick(); // paint immediately
  const id = setInterval(tick, 1000);
  return () => clearInterval(id);
}
