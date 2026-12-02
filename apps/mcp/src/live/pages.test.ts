import { type TeletextPage, computeScreenModel, decodeTti, encodeTti } from "@atlas/teletext";
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../config.js";
import { validatePageInput } from "../contract.js";
import { demoSeedPages } from "../engine.js";
import type { LiveEvent } from "./contract.js";
import {
  INDEX_CHANNEL_ROW,
  INDEX_PORTRAIT_ROW,
  INDEX_PORTRAIT_ROWS,
  barHeights,
  buildLiveIndexPage,
  buildLivePages,
  buildPage400,
  buildPage401,
  buildPage402,
  buildPage403,
} from "./pages.js";
import { vocabulary } from "./phrases.js";
import { loadPortraitRows } from "./portrait.js";
import { cellsOf, pageToInput, pageWords, rowText } from "./test-support/page-tools.js";
import { buildLiveView } from "./view.js";

const MIN = 60_000;
const HOUR = 3_600_000;
const NOW = Date.parse("2026-12-02T11:00:00Z"); // 12:00 Budapest
const id = (n: number): string => n.toString(16).padStart(8, "0");

function ev(n: number, at: number, over: Partial<LiveEvent> = {}): LiveEvent {
  return { id: id(n), agent: 3, kind: "signature", phase: "asked", urgency: "normal", at, ...over };
}

function view(
  events: LiveEvent[],
  over: { onAir?: boolean; accepted?: number; rejected?: number } = {}
) {
  return buildLiveView({
    events,
    onAir: over.onAir ?? true,
    accepted: over.accepted ?? events.length,
    rejected: over.rejected ?? 0,
    now: NOW,
  });
}

const BUSY = [
  ev(1, NOW - 3 * HOUR, { urgency: "high", agent: 12, kind: "deploy" }),
  ev(1, NOW - 2 * HOUR, { phase: "done", agent: 12, kind: "deploy" }),
  ev(2, NOW - 2 * HOUR, { urgency: "critical", agent: 7, kind: "incident" }),
  ev(3, NOW - HOUR, { urgency: "low", agent: 99, kind: "night" }),
  ev(4, NOW - 30 * MIN, { urgency: "normal", agent: 1, kind: "job" }),
];

function allPages(v = view(BUSY)): TeletextPage[] {
  return [...buildLivePages(v), buildLiveIndexPage(v.onAir)];
}

function numOf(page: TeletextPage): string {
  return `${page.address.magazine}${page.address.page.toString(16).padStart(2, "0")}`;
}

describe("live pages: structure", () => {
  it("every page has 25 rows of 40 cells, 7-bit codes", () => {
    for (const page of allPages()) {
      expect(page.rows).toHaveLength(25);
      for (const row of page.rows) {
        expect(row.cells).toHaveLength(40);
        for (const c of row.cells) expect(c >= 0 && c <= 0x7f).toBe(true);
      }
    }
  });

  it("addresses are 400, 401, 402, 403 and 100", () => {
    expect(allPages().map(numOf)).toEqual(["400", "401", "402", "403", "100"]);
  });

  it("round-trips through encodeTti / decodeTti", () => {
    for (const page of allPages()) {
      const back = decodeTti(encodeTti(page));
      expect(back.ok).toBe(true);
      if (back.ok) expect(cellsOf(back.value[0] as TeletextPage)).toEqual(cellsOf(page));
    }
  });

  it("passes validatePageInput and builds the same rows", () => {
    for (const page of allPages()) {
      const result = validatePageInput(pageToInput(page));
      expect(result.ok, JSON.stringify(result)).toBe(true);
      if (result.ok) {
        expect(cellsOf(result.value.page)).toEqual(cellsOf(page));
        expect(result.value.page.fastextLinks).toEqual(page.fastextLinks);
      }
    }
  });

  it("uses only words from the template vocabulary", () => {
    const vocab = vocabulary();
    for (const page of allPages()) {
      for (const w of pageWords(page)) expect(vocab.has(w), w).toBe(true);
    }
  });

  it("Fastext: red 401, green 402, yellow 403, cyan 300, index 100", () => {
    for (const page of buildLivePages(view(BUSY))) {
      const at = (i: number): string => {
        const link = page.fastextLinks[i];
        return link?.present
          ? `${link.address.magazine}${link.address.page.toString(16).padStart(2, "0")}`
          : "-";
      };
      expect([0, 1, 2, 3, 4, 5].map(at)).toEqual(["401", "402", "403", "300", "-", "100"]);
    }
  });
});

describe("page 400", () => {
  it("on air: header, title, comment, board and meter", () => {
    const v = view(BUSY);
    const p = buildPage400(v);
    expect(rowText(p, 0)).toContain("400  ATLAS LIVE - ON AIR");
    expect(rowText(p, 1)).toContain("ON AIR");
    expect(rowText(p, 4)).toContain("CRITICAL! LOOK AT 401"); // the incident is critical and open
    expect(rowText(p, 15)).toContain("LIVE BOARD");
    expect(rowText(p, 22)).toContain("INTERRUPTIONS TODAY");
    expect(rowText(p, 22)).toContain(`${v.interruptionsToday}/6`);
  });

  it("over budget: the meter stops at the budget and extra critical events get their own label", () => {
    const v = { ...view(BUSY), interruptionsToday: 8, budget: 6 };
    const p = buildPage400(v);
    expect(rowText(p, 22)).toContain("INTERRUPTIONS TODAY 6/6");
    expect(rowText(p, 22)).toContain("+2 CRITICAL");
    expect(rowText(p, 22)).not.toContain("8/6");
    expect(rowText(p, 23)).toContain("CRITICAL GETS THROUGH");
  });

  it("within budget: no critical label", () => {
    const v = { ...view(BUSY), interruptionsToday: 2, budget: 6 };
    const p = buildPage400(v);
    expect(rowText(p, 22)).toContain("INTERRUPTIONS TODAY 2/6");
    expect(rowText(p, 22)).not.toContain("CRITICAL");
    expect(rowText(p, 23)).not.toContain("CRITICAL");
  });

  it("the side text next to the portrait keeps its digits and '!' as text", () => {
    // Regression: an alpha colour after the portrait's mosaics did not leave mosaic mode.
    const model = computeScreenModel(buildPage400(view(BUSY)));
    for (const cell of model[4]?.slice(15) ?? []) expect(cell.isMosaic).toBe(false);
    const off = computeScreenModel(buildPage400(view([], { onAir: false })));
    for (const cell of off[5]?.slice(15) ?? []) expect(cell.isMosaic).toBe(false);
  });

  it("the board lists newest first with HH:MM and the template phrase", () => {
    const p = buildPage400(view(BUSY));
    expect(rowText(p, 16)).toContain("11:30 AGENT 1 ASKS ABOUT A JOB");
    expect(rowText(p, 17)).toContain("AGENT 99 NIGHT SHIFT QUESTION");
  });

  it("title row 1 is double height and row 2 is its shadow", () => {
    const p = buildPage400(view(BUSY));
    expect(p.rows[1]?.cells).toContain(0x0d);
    expect(p.rows[2]?.isDoubleHeightShadow).toBe(true);
  });

  it("the portrait fills columns 0-13 on rows 3-14", () => {
    const p = buildPage400(view(BUSY));
    expect(loadPortraitRows()).toHaveLength(12);
    loadPortraitRows().forEach((cells, r) => {
      expect([...(p.rows[3 + r]?.cells ?? [])].slice(0, 14)).toEqual([...cells]);
    });
  });

  it("shows red hair on both sides and a blue visor on the screen", () => {
    const model = computeScreenModel(buildPage400(view(BUSY)));
    for (let r = 2; r <= 5; r++) {
      expect(model[3 + r]?.[2]?.fg).toBe("red");
      expect(model[3 + r]?.[12]?.fg).toBe("red");
    }
    // The visor is portrait row 3 (page row 6), columns 5-9.
    for (let col = 5; col <= 9; col++) expect(model[6]?.[col]?.fg).toBe("blue");
  });

  it("the meter row has mosaic blocks for each interruption", () => {
    const events = [
      ev(1, NOW - 5 * HOUR, { urgency: "high" }),
      ev(2, NOW - 3 * HOUR, { urgency: "high" }),
    ];
    const p = buildPage400(view(events));
    const cells = p.rows[23]?.cells ?? [];
    expect(rowText(p, 22)).toContain("2/6");
    expect(cells[0]).toBe(0x16); // mosaic cyan
    expect(cells.slice(1, 3)).toEqual([0x7f, 0x7f]); // segment 1
    expect(cells[3]).toBe(0x20); // gap
    expect(cells.slice(4, 6)).toEqual([0x7f, 0x7f]); // segment 2
    expect(cells[6]).toBe(0x17); // gap that switches to the unused colour
    expect(cells.slice(7, 9)).toEqual([0x70, 0x70]); // segment 3, unused
  });

  it("off air: OFF AIR, the portrait, a pointer to 300, no meter", () => {
    const p = buildPage400(view([], { onAir: false }));
    expect(rowText(p, 0)).toContain("400  ATLAS LIVE - OFF AIR");
    expect(rowText(p, 1)).toContain("OFF AIR");
    expect(rowText(p, 5)).toContain("DIAL 300 FOR A REPLAY");
    expect(p.rows[3]?.cells[0]).toBe(0x11);
    expect(rowText(p, 22).trim()).toBe("");
  });
});

describe("page 401", () => {
  it("lists open asks by deadline with the count in the title", () => {
    const p = buildPage401(view(BUSY));
    expect(rowText(p, 1)).toContain("DECISIONS WAITING: 3");
    expect(rowText(p, 4)).toContain("AGENT 7 - INCIDENT - DUE 10:15");
  });

  it("an overdue row is red and flashing", () => {
    const cells = buildPage401(view(BUSY)).rows[4]?.cells ?? [];
    expect(cells[0]).toBe(0x01);
    expect(cells[1]).toBe(0x08);
  });

  it("an ask that is not overdue is not flashing", () => {
    const p = buildPage401(view([ev(4, NOW - 30 * MIN)]));
    expect(p.rows[4]?.cells[1]).not.toBe(0x08);
    expect(rowText(p, 4)).toContain("AGENT 3 - SIGNATURE - DUE 15:30");
  });

  it("says nothing waits when nothing is open", () => {
    expect(rowText(buildPage401(view([])), 4)).toContain("NOTHING WAITS FOR YOU.");
    expect(rowText(buildPage401(view([])), 1)).toContain("DECISIONS WAITING: 0");
  });

  it("shows at most 18 rows and a MORE WAITING line", () => {
    const events = Array.from({ length: 21 }, (_, k) => ev(k + 1, NOW - HOUR));
    const p = buildPage401(view(events));
    expect(rowText(p, 21)).toContain("AGENT");
    expect(rowText(p, 22)).toContain("3 MORE WAITING");
  });
});

describe("page 402", () => {
  it("counts per kind", () => {
    const p = buildPage402(view(BUSY));
    expect(rowText(p, 4)).toContain("KIND");
    expect(rowText(p, 6)).toMatch(/DEPLOY\s+1\s+1/);
    expect(rowText(p, 5)).toMatch(/SIGNATURE\s+0\s+0/);
  });

  it("shows interruptions and held back", () => {
    const p = buildPage402(view(BUSY));
    expect(rowText(p, 11)).toMatch(/INTERRUPTIONS\s+\d OF 6/);
    expect(rowText(p, 12)).toMatch(/HELD BACK\s+\d/);
  });

  it("draws a bar of full height for the busiest hour", () => {
    const heights = barHeights([0, 0, 4, 2, ...new Array<number>(20).fill(0)]);
    expect(heights[2]).toBe(9);
    expect(heights[3]).toBe(5);
    expect(heights[0]).toBe(0);
    const p = buildPage402(view([ev(1, NOW - HOUR)])); // 11:00 Budapest = hour 11
    for (const row of [15, 16, 17]) expect(p.rows[row]?.cells[1 + 11]).toBe(0x7f);
    for (const row of [15, 16, 17]) expect(p.rows[row]?.cells[1 + 10]).toBe(0x20);
    expect(p.rows[15]?.cells[0]).toBe(0x16);
  });

  it("labels the axis", () => {
    expect(rowText(buildPage402(view([])), 18)).toMatch(/^\s*0\s+6\s+12\s+18/);
  });
});

describe("page 403", () => {
  it("explains the privacy design and shows the counters", () => {
    const p = buildPage403(view([], { accepted: 12, rejected: 5 }));
    expect(rowText(p, 1)).toContain("HOW WE KEEP THE OWNER PRIVATE");
    expect(rowText(p, 4)).toContain("ONE WAY FEED");
    expect(rowText(p, 17)).toContain("ACCEPTED: 12");
    expect(rowText(p, 18)).toContain("REJECTED LINES: 5");
  });

  it("still renders off air with counters 0", () => {
    const p = buildPage403(view([], { onAir: false, accepted: 0, rejected: 0 }));
    expect(rowText(p, 17)).toContain("ACCEPTED: 0");
    expect(rowText(p, 18)).toContain("REJECTED LINES: 0");
  });
});

describe("index 100", () => {
  it("first row is the Atlas Live line, on air or off air", () => {
    expect(rowText(buildLiveIndexPage(true), 4)).toContain("400  Atlas Live (on air)");
    expect(rowText(buildLiveIndexPage(false), 4)).toContain("400  Atlas Live (off air)");
  });

  it("keeps the existing rows, shifted down by one (drift guard against engine.ts)", () => {
    const config = defaultConfig({});
    const original = demoSeedPages(NOW, config.demoKey, config.demoKeyId).pages[0] as TeletextPage;
    const live = buildLiveIndexPage(true);
    for (let r = 4; r <= 9; r++) {
      expect(live.rows[r + 1]?.cells).toEqual(original.rows[r]?.cells);
    }
    expect(live.rows[24]?.cells).toEqual(original.rows[24]?.cells);
    expect(live.fastextLinks).toEqual(original.fastextLinks);
  });

  it("carries a bust crop: the first 8 portrait rows on rows 11-18", () => {
    const live = buildLiveIndexPage(true);
    const rows = loadPortraitRows();
    expect(INDEX_PORTRAIT_ROWS).toBe(8);
    expect(INDEX_PORTRAIT_ROW).toBe(11);
    expect(INDEX_PORTRAIT_ROW + INDEX_PORTRAIT_ROWS).toBeLessThanOrEqual(INDEX_CHANNEL_ROW);
    rows.slice(0, INDEX_PORTRAIT_ROWS).forEach((cells, r) => {
      expect([...(live.rows[INDEX_PORTRAIT_ROW + r]?.cells ?? [])].slice(0, 14)).toEqual([
        ...cells,
      ]);
    });
    expect(rowText(live, 13)).toContain("DIAL 400");
    expect(rowText(live, 14)).toContain("FOR ATLAS LIVE");
    // The index list (rows 4-10) is untouched by the portrait.
    expect(rowText(live, 10)).toContain("302");
  });

  it("row 19 is blank for the TV's channel line, and no portrait cell is on rows 19-23", () => {
    expect(INDEX_CHANNEL_ROW).toBe(19);
    for (const onAir of [true, false]) {
      const live = buildLiveIndexPage(onAir);
      expect([...(live.rows[19]?.cells ?? [])].every((c) => c === 0x20)).toBe(true);
      const model = computeScreenModel(live);
      for (let r = 19; r <= 23; r++) {
        expect(
          live.rows[r]?.cells.every((c) => c === 0x20),
          `row ${r}`
        ).toBe(true);
        for (const cell of model[r] ?? []) expect(cell.isMosaic).toBe(false);
      }
    }
  });
});
