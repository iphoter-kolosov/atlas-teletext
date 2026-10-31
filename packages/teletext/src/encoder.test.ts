/**
 * Unit tests for encoder.ts (tasks T-ENC-01, T-ENC-02, T-ENC-03).
 */
import { describe, expect, it } from "vitest";
import { PageBuilder } from "./builder.js";
import { decodeTti } from "./decoder.js";
import { encodeRow, encodeTti } from "./encoder.js";
import type { FastextLink } from "./page.js";

// ---------------------------------------------------------------------------
// T-ENC-01: PN / SC / PS / RE / CT lines
// ---------------------------------------------------------------------------

describe("encodeTti — T-ENC-01: header lines", () => {
  it("magazine 1, page 0x00, subpage 0 → PN,10000", () => {
    const builder = new PageBuilder(1, 0x00, 0);
    const tti = encodeTti(builder.build());
    expect(tti).toContain("PN,10000");
  });

  it("magazine 8, page 0xFF, subpage 5 → PN,8FF05", () => {
    const builder = new PageBuilder(8, 0xff, 5);
    const tti = encodeTti(builder.build());
    expect(tti).toContain("PN,8FF05");
  });

  it("default pageStatus → PS,8000", () => {
    const builder = new PageBuilder();
    const tti = encodeTti(builder.build());
    expect(tti).toContain("PS,8000");
  });

  it("cycleTime 10 → CT,10,T", () => {
    const builder = new PageBuilder();
    builder.cycleTime(10);
    const tti = encodeTti(builder.build());
    expect(tti).toContain("CT,10,T");
  });

  it("region 0 → RE,0", () => {
    const builder = new PageBuilder();
    const tti = encodeTti(builder.build());
    expect(tti).toContain("RE,0");
  });

  it("custom subcode → SC line contains it", () => {
    const builder = new PageBuilder();
    builder.subcode(0x1234);
    const tti = encodeTti(builder.build());
    expect(tti).toContain("SC,1234");
  });

  it("default subcode → SC,0000", () => {
    const builder = new PageBuilder();
    const tti = encodeTti(builder.build());
    expect(tti).toContain("SC,0000");
  });
});

// ---------------------------------------------------------------------------
// T-ENC-02: OL row encoding
// ---------------------------------------------------------------------------

describe("encodeTti / encodeRow — T-ENC-02: OL row encoding", () => {
  it("a row of 40 spaces encodes to 40 space characters with no ESC sequences", () => {
    const cells = Array.from({ length: 40 }, () => 0x20);
    const encoded = encodeRow(cells);
    expect(encoded.length).toBe(40);
    expect(encoded).toBe(" ".repeat(40));
  });

  it("a row with 0x01 (alpha red) at cell 0 starts with ESC + 0x41", () => {
    const cells: number[] = [0x01, ...Array.from({ length: 39 }, () => 0x20)];
    const encoded = encodeRow(cells);
    // First two bytes: ESC (0x1B) and 0x41 ('A')
    expect(encoded.charCodeAt(0)).toBe(0x1b);
    expect(encoded.charCodeAt(1)).toBe(0x41);
  });

  it("a row with 0x1B (ESC attribute) at cell 0 starts with ESC + 0x5B", () => {
    // 0x1B + 0x40 = 0x5B = '['
    const cells: number[] = [0x1b, ...Array.from({ length: 39 }, () => 0x20)];
    const encoded = encodeRow(cells);
    expect(encoded.charCodeAt(0)).toBe(0x1b); // ESC
    expect(encoded.charCodeAt(1)).toBe(0x5b); // '['
  });

  it("OL line contains the encoded row text after 'OL,0,'", () => {
    const builder = new PageBuilder();
    // Put alpha red at position 0 of row 0
    builder.alphaColour("red");
    const tti = encodeTti(builder.build());
    const lines = tti.split("\n");
    const ol0 = lines.find((l) => l.startsWith("OL,0,"));
    expect(ol0).toBeDefined();
    if (ol0) {
      const rowText = ol0.slice("OL,0,".length);
      expect(rowText.charCodeAt(0)).toBe(0x1b);
      expect(rowText.charCodeAt(1)).toBe(0x41);
    }
  });

  it("P3: no raw byte < 0x20 except 0x1B in valid ESC pairs in encodeRow output", () => {
    // Test all possible single-cell control codes
    for (let code = 0x00; code <= 0x1f; code++) {
      const cells = [code, ...Array.from({ length: 39 }, () => 0x20)];
      const encoded = encodeRow(cells);
      for (let i = 0; i < encoded.length; i++) {
        const b = encoded.charCodeAt(i);
        if (b < 0x20) {
          // Must be 0x1B (ESC) and the next byte must be 0x40–0x5F
          expect(b).toBe(0x1b);
          const next = encoded.charCodeAt(i + 1);
          expect(next).toBeGreaterThanOrEqual(0x40);
          expect(next).toBeLessThanOrEqual(0x5f);
          i += 1; // skip the paired byte
        }
      }
    }
  });

  it("OL lines are emitted for rows 0–24", () => {
    const builder = new PageBuilder();
    const tti = encodeTti(builder.build());
    for (let r = 0; r <= 24; r++) {
      expect(tti).toContain(`OL,${r},`);
    }
  });
});

// ---------------------------------------------------------------------------
// T-ENC-03: FL line
// ---------------------------------------------------------------------------

describe("encodeTti — T-ENC-03: FL line", () => {
  function makeLink(magazine: number, page: number): FastextLink {
    return {
      present: true,
      address: { magazine: magazine as 1, page, subpage: 0 },
    };
  }

  it("page with all 6 links present → FL line with correct hex values", () => {
    const builder = new PageBuilder();
    const links: FastextLink[] = [
      makeLink(1, 0x00), // 100
      makeLink(2, 0x00), // 200
      makeLink(3, 0x00), // 300
      makeLink(4, 0x00), // 400
      makeLink(5, 0x00), // 500
      makeLink(1, 0x00), // 100
    ];
    const result = builder.fastextLinks(links);
    expect(result.ok).toBe(true);
    const tti = encodeTti(builder.build());
    expect(tti).toContain("FL,100,200,300,400,500,100");
  });

  it("page with no links → no FL line", () => {
    const builder = new PageBuilder();
    const tti = encodeTti(builder.build());
    expect(tti).not.toContain("FL,");
  });

  it("page with mix of present/absent → absent links emit 8FF (null-link sentinel)", () => {
    const builder = new PageBuilder();
    const links: FastextLink[] = [
      makeLink(1, 0x00), // present: 100
      { present: false }, // absent: 8FF
      makeLink(3, 0x00), // present: 300
      { present: false }, // absent: 8FF
      { present: false }, // absent: 8FF
      makeLink(1, 0x00), // present: 100
    ];
    const result = builder.fastextLinks(links);
    expect(result.ok).toBe(true);
    const tti = encodeTti(builder.build());
    expect(tti).toContain("FL,100,8FF,300,8FF,8FF,100");
  });

  it("FL line uses uppercase hex for page numbers", () => {
    const builder = new PageBuilder();
    const links: FastextLink[] = [
      makeLink(8, 0xfe), // 8FE (not 8FF to keep it present)
      makeLink(1, 0xab), // 1AB
      { present: false }, // 8FF
      { present: false }, // 8FF
      { present: false }, // 8FF
      makeLink(1, 0x00), // 100
    ];
    const result = builder.fastextLinks(links);
    expect(result.ok).toBe(true);
    const tti = encodeTti(builder.build());
    expect(tti).toContain("FL,8FE,1AB,8FF,8FF,8FF,100");
  });

  it("P4: absent link value 8FF round-trips as absent", () => {
    // 8FF written by encoder is decoded back as absent by decoder
    const builder = new PageBuilder();
    const links: FastextLink[] = [
      makeLink(1, 0x00), // red → 100
      { present: false }, // green → 8FF
      makeLink(3, 0x00), // yellow → 300
      { present: false }, // cyan → 8FF
      { present: false }, // link5 → 8FF
      makeLink(1, 0x00), // index → 100
    ];
    builder.fastextLinks(links);
    const tti = encodeTti(builder.build());
    const decoded = decodeTti(tti);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const page = decoded.value[0];
    expect(page?.fastextLinks[0]?.present).toBe(true);
    expect(page?.fastextLinks[1]?.present).toBe(false); // 8FF → absent
    expect(page?.fastextLinks[2]?.present).toBe(true);
    expect(page?.fastextLinks[3]?.present).toBe(false); // 8FF → absent
    expect(page?.fastextLinks[4]?.present).toBe(false); // 8FF → absent
    expect(page?.fastextLinks[5]?.present).toBe(true);
  });
});
