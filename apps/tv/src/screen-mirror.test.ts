/**
 * Unit tests for the screen mirror.
 */
import { describe, expect, it } from "vitest";
import { ABSENT_LINK, makeEmptyRow, makePageAddress } from "@atlas/teletext";
import type { TeletextPage } from "@atlas/teletext";
import { createScreenMirror } from "./screen-mirror.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makePageWithText(rowTexts: Partial<Record<number, string>>): TeletextPage {
  const addrResult = makePageAddress(1, 0, 0);
  if (!addrResult.ok) throw new Error("bad address");

  const rows = Array.from({ length: 25 }, (_, i) => {
    const text = rowTexts[i];
    if (!text) return makeEmptyRow();
    const cells = Array.from({ length: 40 }, (_x, c) =>
      c < text.length ? text.charCodeAt(c) : 0x20
    );
    return { cells, isDoubleHeightShadow: false };
  });

  return {
    address: addrResult.value,
    rows,
    fastextLinks: Array.from({ length: 6 }, () => ABSENT_LINK),
    cycleTime: 8,
    pageStatus: 0x8000,
    subcode: 0,
    region: 0,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("createScreenMirror", () => {
  it("creates an element with correct ARIA attributes", () => {
    const { el } = createScreenMirror();
    expect(el.getAttribute("role")).toBe("region");
    expect(el.getAttribute("aria-label")).toBe("Teletext page");
    expect(el.getAttribute("aria-live")).toBe("polite");
  });

  it("update sets textContent containing the page text", () => {
    const { el, update } = createScreenMirror();
    const page = makePageWithText({ 1: "HELLO WORLD" });
    update(page);
    expect(el.textContent).toContain("HELLO WORLD");
  });

  it("update with an empty page results in empty or whitespace textContent", () => {
    const { el, update } = createScreenMirror();
    const addrResult = makePageAddress(1, 0, 0);
    if (!addrResult.ok) throw new Error("bad address");
    const emptyPage: TeletextPage = {
      address: addrResult.value,
      rows: Array.from({ length: 25 }, () => makeEmptyRow()),
      fastextLinks: Array.from({ length: 6 }, () => ABSENT_LINK),
      cycleTime: 8,
      pageStatus: 0x8000,
      subcode: 0,
      region: 0,
    };
    update(emptyPage);
    expect((el.textContent ?? "").trim()).toBe("");
  });

  it("update replaces previous content", () => {
    const { el, update } = createScreenMirror();
    update(makePageWithText({ 1: "FIRST" }));
    expect(el.textContent).toContain("FIRST");
    update(makePageWithText({ 1: "SECOND" }));
    expect(el.textContent).toContain("SECOND");
    expect(el.textContent).not.toContain("FIRST");
  });

  it("element is visually hidden (positioned off screen)", () => {
    const { el } = createScreenMirror();
    expect(el.style.position).toBe("absolute");
    expect(el.style.left).toBe("-9999px");
  });
});
