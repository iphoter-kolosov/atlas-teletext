/**
 * Accessible screen mirror — a visually hidden DOM element that exposes
 * the teletext page content to screen readers.
 *
 * REQ-SCR-009: role="region", aria-label="Teletext page", kept in sync with page.
 */
import type { TeletextPage } from "@atlas/teletext";
import { screenReaderText } from "@atlas/teletext";

export interface ScreenMirror {
  /** The hidden DOM element. Mount it in the document. */
  el: HTMLElement;
  /** Update the mirror text when the displayed page changes. */
  update(page: TeletextPage): void;
}

/**
 * Create a visually hidden screen-reader mirror element.
 * Mount `el` in the document; call `update` whenever the page changes.
 */
export function createScreenMirror(): ScreenMirror {
  const el = document.createElement("div");
  el.setAttribute("role", "region");
  el.setAttribute("aria-label", "Teletext page");
  el.setAttribute("aria-live", "polite");

  // Visually hidden — off-screen, not display:none so screen readers can read it.
  el.style.cssText = [
    "position: absolute",
    "left: -9999px",
    "width: 1px",
    "height: 1px",
    "overflow: hidden",
    "white-space: pre",
    "font-family: monospace",
  ].join("; ");

  function update(page: TeletextPage): void {
    el.textContent = screenReaderText(page);
  }

  return { el, update };
}
