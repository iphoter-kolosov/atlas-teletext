/**
 * REQ-SHOW-004, 005, 006: guards on style.css. jsdom does no layout, so these read the stylesheet itself;
 * the real rendering is checked by e2e/show.test.ts.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const css = readFileSync(path.join(here, "style.css"), "utf8");
/** The stylesheet without comments, so words in comments cannot match. */
const code = css.replace(/\/\*[\s\S]*?\*\//g, "");

/** The body of the first rule whose selector list contains `selector` exactly. */
function rule(selector: string): string {
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (const m of code.matchAll(re)) {
    const selectors = (m[1] ?? "").split(",").map((s) => s.trim());
    if (selectors.includes(selector)) return m[2] ?? "";
  }
  throw new Error(`no rule for ${selector}`);
}

describe("style.css — show mode", () => {
  it("hides scrollbars everywhere (REQ-SHOW-004)", () => {
    expect(code).toMatch(/scrollbar-width:\s*none/);
    expect(code).toMatch(/::-webkit-scrollbar[^{]*\{[^}]*display:\s*none/);
  });

  it("never cuts text with an ellipsis (REQ-SHOW-004)", () => {
    expect(code).not.toMatch(/text-overflow/);
  });

  it("never scrolls sideways; scrolls vertically only (REQ-SHOW-004)", () => {
    const body = rule("html");
    expect(body).toMatch(/overflow-x:\s*hidden/);
    expect(body).toMatch(/overflow-y:\s*auto/);
  });

  it("has a rounded bezel, scanlines from repeating-linear-gradient at low opacity, a vignette and a glow (REQ-SHOW-005)", () => {
    expect(rule(".tv-set")).toMatch(/border-radius/);
    expect(rule(".tv-set")).toMatch(/box-shadow/);
    expect(rule(".screen-wrapper")).toMatch(/border-radius/);
    const scan = rule(".crt-scanlines");
    expect(scan).toMatch(/repeating-linear-gradient/);
    const opacity = /opacity:\s*([0-9.]+)/.exec(scan);
    expect(Number(opacity?.[1])).toBeGreaterThan(0);
    expect(Number(opacity?.[1])).toBeLessThanOrEqual(0.5);
    expect(rule(".crt-vignette")).toMatch(/radial-gradient/);
  });

  it("keeps the canvas crisp: pixelated, no CSS scaling of it (REQ-SHOW-005)", () => {
    const canvas = rule("#tv-screen");
    expect(canvas).toMatch(/image-rendering:\s*pixelated/);
    expect(canvas).not.toMatch(/transform|filter|zoom|scale/);
    expect(code).not.toMatch(/transform\s*:/);
  });

  it("turns scanlines off and stops every animation for reduced motion (REQ-SHOW-006)", () => {
    const m = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*)\}\s*$/.exec(code);
    expect(m).not.toBeNull();
    const block = m?.[1] ?? "";
    expect(block).toMatch(/animation:\s*none\s*!important/);
    expect(block).toMatch(/\.crt-scanlines\s*\{[^}]*display:\s*none/);
  });

  it("the lamp pulses only when lit, and is dark grey otherwise (REQ-SHOW-008)", () => {
    expect(rule(".on-air-lamp__dot")).toMatch(/#3a3d42/);
    expect(rule(".on-air-lamp--on .on-air-lamp__dot")).toMatch(/animation:\s*lamp-pulse/);
    expect(rule(".on-air-lamp--on .on-air-lamp__dot")).toMatch(/#ff2a2a/);
  });

  it("film mode drops the bezel and the overlays (REQ-SHOW-007)", () => {
    const film = rule(".tv-set--film");
    expect(film).toMatch(/padding:\s*0/);
    expect(film).toMatch(/box-shadow:\s*none/);
    expect(rule(".tv-set--film .tv-chin")).toMatch(/display:\s*none/);
  });

  it("the phone layout puts the keypad on 3 columns", () => {
    expect(code).toMatch(/@media \(max-width: 480px\)/);
    expect(code).toMatch(/grid-template-columns:\s*repeat\(3,\s*56px\)/);
  });
});
