/**
 * Unit tests for decoder.ts (tasks T-DEC-01, T-DEC-02, T-DEC-03).
 */
import { describe, expect, it } from "vitest";
import { decodeRow, decodeTti } from "./decoder.js";

// ---------------------------------------------------------------------------
// T-DEC-01: PN, SC, PS, RE, CT parsing
// ---------------------------------------------------------------------------

describe("decodeTti — T-DEC-01: PN / SC / PS / RE / CT parsing", () => {
  it("PN,10000 → magazine 1, page 0x00, subpage 0", () => {
    const tti = "PN,10000\nSC,0000\nPS,8000\nRE,0\nCT,8,T\n";
    const result = decodeTti(tti);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.length).toBe(1);
      const page = result.value[0];
      expect(page?.address.magazine).toBe(1);
      expect(page?.address.page).toBe(0x00);
      expect(page?.address.subpage).toBe(0);
    }
  });

  it("PN,8FF05 → magazine 8, page 0xFF, subpage 5", () => {
    const tti = "PN,8FF05\nSC,0000\nPS,8000\nRE,0\nCT,8,T\n";
    const result = decodeTti(tti);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const page = result.value[0];
      expect(page?.address.magazine).toBe(8);
      expect(page?.address.page).toBe(0xff);
      expect(page?.address.subpage).toBe(5);
    }
  });

  it("PN,0FF05 → error DECODE_INVALID_PN (magazine '0' is not valid)", () => {
    const tti = "PN,0FF05\n";
    const result = decodeTti(tti);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("DECODE_INVALID_PN");
    }
  });

  it("unknown key ZZ,foo → silently skipped, no error", () => {
    const tti = "PN,10000\nZZ,foo\nSC,0000\nPS,8000\nRE,0\nCT,8,T\n";
    const result = decodeTti(tti);
    expect(result.ok).toBe(true);
  });

  it("SC,1234 sets subcode to 0x1234", () => {
    const tti = "PN,10000\nSC,1234\nPS,8000\nRE,0\nCT,8,T\n";
    const result = decodeTti(tti);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value[0]?.subcode).toBe(0x1234);
    }
  });

  it("PS,ABCD sets pageStatus to 0xABCD", () => {
    const tti = "PN,10000\nSC,0000\nPS,ABCD\nRE,0\nCT,8,T\n";
    const result = decodeTti(tti);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value[0]?.pageStatus).toBe(0xabcd);
    }
  });

  it("RE,5 sets region to 5", () => {
    const tti = "PN,10000\nSC,0000\nPS,8000\nRE,5\nCT,8,T\n";
    const result = decodeTti(tti);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value[0]?.region).toBe(5);
    }
  });

  it("CT,10,T sets cycleTime to 10", () => {
    const tti = "PN,10000\nSC,0000\nPS,8000\nRE,0\nCT,10,T\n";
    const result = decodeTti(tti);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value[0]?.cycleTime).toBe(10);
    }
  });

  it("CT,300,T clamps cycleTime to 255", () => {
    const tti = "PN,10000\nSC,0000\nPS,8000\nRE,0\nCT,300,T\n";
    const result = decodeTti(tti);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value[0]?.cycleTime).toBe(255);
    }
  });
});

// ---------------------------------------------------------------------------
// T-DEC-02: OL row decoding
// ---------------------------------------------------------------------------

describe("decodeTti / decodeRow — T-DEC-02: OL row decoding", () => {
  it("\\x1BA → cell 0 = 0x01 (alpha red)", () => {
    // ESC + 'A' (0x41) → 0x41 & 0x3F = 0x01
    const cells = decodeRow("\x1BA" + " ".repeat(39));
    expect(cells[0]).toBe(0x01);
  });

  it("\\x1B[ → cell 0 = 0x1B (ESC attribute, 0x5B & 0x3F = 0x1B)", () => {
    // ESC + '[' (0x5B) → 0x5B & 0x3F = 0x1B
    const cells = decodeRow("\x1B[" + " ".repeat(39));
    expect(cells[0]).toBe(0x1b);
  });

  it("byte 0x90 (0x80–0x9F) → cell = 0x10 (0x90 & 0x7F)", () => {
    const cells = decodeRow("\x90" + " ".repeat(39));
    expect(cells[0]).toBe(0x10);
  });

  it("raw byte 0x05 (< 0x20, not ESC) → row ends; remaining cells padded with 0x20", () => {
    // 'A' then 0x05 then more content that should be ignored
    const rowText = "A\x05BCDEFG";
    const cells = decodeRow(rowText);
    expect(cells[0]).toBe(0x41); // 'A'
    // Cell 1 onward should be 0x20 (padded), because 0x05 ended the row
    for (let i = 1; i < 40; i++) {
      expect(cells[i]).toBe(0x20);
    }
  });

  it("row longer than 40 decoded cells → clamped to 40", () => {
    const longRow = "A".repeat(100);
    const cells = decodeRow(longRow);
    expect(cells.length).toBe(40);
  });

  it("short row padded to 40 with 0x20", () => {
    const cells = decodeRow("AB");
    expect(cells.length).toBe(40);
    expect(cells[0]).toBe(0x41); // A
    expect(cells[1]).toBe(0x42); // B
    for (let i = 2; i < 40; i++) {
      expect(cells[i]).toBe(0x20);
    }
  });

  it("OL line in full tti decodes correctly", () => {
    const tti = "PN,10000\nSC,0000\nPS,8000\nRE,0\nCT,8,T\nOL,1,\x1BAHELLO\n";
    const result = decodeTti(tti);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const row = result.value[0]?.rows[1];
      expect(row?.cells[0]).toBe(0x01); // alpha red: \x1BA → 0x01
      expect(row?.cells[1]).toBe(0x48); // H
      expect(row?.cells[2]).toBe(0x45); // E
    }
  });
});

// ---------------------------------------------------------------------------
// T-DEC-03: FL line decoding
// ---------------------------------------------------------------------------

describe("decodeTti — T-DEC-03: FL line decoding", () => {
  it("FL,100,200,300,400,500,100 → 6 parsed links", () => {
    const tti = "PN,10000\nSC,0000\nPS,8000\nRE,0\nCT,8,T\nFL,100,200,300,400,500,100\n";
    const result = decodeTti(tti);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const links = result.value[0]?.fastextLinks;
      expect(links?.length).toBe(6);
      expect(links?.[0]?.present).toBe(true);
      if (links?.[0]?.present) {
        expect(links[0].address.magazine).toBe(1);
        expect(links[0].address.page).toBe(0x00);
      }
      expect(links?.[1]?.present).toBe(true);
      if (links?.[1]?.present) {
        expect(links[1].address.magazine).toBe(2);
      }
    }
  });

  it("FL with 8FF absent sentinel → those slots decode as absent", () => {
    // 8FF is the null-link sentinel written by our encoder for absent links
    const tti = "PN,10000\nSC,0000\nPS,8000\nRE,0\nCT,8,T\nFL,100,8FF,300,8FF,8FF,100\n";
    const result = decodeTti(tti);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const links = result.value[0]?.fastextLinks;
      expect(links?.[0]?.present).toBe(true);
      expect(links?.[1]?.present).toBe(false); // 8FF → absent
      expect(links?.[2]?.present).toBe(true);
      expect(links?.[3]?.present).toBe(false); // 8FF → absent
      expect(links?.[4]?.present).toBe(false); // 8FF → absent
      expect(links?.[5]?.present).toBe(true);
    }
  });

  it("FL,000,200,000,400,000,100 → absent links where hex = 000 (legacy format)", () => {
    // Legacy "000" is also decoded as absent for compatibility
    const tti = "PN,10000\nSC,0000\nPS,8000\nRE,0\nCT,8,T\nFL,000,200,000,400,000,100\n";
    const result = decodeTti(tti);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const links = result.value[0]?.fastextLinks;
      expect(links?.[0]?.present).toBe(false);
      expect(links?.[1]?.present).toBe(true);
      expect(links?.[2]?.present).toBe(false);
      expect(links?.[3]?.present).toBe(true);
      expect(links?.[4]?.present).toBe(false);
      expect(links?.[5]?.present).toBe(true);
    }
  });

  it("page without FL line → all 6 links are absent", () => {
    const tti = "PN,10000\nSC,0000\nPS,8000\nRE,0\nCT,8,T\n";
    const result = decodeTti(tti);
    expect(result.ok).toBe(true);
    if (result.ok) {
      const links = result.value[0]?.fastextLinks;
      expect(links?.length).toBe(6);
      for (const link of links ?? []) {
        expect(link.present).toBe(false);
      }
    }
  });
});
