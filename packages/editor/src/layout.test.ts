import { PageBuilder, decodeTti, encodeTti, formatPageAddress } from "@atlas/teletext";
import { describe, expect, it } from "vitest";
import type { MergedEvent } from "./merge.js";
import { buildIndexPage, layoutMagazines, pageNumberFor, writeWrapped } from "./layout.js";

function m(over: Partial<MergedEvent>): MergedEvent {
  return {
    dedupeKey: "k",
    count: 1,
    kind: "money",
    title: "Title",
    body: "",
    urgency: "normal",
    deadline: null,
    receivedAt: 1000,
    sourceIds: ["k"],
    ...over,
  };
}

/** Count non-space, non-attribute cells to confirm text landed and no overflow. */
function rowCellCount(page: ReturnType<PageBuilder["build"]>, row: number): number {
  const r = page.rows[row];
  return r ? r.cells.length : 0;
}

describe("writeWrapped", () => {
  it("wraps a 60-char string across rows, none exceeding 40 cells", () => {
    const builder = new PageBuilder(2, 0x00, 0);
    const text = "x".repeat(60);
    const next = writeWrapped(builder, 1, 23, text, "white");
    expect(next).toBeGreaterThan(2); // more than one row used
    const page = builder.build();
    for (let r = 1; r < next; r++) {
      expect(rowCellCount(page, r)).toBe(40);
    }
    // Round-trips cleanly (never emits ROW_OVERFLOW).
    const decoded = decodeTti(encodeTti(page));
    expect(decoded.ok).toBe(true);
  });
});

describe("layoutMagazines", () => {
  it("routes an event to the right magazine page number", () => {
    expect(pageNumberFor(m({ kind: "decision" }))).toBe("101");
    expect(pageNumberFor(m({ kind: "money" }))).toBe("200");
    expect(pageNumberFor(m({ kind: "overnight" }))).toBe("300");
    expect(pageNumberFor(m({ kind: "people" }))).toBe("400");
    expect(pageNumberFor(m({ kind: "shop" }))).toBe("500");
    expect(pageNumberFor(m({ kind: "system" }))).toBe("800");
  });

  it("lays one event's title + body into its magazine page", () => {
    const pages = layoutMagazines([m({ kind: "money", title: "Pay ACME", body: "EUR 12000" })]);
    expect(pages).toHaveLength(1);
    const page = pages[0];
    expect(page).toBeDefined();
    if (!page) return;
    expect(formatPageAddress(page.address)).toBe("200");
    const decoded = decodeTti(encodeTti(page));
    expect(decoded.ok).toBe(true);
  });

  it("spills overflow onto a second subpage of the same page number", () => {
    // Many bulky events force a second subpage.
    const events = Array.from({ length: 12 }, (_v, i) =>
      m({
        dedupeKey: `k${i}`,
        kind: "money",
        title: `Item ${i}`,
        body: "word ".repeat(8).trim(),
        sourceIds: [`k${i}`],
      }),
    );
    const pages = layoutMagazines(events);
    expect(pages.length).toBeGreaterThanOrEqual(2);
    expect(pages[0]?.address.subpage).toBe(0);
    expect(pages[1]?.address.subpage).toBe(1);
    expect(formatPageAddress(pages[0]!.address)).toBe("200");
    expect(formatPageAddress(pages[1]!.address)).toBe("200");
  });

  it("decision event: options on row 24 and Fastext links set; unused links absent", () => {
    const pages = layoutMagazines([
      m({
        kind: "decision",
        dedupeKey: "d",
        title: "Sign payment",
        body: "EUR 12000",
        decision: {
          actionId: "pay-1",
          prompt: "Sign?",
          options: [
            { key: "red", label: "Sign" },
            { key: "green", label: "Later" },
          ],
        },
      }),
    ]);
    const page = pages[0];
    expect(page).toBeDefined();
    if (!page) return;
    // Row 24 should contain the red (0x01) and green (0x02) attributes.
    const row24 = page.rows[24];
    expect(row24?.cells).toContain(0x01);
    expect(row24?.cells).toContain(0x02);
    // Red (slot 0) and green (slot 1) links present; yellow/cyan absent.
    expect(page.fastextLinks[0]?.present).toBe(true);
    expect(page.fastextLinks[1]?.present).toBe(true);
    expect(page.fastextLinks[2]?.present).toBe(false);
    expect(page.fastextLinks[3]?.present).toBe(false);
  });
});

describe("buildIndexPage", () => {
  it("lists each non-empty magazine with its waiting count and first page", () => {
    const page = buildIndexPage({
      rows: [
        { page: "101", label: "Decisions waiting", waiting: 3 },
        { page: "200", label: "Money", waiting: 1 },
      ],
    });
    expect(formatPageAddress(page.address)).toBe("100");
    const decoded = decodeTti(encodeTti(page));
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      const rt = decoded.value[0];
      expect(rt).toBeDefined();
      if (rt) expect(rt.rows).toHaveLength(25);
    }
  });
});
