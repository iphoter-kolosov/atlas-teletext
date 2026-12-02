import { describe, expect, it } from "vitest";
import { LIVE_KINDS, LIVE_PHASES } from "./contract.js";
import {
  COMMENTS,
  EVENT_TEMPLATES,
  KIND_LABEL,
  N,
  TEXT,
  allTemplates,
  commentLines,
  eventPhrase,
  vocabulary,
} from "./phrases.js";

const G0_UPPER = /^[A-Z0-9 .,:!/()+{}-]*$/;
/** Page 100 keeps the index's existing mixed-case style; every other template is upper case. */
const MIXED_CASE_INDEX_LABELS: readonly string[] = [TEXT.indexLabelOn, TEXT.indexLabelOff];

describe("phrases", () => {
  it("produces the example phrases from the brief", () => {
    expect(eventPhrase("asked", "signature", 3)).toBe("AGENT 3 ASKS FOR A SIGNATURE");
    expect(eventPhrase("done", "deploy", 12)).toBe("AGENT 12 DEPLOY DONE");
    expect(eventPhrase("asked", "incident", 7)).toBe("AGENT 7 RAISED AN INCIDENT");
  });

  it("has a template for every phase and kind", () => {
    for (const phase of LIVE_PHASES) {
      for (const kind of LIVE_KINDS) {
        expect(EVENT_TEMPLATES[phase][kind]).toContain("{n}");
        expect(KIND_LABEL[kind].length).toBeGreaterThan(0);
      }
    }
  });

  it("every live-page template is upper-case G0 with no placeholder besides {n}", () => {
    expect(N).toBe("{n}");
    for (const t of allTemplates()) {
      if (MIXED_CASE_INDEX_LABELS.includes(t)) continue;
      // The placeholder is lower case by design; check the text around it.
      const withoutPlaceholder = t.split(N).join("");
      expect(withoutPlaceholder, t).toMatch(G0_UPPER);
      expect(withoutPlaceholder, t).not.toMatch(/[{}]/);
    }
  });

  it("the page-100 labels are G0 and match the index style", () => {
    expect(TEXT.indexLabelOn).toBe("Atlas Live (on air)");
    expect(TEXT.indexLabelOff).toBe("Atlas Live (off air)");
    for (const t of MIXED_CASE_INDEX_LABELS) expect(t).toMatch(/^[A-Za-z ()]+$/);
  });

  it("an event phrase for agent 99 fits a board row after HH:MM (≤ 33 cells)", () => {
    for (const phase of LIVE_PHASES) {
      for (const kind of LIVE_KINDS) {
        expect(eventPhrase(phase, kind, 99).length).toBeLessThanOrEqual(33);
      }
    }
  });

  it("comment lines fit right of the portrait (≤ 25 cells, 40 - PORTRAIT_RESERVED_COLS)", () => {
    for (const situation of Object.keys(COMMENTS) as (keyof typeof COMMENTS)[]) {
      for (const line of commentLines(situation, 99)) {
        expect(line.length, line).toBeLessThanOrEqual(25);
      }
    }
  });

  it("privacy lines fit a coloured row (≤ 38 cells)", () => {
    for (const line of TEXT.privacyLines) expect(line.length).toBeLessThanOrEqual(38);
  });

  it("rejects an agent that is not an integer 1-99", () => {
    expect(() => eventPhrase("asked", "job", 0)).toThrow(RangeError);
    expect(() => eventPhrase("asked", "job", 100)).toThrow(RangeError);
    expect(() => eventPhrase("asked", "job", 1.5)).toThrow(RangeError);
  });

  it("vocabulary holds the template words and no digits", () => {
    const v = vocabulary();
    expect(v.has("SIGNATURE")).toBe(true);
    expect(v.has("ATLAS")).toBe(true);
    expect(v.has("IGOR")).toBe(false);
    expect([...v].every((w) => /^[A-Z]+$/.test(w))).toBe(true);
  });
});
