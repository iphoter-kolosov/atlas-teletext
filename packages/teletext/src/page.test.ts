/**
 * Unit tests for page.ts (task T-PAGE-01).
 */
import { describe, expect, it } from "vitest";
import { PageBuilder } from "./builder.js";
import { ABSENT_LINK, makeEmptyRow } from "./page.js";

describe("makeEmptyRow", () => {
  it("returns a row with exactly 40 cells", () => {
    const row = makeEmptyRow();
    expect(row.cells.length).toBe(40);
  });

  it("all cells are 0x20 (space)", () => {
    const row = makeEmptyRow();
    for (const cell of row.cells) {
      expect(cell).toBe(0x20);
    }
  });

  it("isDoubleHeightShadow is false", () => {
    const row = makeEmptyRow();
    expect(row.isDoubleHeightShadow).toBe(false);
  });
});

describe("ABSENT_LINK", () => {
  it("is present: false", () => {
    expect(ABSENT_LINK.present).toBe(false);
  });
});

describe("TeletextPage shape via PageBuilder", () => {
  it("build() returns exactly 25 rows", () => {
    const builder = new PageBuilder();
    const page = builder.build();
    expect(page.rows.length).toBe(25);
  });

  it("each row has exactly 40 cells", () => {
    const builder = new PageBuilder();
    const page = builder.build();
    for (const row of page.rows) {
      expect(row.cells.length).toBe(40);
    }
  });

  it("fastextLinks has exactly 6 entries", () => {
    const builder = new PageBuilder();
    const page = builder.build();
    expect(page.fastextLinks.length).toBe(6);
  });

  it("default cycleTime is 8", () => {
    const builder = new PageBuilder();
    const page = builder.build();
    expect(page.cycleTime).toBe(8);
  });

  it("default pageStatus is 0x8000", () => {
    const builder = new PageBuilder();
    const page = builder.build();
    expect(page.pageStatus).toBe(0x8000);
  });

  it("default subcode is 0x0000", () => {
    const builder = new PageBuilder();
    const page = builder.build();
    expect(page.subcode).toBe(0x0000);
  });

  it("default region is 0", () => {
    const builder = new PageBuilder();
    const page = builder.build();
    expect(page.region).toBe(0);
  });
});
