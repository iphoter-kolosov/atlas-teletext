import { ATTR, PageBuilder, computeScreenModel, decodeTti, encodeTti } from "@atlas/teletext";
import { describe, expect, it } from "vitest";
import {
  PORTRAIT_ALPHABET,
  PORTRAIT_CELL_COLS,
  PORTRAIT_RESERVED_COLS,
  PortraitError,
  loadPortraitRows,
  loadPortraitText,
  parsePortrait,
  portraitToCells,
} from "./portrait.js";

/**
 * Golden table: all 12 rows of the committed fixture (REQ-LIVE-026), the architect's
 * front view v2 (36 px, 14 cells): red hair framing both sides, white face, a solid blue
 * visor band, a dark mouth, a white neck into a teal (cyan) top. Layout per row: colour,
 * hold, cells 2..12 (picture), blank cell 13. A colour change is a mosaic-colour attribute
 * (0x11 red, 0x14 blue, 0x16 cyan, 0x17 white). Approved by eye at 1x on the TV.
 */
const GOLDEN: number[][] = [
  [0x11, 0x1e, 0x20, 0x60, 0x7c, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7c, 0x30, 0x20, 0x20],
  [0x11, 0x1e, 0x78, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x74, 0x20],
  [0x11, 0x1e, 0x7f, 0x7f, 0x17, 0x7f, 0x7f, 0x7f, 0x7f, 0x11, 0x7f, 0x7f, 0x7f, 0x20],
  [0x11, 0x1e, 0x7f, 0x7f, 0x14, 0x7f, 0x7f, 0x7f, 0x7f, 0x11, 0x7f, 0x7f, 0x7f, 0x20],
  [0x11, 0x1e, 0x7f, 0x7f, 0x17, 0x7f, 0x7f, 0x7f, 0x7f, 0x11, 0x7f, 0x7f, 0x7f, 0x20],
  [0x11, 0x1e, 0x7f, 0x7f, 0x17, 0x7f, 0x2f, 0x2f, 0x7f, 0x11, 0x7f, 0x7f, 0x7f, 0x20],
  [0x11, 0x1e, 0x7f, 0x7f, 0x7f, 0x17, 0x7f, 0x7f, 0x11, 0x7f, 0x7f, 0x7f, 0x7f, 0x20],
  [0x11, 0x1e, 0x7f, 0x7f, 0x7f, 0x7f, 0x17, 0x7f, 0x11, 0x7f, 0x7f, 0x7f, 0x7f, 0x20],
  [0x11, 0x1e, 0x7f, 0x7f, 0x16, 0x7f, 0x17, 0x7f, 0x16, 0x7f, 0x11, 0x7f, 0x7f, 0x20],
  [0x11, 0x1e, 0x7f, 0x7f, 0x16, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x11, 0x7f, 0x20],
  [0x11, 0x1e, 0x7f, 0x16, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x20],
  [0x16, 0x1e, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x20],
];

describe("atlas portrait fixture", () => {
  const text = loadPortraitText();
  const pixels = parsePortrait(text);

  it("has the declared size and alphabet", () => {
    expect([30, 33, 36]).toContain(pixels.length);
    for (const row of pixels) {
      expect(row.length).toBe(28);
      for (const ch of row) expect(PORTRAIT_ALPHABET).toContain(ch);
    }
  });

  it("is 36 pixels high with the 4-px left and 2-px right margins", () => {
    expect(pixels.length).toBe(36);
    for (const row of pixels) {
      expect(row.slice(0, 4)).toBe("....");
      expect(row.slice(26)).toBe("..");
    }
  });

  it("uses red hair, white skin, a blue visor and a cyan top", () => {
    const all = pixels.join("");
    for (const ch of "RWBC") expect(all).toContain(ch);
  });

  it("has a solid blue visor band across the eyes at pixel rows 9-11", () => {
    for (const y of [9, 10, 11]) expect(pixels[y]).toContain("BBBBBBBBBB");
  });

  it("matches the golden table of mosaic codes", () => {
    expect(portraitToCells(pixels)).toEqual(GOLDEN);
  });

  it("every portrait row fits the reserved columns", () => {
    for (const row of loadPortraitRows()) {
      expect(row.length).toBe(PORTRAIT_CELL_COLS);
      expect(row.length).toBeLessThanOrEqual(PORTRAIT_RESERVED_COLS);
    }
  });

  it("uses only valid sextant codes for pictures (never 0x40-0x5F)", () => {
    for (const row of loadPortraitRows()) {
      for (const code of row.slice(2)) {
        const attribute = code < 0x20;
        if (!attribute) expect(code >= 0x40 && code <= 0x5f).toBe(false);
      }
    }
  });

  it("a colour-change cell sits between two mosaic cells so hold can repeat one", () => {
    for (const row of loadPortraitRows()) {
      row.slice(2).forEach((code, i) => {
        if (code >= 0x11 && code <= 0x17)
          expect(i, "not the first picture cell").toBeGreaterThan(0);
      });
    }
  });

  describe("on a page", () => {
    const rows = loadPortraitRows();
    const builder = new PageBuilder(4, 0x00, 0);
    rows.forEach((cells, r) => {
      builder.row(3 + r);
      for (const code of cells) {
        const w = builder.rawCell(code);
        if (!w.ok) throw new Error(w.error.reason);
      }
      const w = builder.rawCell(ATTR.ALPHA_WHITE);
      if (!w.ok) throw new Error(w.error.reason);
    });
    const page = builder.build();

    it("round-trips through .tti", () => {
      const back = decodeTti(encodeTti(page));
      expect(back.ok).toBe(true);
      if (back.ok) expect(back.value[0]?.rows).toEqual(page.rows);
    });

    // Picture cells are page columns 2..12: hair 2-4, face 5-9, hair 10-12 on the face rows.
    it("shows red hair on BOTH sides of the face rows", () => {
      const model = computeScreenModel(page);
      for (let r = 2; r <= 5; r++) {
        for (const col of [2, 3, 4, 10, 11, 12]) {
          const cell = model[3 + r]?.[col];
          expect(cell?.isMosaic, `row ${3 + r} col ${col}`).toBe(true);
          expect(cell?.fg, `row ${3 + r} col ${col}`).toBe("red");
        }
      }
    });

    it("shows a white face five cells wide and a blue visor band across it", () => {
      const model = computeScreenModel(page);
      for (let col = 5; col <= 9; col++) {
        expect(model[3 + 2]?.[col]?.fg, `forehead col ${col}`).toBe("white");
        expect(model[3 + 3]?.[col]?.fg, `visor col ${col}`).toBe("blue");
        expect(model[3 + 3]?.[col]?.glyph, `visor col ${col}`).toBe(0x7f);
        expect(model[3 + 4]?.[col]?.fg, `cheek col ${col}`).toBe("white");
      }
    });

    it("has no blue outside the visor row", () => {
      const model = computeScreenModel(page);
      for (let r = 0; r < rows.length; r++) {
        if (r === 3) continue;
        for (let col = 2; col <= 12; col++) {
          expect(model[3 + r]?.[col]?.fg, `row ${3 + r} col ${col}`).not.toBe("blue");
        }
      }
    });

    it("shows hair over the top", () => {
      const model = computeScreenModel(page);
      for (const col of [5, 6, 7, 8, 9]) {
        expect(model[3]?.[col]?.fg).toBe("red");
        expect(model[3]?.[col]?.glyph).toBe(0x7f);
      }
    });

    it("ends in a teal (cyan) top at the bottom", () => {
      const model = computeScreenModel(page);
      for (const col of [5, 8, 12]) expect(model[3 + 11]?.[col]?.fg).toBe("cyan");
    });

    it("the closing attribute cell repeats nothing visible", () => {
      const model = computeScreenModel(page);
      for (let r = 0; r < rows.length; r++) {
        expect(model[3 + r]?.[PORTRAIT_CELL_COLS - 1]?.glyph).toBe(0x20);
      }
    });
  });

  describe("errors", () => {
    it("rejects a wrong width", () => {
      expect(() => parsePortrait(`${".".repeat(27)}\n`.repeat(30))).toThrow(PortraitError);
    });

    it("rejects a wrong height", () => {
      expect(() => parsePortrait(`${".".repeat(28)}\n`.repeat(31))).toThrow(PortraitError);
    });

    it("rejects a pixel outside the alphabet", () => {
      const rows = Array.from({ length: 30 }, () => ".".repeat(28));
      rows[3] = `${"X"}${".".repeat(27)}`;
      try {
        parsePortrait(rows.join("\n"));
        expect.unreachable();
      } catch (e) {
        expect(e).toBeInstanceOf(PortraitError);
        expect((e as PortraitError).code).toBe("PORTRAIT_ALPHABET");
      }
    });

    it("rejects a lit pixel in the left margin", () => {
      const rows = Array.from({ length: 30 }, () => ".".repeat(28));
      rows[0] = `R${".".repeat(27)}`;
      try {
        portraitToCells(rows);
        expect.unreachable();
      } catch (e) {
        expect((e as PortraitError).code).toBe("PORTRAIT_MARGIN");
      }
    });

    it("renders an empty portrait as blank rows", () => {
      const rows = Array.from({ length: 30 }, () => ".".repeat(28));
      const cells = portraitToCells(rows);
      expect(cells.length).toBe(10);
      expect(cells[0]).toEqual(new Array(PORTRAIT_CELL_COLS).fill(0x20));
    });
  });
});
