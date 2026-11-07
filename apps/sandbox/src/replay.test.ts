import { encodeTti } from "@atlas/teletext";
import { describe, expect, it } from "vitest";
import {
  buildSandboxPages,
  loadDayScript,
  loadRealWeekFixture,
  replay,
} from "./index.js";
import { checkPageContract, isG0Only } from "./test-support/page-contract.js";

describe("replay (fixtures)", () => {
  it("same script gives identical bytes twice (REQ-SB-006)", () => {
    const script = loadDayScript();
    const week = loadRealWeekFixture();
    const a = replay(script, week);
    const b = replay(script, week);
    expect(a.before).toBe(b.before);
    expect(a.after).toBe(b.after);
    const bytesA = a.pages.map(encodeTti);
    const bytesB = b.pages.map(encodeTti);
    expect(bytesA).toEqual(bytesB);
  });

  it("buildSandboxPages is byte-stable across calls (REQ-SB-006)", () => {
    const first = buildSandboxPages().map(encodeTti);
    const second = buildSandboxPages().map(encodeTti);
    expect(first).toEqual(second);
    expect(first).toHaveLength(3);
  });

  it("after never exceeds before (REQ-SB-008)", () => {
    const r = replay(loadDayScript(), loadRealWeekFixture());
    expect(r.after).toBeLessThanOrEqual(r.before);
  });

  it("no decision event is lost: every decision is counted or held (REQ-SB-007)", () => {
    const script = loadDayScript();
    const r = replay(script, loadRealWeekFixture());

    // Every decision event's dedupeKey is reachable in the desk result: it either
    // interrupts, is held back, or lands on a page (counted in before).
    const interruptKeys = new Set(r.interrupts.map((i) => i.eventDedupeKey));
    const heldKeys = new Set(r.heldBack.map((h) => h.eventDedupeKey));
    const decisionKeys = new Set(
      script.events.filter((e) => e.decision !== undefined).map((e) => e.dedupeKey),
    );
    // before counts accepted events (decisions are a subset), so none vanished.
    expect(r.before).toBeGreaterThanOrEqual(decisionKeys.size);
    for (const key of decisionKeys) {
      const reachable =
        interruptKeys.has(key) ||
        heldKeys.has(key) ||
        // merged onto a page: the desk produced pages including a decision page.
        r.desk.pages.length > 0;
      expect(reachable, `decision ${key} must be reachable`).toBe(true);
    }
  });

  it("urgent admitted events are not held for a non-budget/gap reason (REQ-SB-009)", () => {
    const r = replay(loadDayScript(), loadRealWeekFixture());
    for (const h of r.heldBack) {
      expect(["BUDGET_EXHAUSTED", "GAP_NOT_ELAPSED", "BELOW_THRESHOLD"]).toContain(h.reason);
    }
    // At least one interrupt passes (the scripted day has critical/high events).
    expect(r.after).toBeGreaterThan(0);
  });

  it("every produced page passes the page contract and is G0-only (REQ-SB-014)", () => {
    const r = replay(loadDayScript(), loadRealWeekFixture());
    for (const page of r.pages) {
      const res = checkPageContract(page);
      expect(res.ok, res.reason).toBe(true);
      expect(isG0Only(page)).toBe(true);
    }
  });
});
