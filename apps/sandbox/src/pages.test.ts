import { decodeTti, encodeTti, formatPageAddress } from "@atlas/teletext";
import { describe, expect, it } from "vitest";
import { buildBeforeAfterPage, buildDayPage, buildRealWeekPage } from "./pages.js";
import type { RealWeek, ReplayScript } from "./script.js";
import { checkPageContract, isG0Only } from "./test-support/page-contract.js";

const DAY_START = 1790000000000;

const script: ReplayScript = {
  fictional: true,
  label: "test",
  dayStart: DAY_START,
  now: DAY_START + 24 * 3_600_000,
  policy: {
    maxInterruptionsPerDay: 3,
    interruptThreshold: "high",
    minGapMs: 1000,
    dayStart: DAY_START,
    priorInterrupts: [],
  },
  events: [
    {
      id: "a",
      agent: "bot",
      kind: "shop",
      title: "Order",
      body: "placed",
      urgency: "low",
      deadline: null,
      dedupeKey: "a",
      receivedAt: DAY_START + 2 * 3_600_000,
    },
    {
      id: "b",
      agent: "bot",
      kind: "system",
      title: "Deploy",
      body: "done",
      urgency: "normal",
      deadline: null,
      dedupeKey: "b",
      receivedAt: DAY_START + 2 * 3_600_000 + 60_000,
    },
  ],
};

const week: RealWeek = {
  source: "anonymised daily totals from a nightly friction audit; no names",
  days: [
    {
      day: "2026-10-24",
      signatureRequests: 20,
      byKind: { deploy: 18 },
      maxRepeatsOfOneAction: 15,
      humanHandCalls: 5,
      secretAsks: 9,
      emptyAgentAsks: 18,
    },
    {
      day: "2026-10-25",
      signatureRequests: 5,
      byKind: { deploy: 3 },
      maxRepeatsOfOneAction: 3,
      humanHandCalls: 3,
      secretAsks: 0,
      emptyAgentAsks: 3,
    },
  ],
};

describe("buildDayPage (300)", () => {
  it("is page 300 and passes the contract", () => {
    const page = buildDayPage(script);
    expect(formatPageAddress(page.address)).toBe("300");
    expect(checkPageContract(page).ok).toBe(true);
    expect(isG0Only(page)).toBe(true);
  });

  it("header names the page", () => {
    const page = buildDayPage(script);
    const header = decodeTti(encodeTti(page)).ok
      ? rowText(page, 0)
      : "";
    expect(header).toContain("300");
    expect(header).toContain("A DAY IN THE SANDBOX");
  });
});

describe("buildDayPage (300) bars", () => {
  it("draws bars as solid mosaics, never '#' (the UK pound sign in alpha mode)", () => {
    const page = buildDayPage(script);
    let solid = 0;
    for (let r = 4; r < page.rows.length; r++) {
      const cells = page.rows[r]?.cells ?? [];
      expect(cells.length).toBeLessThanOrEqual(40);
      expect(cells.includes(0x23)).toBe(false);
      solid += cells.filter((c) => c === 0x7f).length;
    }
    expect(solid).toBeGreaterThan(0);
  });
});

describe("buildBeforeAfterPage (301)", () => {
  it("is page 301, passes contract, shows before and after", () => {
    const page = buildBeforeAfterPage(10, 3, 7);
    expect(formatPageAddress(page.address)).toBe("301");
    expect(checkPageContract(page).ok).toBe(true);
    const text = allText(page);
    expect(text).toContain("10");
    expect(text).toContain("3");
  });
});

describe("buildRealWeekPage (302)", () => {
  it("is page 302, passes contract, labelled real with no editor claim", () => {
    const page = buildRealWeekPage(week);
    expect(formatPageAddress(page.address)).toBe("302");
    expect(checkPageContract(page).ok).toBe(true);
    const text = allText(page).toLowerCase();
    expect(text).toContain("real totals");
    expect(text).toContain("agents asking the owner");
    // must not claim the editor ran on these numbers
    expect(text).not.toContain("budget");
    expect(text).not.toContain("after");
  });
});

/** Read a row's text as a string (codes 0x20–0x7F). */
function rowText(
  page: { rows: readonly { cells: readonly number[] }[] },
  r: number,
): string {
  const cells = page.rows[r]?.cells ?? [];
  return cells.map((c) => (c >= 0x20 && c <= 0x7f ? String.fromCharCode(c) : " ")).join("");
}

function allText(page: { rows: readonly { cells: readonly number[] }[] }): string {
  let s = "";
  for (let r = 0; r < page.rows.length; r++) s += `${rowText(page, r)}\n`;
  return s;
}
