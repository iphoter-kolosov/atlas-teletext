/**
 * Keyboard binding handler.
 * Maps keys from REQ-REMOTE-002 to TvEvents.
 */
import type { TvStateBus, TvEvent } from "../state/tv-state.js";

const KEY_MAP: Record<string, TvEvent> = {
  "0": { type: "DIGIT_ENTERED", digit: "0" },
  "1": { type: "DIGIT_ENTERED", digit: "1" },
  "2": { type: "DIGIT_ENTERED", digit: "2" },
  "3": { type: "DIGIT_ENTERED", digit: "3" },
  "4": { type: "DIGIT_ENTERED", digit: "4" },
  "5": { type: "DIGIT_ENTERED", digit: "5" },
  "6": { type: "DIGIT_ENTERED", digit: "6" },
  "7": { type: "DIGIT_ENTERED", digit: "7" },
  "8": { type: "DIGIT_ENTERED", digit: "8" },
  "9": { type: "DIGIT_ENTERED", digit: "9" },
  r: { type: "FASTEXT_PRESSED", key: 0 },
  R: { type: "FASTEXT_PRESSED", key: 0 },
  g: { type: "FASTEXT_PRESSED", key: 1 },
  G: { type: "FASTEXT_PRESSED", key: 1 },
  y: { type: "FASTEXT_PRESSED", key: 2 },
  Y: { type: "FASTEXT_PRESSED", key: 2 },
  c: { type: "FASTEXT_PRESSED", key: 3 },
  C: { type: "FASTEXT_PRESSED", key: 3 },
  i: { type: "INDEX_PRESSED" },
  I: { type: "INDEX_PRESSED" },
  "/": { type: "REVEAL_PRESSED" },
  "?": { type: "REVEAL_PRESSED" },
  h: { type: "HOLD_PRESSED" },
  H: { type: "HOLD_PRESSED" },
};

/**
 * Attach keyboard event listeners to the window.
 * Returns an unsubscribe function.
 */
export function attachKeyboard(win: Window, bus: TvStateBus): () => void {
  function onKeyDown(e: KeyboardEvent): void {
    // Don't steal keyboard events from input elements.
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
      return;
    }
    const event = KEY_MAP[e.key];
    if (event) {
      e.preventDefault();
      bus.emit(event);
    }
  }

  win.addEventListener("keydown", onKeyDown);
  return () => win.removeEventListener("keydown", onKeyDown);
}
