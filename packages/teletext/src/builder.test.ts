/**
 * Unit tests for builder.ts (tasks T-BLD-01, T-BLD-02, T-BLD-03, T-BLD-04).
 */
import { describe, expect, it } from "vitest";
import { PageBuilder } from "./builder.js";
import { ABSENT_LINK, type FastextLink } from "./page.js";

// ---------------------------------------------------------------------------
// T-BLD-01: row cursor and raw cell write
// ---------------------------------------------------------------------------

describe("PageBuilder — T-BLD-01: row cursor and raw cell write", () => {
  it("a fresh builder produces 25 rows of 40 0x20 cells", () => {
    const page = new PageBuilder().build();
    expect(page.rows.length).toBe(25);
    for (const row of page.rows) {
      expect(row.cells.length).toBe(40);
      for (const cell of row.cells) {
        expect(cell).toBe(0x20);
      }
    }
  });

  it("rawCell(0x41) writes 0x41 at cursor 0 and advances cursor to 1", () => {
    const builder = new PageBuilder();
    const result = builder.rawCell(0x41);
    expect(result.ok).toBe(true);
    const page = builder.build();
    expect(page.rows[0]?.cells[0]).toBe(0x41);
    // Write another cell to confirm cursor advanced to 1
    const builder2 = new PageBuilder();
    builder2.rawCell(0x41);
    builder2.rawCell(0x42);
    const page2 = builder2.build();
    expect(page2.rows[0]?.cells[0]).toBe(0x41);
    expect(page2.rows[0]?.cells[1]).toBe(0x42);
  });

  it("rawCell on a full row (40 cells written) returns ROW_OVERFLOW", () => {
    const builder = new PageBuilder();
    // Fill all 40 cells
    for (let i = 0; i < 40; i++) {
      const r = builder.rawCell(0x41);
      expect(r.ok).toBe(true);
    }
    // One more should overflow
    const result = builder.rawCell(0x41);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("ROW_OVERFLOW");
    }
  });

  it("rawCell(0x80) returns INVALID_CELL_CODE (out of 7-bit range)", () => {
    const builder = new PageBuilder();
    const result = builder.rawCell(0x80);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INVALID_CELL_CODE");
    }
  });

  it("rawCell(-1) returns INVALID_CELL_CODE", () => {
    const builder = new PageBuilder();
    const result = builder.rawCell(-1);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INVALID_CELL_CODE");
    }
  });

  it("row(n) switches active row; subsequent writes go to row n", () => {
    const builder = new PageBuilder();
    builder.row(5);
    builder.rawCell(0x58); // 'X'
    const page = builder.build();
    // Row 0 should be all spaces
    expect(page.rows[0]?.cells[0]).toBe(0x20);
    // Row 5 should have 0x58 at position 0
    expect(page.rows[5]?.cells[0]).toBe(0x58);
  });
});

// ---------------------------------------------------------------------------
// T-BLD-02: spacing attribute helpers
// ---------------------------------------------------------------------------

describe("PageBuilder — T-BLD-02: spacing attribute helpers", () => {
  it("alphaColour('red') appends 0x01", () => {
    const builder = new PageBuilder();
    const r = builder.alphaColour("red");
    expect(r.ok).toBe(true);
    expect(builder.build().rows[0]?.cells[0]).toBe(0x01);
  });

  it("mosaicColour('white') appends 0x17", () => {
    const builder = new PageBuilder();
    const r = builder.mosaicColour("white");
    expect(r.ok).toBe(true);
    expect(builder.build().rows[0]?.cells[0]).toBe(0x17);
  });

  it("flash() appends 0x08", () => {
    const builder = new PageBuilder();
    builder.flash();
    expect(builder.build().rows[0]?.cells[0]).toBe(0x08);
  });

  it("steady() appends 0x09", () => {
    const builder = new PageBuilder();
    builder.steady();
    expect(builder.build().rows[0]?.cells[0]).toBe(0x09);
  });

  it("normalHeight() appends 0x0C", () => {
    const builder = new PageBuilder();
    builder.normalHeight();
    expect(builder.build().rows[0]?.cells[0]).toBe(0x0c);
  });

  it("doubleHeight() appends 0x0D and marks row+1 as shadow", () => {
    const builder = new PageBuilder();
    builder.row(3);
    builder.doubleHeight();
    const page = builder.build();
    expect(page.rows[3]?.cells[0]).toBe(0x0d);
    expect(page.rows[4]?.isDoubleHeightShadow).toBe(true);
  });

  it("writing to a shadow row returns DOUBLE_HEIGHT_SHADOW", () => {
    const builder = new PageBuilder();
    builder.row(3);
    builder.doubleHeight();
    builder.row(4);
    const result = builder.rawCell(0x41);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("DOUBLE_HEIGHT_SHADOW");
    }
  });

  it("blackBackground() appends 0x1C", () => {
    const builder = new PageBuilder();
    builder.blackBackground();
    expect(builder.build().rows[0]?.cells[0]).toBe(0x1c);
  });

  it("newBackground() appends 0x1D", () => {
    const builder = new PageBuilder();
    builder.newBackground();
    expect(builder.build().rows[0]?.cells[0]).toBe(0x1d);
  });

  it("contiguousMosaics() appends 0x19", () => {
    const builder = new PageBuilder();
    builder.contiguousMosaics();
    expect(builder.build().rows[0]?.cells[0]).toBe(0x19);
  });

  it("separatedMosaics() appends 0x1A", () => {
    const builder = new PageBuilder();
    builder.separatedMosaics();
    expect(builder.build().rows[0]?.cells[0]).toBe(0x1a);
  });

  it("holdMosaics() appends 0x1E", () => {
    const builder = new PageBuilder();
    builder.holdMosaics();
    expect(builder.build().rows[0]?.cells[0]).toBe(0x1e);
  });

  it("releaseMosaics() appends 0x1F", () => {
    const builder = new PageBuilder();
    builder.releaseMosaics();
    expect(builder.build().rows[0]?.cells[0]).toBe(0x1f);
  });

  it("each spacing attribute advances the cursor by 1", () => {
    const builder = new PageBuilder();
    builder.alphaColour("red"); // cell 0
    builder.flash(); // cell 1
    builder.rawCell(0x41); // cell 2 = 'A'
    const page = builder.build();
    expect(page.rows[0]?.cells[0]).toBe(0x01);
    expect(page.rows[0]?.cells[1]).toBe(0x08);
    expect(page.rows[0]?.cells[2]).toBe(0x41);
  });
});

// ---------------------------------------------------------------------------
// T-BLD-03: text and mosaic helpers
// ---------------------------------------------------------------------------

describe("PageBuilder — T-BLD-03: text and mosaic helpers", () => {
  it("text('HELLO') appends 5 cells with correct codes", () => {
    const builder = new PageBuilder();
    const result = builder.text("HELLO");
    expect(result.ok).toBe(true);
    const row = builder.build().rows[0];
    expect(row?.cells[0]).toBe(0x48); // H
    expect(row?.cells[1]).toBe(0x45); // E
    expect(row?.cells[2]).toBe(0x4c); // L
    expect(row?.cells[3]).toBe(0x4c); // L
    expect(row?.cells[4]).toBe(0x4f); // O
  });

  it("text that would overflow returns ROW_OVERFLOW without partial write", () => {
    const builder = new PageBuilder();
    // Fill 38 cells
    for (let i = 0; i < 38; i++) {
      builder.rawCell(0x41);
    }
    // Now try to write 3 characters (would need cells 38, 39, 40 — overflow)
    const result = builder.text("ABC");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("ROW_OVERFLOW");
    }
    // Confirm no partial write: cells 38 and 39 should still be 0x20
    const page = builder.build();
    expect(page.rows[0]?.cells[38]).toBe(0x20);
    expect(page.rows[0]?.cells[39]).toBe(0x20);
  });

  it("mosaic(0x20) appends one mosaic cell", () => {
    const builder = new PageBuilder();
    const result = builder.mosaic(0x20);
    expect(result.ok).toBe(true);
    expect(builder.build().rows[0]?.cells[0]).toBe(0x20);
  });

  it("mosaic(0x7F) succeeds (upper bound of G1 range)", () => {
    const builder = new PageBuilder();
    const result = builder.mosaic(0x7f);
    expect(result.ok).toBe(true);
    expect(builder.build().rows[0]?.cells[0]).toBe(0x7f);
  });

  it("mosaic(0x1F) returns INVALID_MOSAIC_CODE (below G1 range)", () => {
    const builder = new PageBuilder();
    const result = builder.mosaic(0x1f);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INVALID_MOSAIC_CODE");
    }
  });

  it("mosaic(0x00) returns INVALID_MOSAIC_CODE", () => {
    const builder = new PageBuilder();
    const result = builder.mosaic(0x00);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INVALID_MOSAIC_CODE");
    }
  });
});

// ---------------------------------------------------------------------------
// T-BLD-04: page-level metadata setters
// ---------------------------------------------------------------------------

describe("PageBuilder — T-BLD-04: page-level metadata setters", () => {
  it("cycleTime(5) stores 5", () => {
    const builder = new PageBuilder();
    builder.cycleTime(5);
    expect(builder.build().cycleTime).toBe(5);
  });

  it("cycleTime(0) clamps to 1", () => {
    const builder = new PageBuilder();
    builder.cycleTime(0);
    expect(builder.build().cycleTime).toBe(1);
  });

  it("cycleTime(-10) clamps to 1", () => {
    const builder = new PageBuilder();
    builder.cycleTime(-10);
    expect(builder.build().cycleTime).toBe(1);
  });

  it("cycleTime(300) clamps to 255", () => {
    const builder = new PageBuilder();
    builder.cycleTime(300);
    expect(builder.build().cycleTime).toBe(255);
  });

  it("pageStatus(0x8000) stores 0x8000", () => {
    const builder = new PageBuilder();
    builder.pageStatus(0x8000);
    expect(builder.build().pageStatus).toBe(0x8000);
  });

  it("fastextLinks with 6 entries stores them", () => {
    const builder = new PageBuilder();
    const links: FastextLink[] = [
      ABSENT_LINK,
      ABSENT_LINK,
      ABSENT_LINK,
      ABSENT_LINK,
      ABSENT_LINK,
      ABSENT_LINK,
    ];
    const result = builder.fastextLinks(links);
    expect(result.ok).toBe(true);
    expect(builder.build().fastextLinks.length).toBe(6);
  });

  it("fastextLinks with 5 entries returns INVALID_FASTEXT_LINK", () => {
    const builder = new PageBuilder();
    const links: FastextLink[] = [
      ABSENT_LINK,
      ABSENT_LINK,
      ABSENT_LINK,
      ABSENT_LINK,
      ABSENT_LINK,
    ];
    const result = builder.fastextLinks(links);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INVALID_FASTEXT_LINK");
    }
  });

  it("subcode stores correctly", () => {
    const builder = new PageBuilder();
    builder.subcode(0x1234);
    expect(builder.build().subcode).toBe(0x1234);
  });

  it("region stores correctly", () => {
    const builder = new PageBuilder();
    builder.region(0x5);
    expect(builder.build().region).toBe(0x5);
  });

  it("address() can set magazine/page/subpage", () => {
    const builder = new PageBuilder();
    const result = builder.address(3, 0x42, 7);
    expect(result.ok).toBe(true);
    const page = builder.build();
    expect(page.address.magazine).toBe(3);
    expect(page.address.page).toBe(0x42);
    expect(page.address.subpage).toBe(7);
  });

  it("build() returns immutable snapshot — subsequent builder changes do not affect old page", () => {
    const builder = new PageBuilder();
    builder.rawCell(0x41); // write 'A'
    const page1 = builder.build();
    builder.rawCell(0x42); // write 'B'
    const page2 = builder.build();
    // page1 should still have 'A' but not 'B' at cell 1
    expect(page1.rows[0]?.cells[0]).toBe(0x41);
    expect(page1.rows[0]?.cells[1]).toBe(0x20);
    // page2 should have both 'A' and 'B'
    expect(page2.rows[0]?.cells[0]).toBe(0x41);
    expect(page2.rows[0]?.cells[1]).toBe(0x42);
  });
});

// ---------------------------------------------------------------------------
// fastextLinks() runtime validation — second pass item 2
// Agents will submit links as JSON through MCP; the boundary must validate
// every element and reject malformed objects with FASTEXT_LINK_INVALID.
// ---------------------------------------------------------------------------

describe("PageBuilder.fastextLinks() — runtime validation of individual link objects", () => {
  const absent = { present: false };
  const validPresent = { present: true, address: { magazine: 1, page: 0x00, subpage: 0 } };

  it("6 well-formed {present:false} entries → ok", () => {
    const builder = new PageBuilder();
    const result = builder.fastextLinks([absent, absent, absent, absent, absent, absent]);
    expect(result.ok).toBe(true);
  });

  it("6 well-formed {present:true, address:…} entries → ok", () => {
    const builder = new PageBuilder();
    const result = builder.fastextLinks([
      validPresent,
      validPresent,
      validPresent,
      validPresent,
      validPresent,
      validPresent,
    ]);
    expect(result.ok).toBe(true);
  });

  it("wrong count (5) → INVALID_FASTEXT_LINK", () => {
    const builder = new PageBuilder();
    const result = builder.fastextLinks([absent, absent, absent, absent, absent]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("INVALID_FASTEXT_LINK");
  });

  it("a plain string element → FASTEXT_LINK_INVALID", () => {
    const builder = new PageBuilder();
    const result = builder.fastextLinks([absent, absent, "not-a-link", absent, absent, absent]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FASTEXT_LINK_INVALID");
  });

  it("a null element → FASTEXT_LINK_INVALID", () => {
    const builder = new PageBuilder();
    const result = builder.fastextLinks([absent, absent, null, absent, absent, absent]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FASTEXT_LINK_INVALID");
  });

  it("object missing 'present' field → FASTEXT_LINK_INVALID", () => {
    const builder = new PageBuilder();
    const result = builder.fastextLinks([
      absent,
      absent,
      { address: { magazine: 1, page: 0, subpage: 0 } },
      absent,
      absent,
      absent,
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FASTEXT_LINK_INVALID");
  });

  it("{present:true} without address → FASTEXT_LINK_INVALID", () => {
    const builder = new PageBuilder();
    const result = builder.fastextLinks([
      absent,
      absent,
      { present: true },
      absent,
      absent,
      absent,
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FASTEXT_LINK_INVALID");
  });

  it("{present:true, address with invalid magazine 0} → FASTEXT_LINK_INVALID", () => {
    const builder = new PageBuilder();
    const result = builder.fastextLinks([
      absent,
      absent,
      { present: true, address: { magazine: 0, page: 0x00, subpage: 0 } },
      absent,
      absent,
      absent,
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FASTEXT_LINK_INVALID");
  });

  it("{present:true, address with page 0x100 (out of range)} → FASTEXT_LINK_INVALID", () => {
    const builder = new PageBuilder();
    const result = builder.fastextLinks([
      absent,
      absent,
      { present: true, address: { magazine: 1, page: 0x100, subpage: 0 } },
      absent,
      absent,
      absent,
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FASTEXT_LINK_INVALID");
  });

  it("{present: 'yes'} (wrong present type) → FASTEXT_LINK_INVALID", () => {
    const builder = new PageBuilder();
    const result = builder.fastextLinks([
      absent,
      absent,
      { present: "yes" },
      absent,
      absent,
      absent,
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FASTEXT_LINK_INVALID");
  });

  it("empty plain object {} → FASTEXT_LINK_INVALID", () => {
    const builder = new PageBuilder();
    const result = builder.fastextLinks([absent, absent, {}, absent, absent, absent]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FASTEXT_LINK_INVALID");
  });
});
