/**
 * Unit tests for screen-model.ts (tasks T-SCR-01, T-SCR-02, T-SCR-03).
 *
 * Set-At/Set-After table verified 31.10.2026 against zvbi Level 1 renderer.
 * All tests reference teletext-spec.md rules.
 */
import { describe, expect, it } from "vitest";
import { ATTR } from "./attributes.js";
import { PageBuilder } from "./builder.js";
import { computeScreenModel } from "./screen-model.js";

// ---------------------------------------------------------------------------
// T-SCR-01: row reset and basic Set-At/Set-After state machine
// ---------------------------------------------------------------------------

describe("computeScreenModel — T-SCR-01: row reset defaults", () => {
  it("start of row: fg=white, bg=black, flash=false, height=normal, mosaicMode=contiguous", () => {
    const builder = new PageBuilder();
    builder.row(1).text("A");
    const model = computeScreenModel(builder.build());
    const cell = model[1]?.[0];
    expect(cell?.fg).toBe("white");
    expect(cell?.bg).toBe("black");
    expect(cell?.flash).toBe(false);
    expect(cell?.height).toBe("normal");
    expect(cell?.mosaicMode).toBe("contiguous");
    expect(cell?.holdMosaics).toBe(false);
    expect(cell?.isMosaic).toBe(false);
    expect(cell?.conceal).toBe(false);
  });

  it("alpha red (0x01, Set-After): attribute cell fg stays white; next cell is red", () => {
    // 0x01 is Set-After: the attribute cell itself still uses the PRE-attribute fg (white).
    // The cell after 0x01 gets fg=red.
    const builder = new PageBuilder();
    builder.row(1);
    builder.alphaColour("red"); // cell 0 = 0x01 (Set-After)
    builder.text("A");          // cell 1 = 0x41
    const model = computeScreenModel(builder.build());
    // Cell 0 (the attribute cell): fg should be white (Set-After hasn't fired yet)
    expect(model[1]?.[0]?.fg).toBe("white");
    expect(model[1]?.[0]?.glyph).toBe(0x20); // attribute cell → space
    // Cell 1: fg should be red (Set-After applied)
    expect(model[1]?.[1]?.fg).toBe("red");
    expect(model[1]?.[1]?.glyph).toBe(0x41); // 'A'
  });

  it("steady (0x09, Set-At): cancels flash on its own cell", () => {
    // Flash (0x08) is Set-After → takes effect after that cell.
    // Steady (0x09) is Set-At → takes effect on its own cell.
    // Sequence: 0x08 flash | 0x09 steady | 0x41 text
    // Cell 0 (flash): flash is still false (Set-After not yet applied)
    // Cell 1 (steady): Set-At cancels flash BEFORE deciding glyph → flash=false
    // Cell 2 (text): flash=false
    const builder = new PageBuilder();
    builder.row(1);
    builder.flash();   // cell 0 = 0x08 (Set-After)
    builder.steady();  // cell 1 = 0x09 (Set-At)
    builder.text("A"); // cell 2
    const model = computeScreenModel(builder.build());
    expect(model[1]?.[0]?.flash).toBe(false); // 0x08 is Set-After → not applied yet on cell 0
    expect(model[1]?.[1]?.flash).toBe(false); // 0x09 Set-At cancels flash on cell 1 itself
    expect(model[1]?.[2]?.flash).toBe(false); // still false
  });

  it("new background (0x1D, Set-At): bg := fg on the attribute cell itself", () => {
    // alphaColour('red') at cell 0 → Set-After: fg becomes red from cell 1 onward.
    // newBackground (0x1D) at cell 1 → Set-At: bg := fg (now red) on cell 1 itself.
    const builder = new PageBuilder();
    builder.row(1);
    builder.alphaColour("red"); // cell 0 = 0x01 (Set-After → fg=red after cell 0)
    builder.newBackground();    // cell 1 = 0x1D (Set-At → bg := fg = red)
    builder.text("A");          // cell 2
    const model = computeScreenModel(builder.build());
    // Cell 0: fg=white (Set-After hasn't fired), bg=black
    expect(model[1]?.[0]?.fg).toBe("white");
    expect(model[1]?.[0]?.bg).toBe("black");
    // Cell 1 (0x1D, Set-At): fg has arrived as red (Set-After of cell 0 fired), bg becomes red
    expect(model[1]?.[1]?.bg).toBe("red");
    // Cell 2: bg is still red
    expect(model[1]?.[2]?.bg).toBe("red");
  });

  it("black background (0x1C, Set-At): bg becomes black on the attribute cell itself", () => {
    // alphaColour('cyan') → newBackground() makes bg=cyan.
    // blackBackground (0x1C) then resets bg to black on its own cell.
    const builder = new PageBuilder();
    builder.row(1);
    builder.alphaColour("cyan"); // cell 0: Set-After → fg=cyan from cell 1
    builder.newBackground();     // cell 1: Set-At → bg=cyan
    builder.blackBackground();   // cell 2: Set-At → bg=black (reset)
    builder.text("A");           // cell 3
    const model = computeScreenModel(builder.build());
    // Cell 1: bg should be cyan
    expect(model[1]?.[1]?.bg).toBe("cyan");
    // Cell 2: 0x1C Set-At → bg=black on this cell
    expect(model[1]?.[2]?.bg).toBe("black");
    // Cell 3: bg still black
    expect(model[1]?.[3]?.bg).toBe("black");
  });
});

// ---------------------------------------------------------------------------
// Conceal (0x18, Set-At) — REQ-SCR-005 / CellDisplay.conceal field
// ---------------------------------------------------------------------------

describe("computeScreenModel — conceal (0x18, Set-At)", () => {
  it("default: every cell reports conceal=false", () => {
    const builder = new PageBuilder();
    builder.row(1).text("VISIBLE");
    const model = computeScreenModel(builder.build());
    for (const cell of model[1] ?? []) {
      expect(cell.conceal).toBe(false);
    }
  });

  it("conceal (0x18, Set-At): takes effect on its own cell and persists to the right", () => {
    // 0x18 is Set-At → the conceal attribute cell itself is concealed, and so is
    // every following cell until a colour attribute clears it.
    const builder = new PageBuilder();
    builder.row(1);
    builder.text("AB");          // cells 0-1: visible
    builder.rawCell(ATTR.CONCEAL); // cell 2 = 0x18 (Set-At: conceal on this cell)
    builder.text("XY");          // cells 3-4: concealed
    const model = computeScreenModel(builder.build());
    expect(model[1]?.[0]?.conceal).toBe(false);
    expect(model[1]?.[1]?.conceal).toBe(false);
    expect(model[1]?.[2]?.conceal).toBe(true); // Set-At → attribute cell itself
    expect(model[1]?.[3]?.conceal).toBe(true);
    expect(model[1]?.[4]?.conceal).toBe(true);
  });

  it("an alpha colour attribute after conceal clears it (Set-After, from the next cell)", () => {
    // 0x18 conceal; then alpha white (0x07, Set-After) clears conceal from the
    // cell AFTER the colour attribute.
    const builder = new PageBuilder();
    builder.row(1);
    builder.rawCell(ATTR.CONCEAL); // cell 0 = 0x18: conceal on + from here
    builder.text("HID");           // cells 1-3: concealed
    builder.alphaColour("white");  // cell 4 = 0x07 (Set-After: clears conceal after cell 4)
    builder.text("OK");            // cells 5-6: visible again
    const model = computeScreenModel(builder.build());
    expect(model[1]?.[0]?.conceal).toBe(true);
    expect(model[1]?.[3]?.conceal).toBe(true);
    // Cell 4 is the colour attribute itself: conceal cleared as a Set-After effect,
    // so from cell 5 onward conceal is false. Cell 4 still carries the prior state.
    expect(model[1]?.[4]?.conceal).toBe(true);
    expect(model[1]?.[5]?.conceal).toBe(false);
    expect(model[1]?.[6]?.conceal).toBe(false);
  });

  it("conceal resets at the start of each row", () => {
    const builder = new PageBuilder();
    builder.row(1);
    builder.rawCell(ATTR.CONCEAL); // row 1 cell 0: conceal on
    builder.text("HIDDEN");
    builder.row(2).text("PLAIN"); // row 2: fresh state, conceal off
    const model = computeScreenModel(builder.build());
    expect(model[1]?.[0]?.conceal).toBe(true);
    for (const cell of model[2] ?? []) {
      expect(cell.conceal).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// T-SCR-02: double height
// ---------------------------------------------------------------------------

describe("computeScreenModel — T-SCR-02: double height", () => {
  it("row r (1–22) with 0x0D (Set-After) → cells after the attribute have height='double-top'", () => {
    const builder = new PageBuilder();
    builder.row(5);
    builder.doubleHeight(); // cell 0 = 0x0D (Set-After)
    builder.text("HI");
    const model = computeScreenModel(builder.build());
    // Cell 0 is the attribute cell: Set-After not yet applied → height is still normal
    expect(model[5]?.[0]?.height).toBe("normal");
    // Cell 1 onwards: height should be double-top
    expect(model[5]?.[1]?.height).toBe("double-top");
    expect(model[5]?.[2]?.height).toBe("double-top");
  });

  it("row r+1 following a double-height row → all cells have height='double-bottom'", () => {
    // Per zvbi (verified 31.10.2026): double-top cells copy their attrs into row r+1.
    // Non-double columns get spaces with default attrs.  All cells in r+1 have
    // height='double-bottom' regardless of which column was double-top.
    const builder = new PageBuilder();
    builder.row(5);
    builder.doubleHeight();
    builder.text("TOP");
    const model = computeScreenModel(builder.build());
    // Row 6 should be all double-bottom
    const row6 = model[6];
    expect(row6).toBeDefined();
    for (let c = 0; c < 40; c++) {
      expect(row6?.[c]?.height).toBe("double-bottom");
    }
  });

  it("double-top cell copies glyph and attributes to the double-bottom cell directly below", () => {
    // 'A' in yellow double-height on row 1 →
    //   row 1 col 1: glyph='A' (0x41), fg=yellow, height=double-top
    //   row 2 col 1: glyph='A' (0x41), fg=yellow, height=double-bottom
    // Verified against zvbi: renderer draws bottom half of the same character data.
    const builder = new PageBuilder();
    builder.row(1);
    builder.doubleHeight();         // cell 0: attr, Set-After → height=double-top from cell 1
    builder.alphaColour("yellow");  // cell 1: attr, Set-After → fg=yellow from cell 2
    builder.text("A");              // cell 2: glyph=0x41, fg=yellow, height=double-top
    const model = computeScreenModel(builder.build());

    const topCell = model[1]?.[2];
    const bottomCell = model[2]?.[2];

    // Confirm the top cell has the expected attributes
    expect(topCell?.height).toBe("double-top");
    expect(topCell?.glyph).toBe(0x41);
    expect(topCell?.fg).toBe("yellow");
    expect(topCell?.bg).toBe("black");
    expect(topCell?.flash).toBe(false);
    expect(topCell?.isMosaic).toBe(false);

    // Row 2, same column: must be an exact copy except height='double-bottom'
    expect(bottomCell?.height).toBe("double-bottom");
    expect(bottomCell?.glyph).toBe(0x41);      // same glyph
    expect(bottomCell?.fg).toBe("yellow");     // same fg
    expect(bottomCell?.bg).toBe("black");      // same bg
    expect(bottomCell?.flash).toBe(false);     // same flash
    expect(bottomCell?.isMosaic).toBe(false);  // same isMosaic
    expect(bottomCell?.conceal).toBe(topCell?.conceal); // conceal copied too
    expect(bottomCell?.mosaicMode).toBe(topCell?.mosaicMode); // same mosaicMode
  });

  it("non-double columns in a double-bottom row have glyph=0x20 and default attributes", () => {
    // Row 1: only cell 1 onwards is double-top (cell 0 is a normal attribute cell).
    // Row 2 col 0: should be space with default attrs (white fg, black bg, no flash).
    const builder = new PageBuilder();
    builder.row(1);
    builder.doubleHeight(); // cell 0: normal height (Set-After not yet applied)
    builder.text("A");      // cell 1: double-top, glyph=0x41
    const model = computeScreenModel(builder.build());

    // Col 0 of row 2: the doubleHeight attribute cell was normal height, so it becomes
    // a default-attrs space in the double-bottom row.
    const bottomCol0 = model[2]?.[0];
    expect(bottomCol0?.height).toBe("double-bottom");
    expect(bottomCol0?.glyph).toBe(0x20);
    expect(bottomCol0?.fg).toBe("white");
    expect(bottomCol0?.bg).toBe("black");
    expect(bottomCol0?.flash).toBe(false);
    expect(bottomCol0?.conceal).toBe(false);
  });

  it("double height on row 0 is ignored (row 0 cells stay normal)", () => {
    const builder = new PageBuilder();
    builder.row(0); // header row — double height ignored per spec
    builder.doubleHeight();
    builder.text("HEAD");
    const model = computeScreenModel(builder.build());
    // All cells in row 0 should be normal
    for (let c = 0; c < 40; c++) {
      expect(model[0]?.[c]?.height).toBe("normal");
    }
    // Row 1 should NOT be all double-bottom (since row 0's double-height was ignored)
    const row1Heights = model[1]?.map((c) => c.height) ?? [];
    expect(row1Heights.some((h) => h === "double-bottom")).toBe(false);
  });

  it("double height on row 23 is ignored (row >= 23 per spec)", () => {
    const builder = new PageBuilder();
    builder.row(23); // ≥ 23 — double height ignored per spec
    builder.doubleHeight();
    builder.text("FOOT");
    const model = computeScreenModel(builder.build());
    // Row 23 cells should be normal (double height suppressed)
    for (let c = 0; c < 40; c++) {
      expect(model[23]?.[c]?.height).toBe("normal");
    }
  });

  it("double height on row 22 (last valid row) is effective", () => {
    const builder = new PageBuilder();
    builder.row(22);
    builder.doubleHeight();
    builder.text("OK");
    const model = computeScreenModel(builder.build());
    // Row 22: after the attribute cell, height should be double-top
    expect(model[22]?.[1]?.height).toBe("double-top");
    // Row 23 should be all double-bottom
    for (let c = 0; c < 40; c++) {
      expect(model[23]?.[c]?.height).toBe("double-bottom");
    }
  });
});

// ---------------------------------------------------------------------------
// T-SCR-03: mosaic mode and hold mosaics
// ---------------------------------------------------------------------------

describe("computeScreenModel — T-SCR-03: mosaic mode and hold mosaics", () => {
  it("after a mosaic colour attribute (Set-After), mosaic-range cells are isMosaic=true", () => {
    const builder = new PageBuilder();
    builder.row(1);
    builder.mosaicColour("red"); // cell 0 = 0x11 (Set-After → isMosaic=true from cell 1)
    builder.mosaic(0x7f);        // cell 1 = 0x7F — full mosaic block (0x60–0x7F range)
    const model = computeScreenModel(builder.build());
    // Cell 0 (attribute): isMosaic=false (Set-After not yet applied)
    expect(model[1]?.[0]?.isMosaic).toBe(false);
    // Cell 1: isMosaic=true (0x7F is in 0x60–0x7F, bit 0x20 is set)
    expect(model[1]?.[1]?.isMosaic).toBe(true);
    expect(model[1]?.[1]?.glyph).toBe(0x7f);
  });

  it("0x1E (hold mosaics, Set-At): attribute cell displays the last held mosaic glyph", () => {
    // Sequence: mosaic colour | mosaic 0x7F | hold mosaics
    // The hold-mosaics cell is a spacing attribute; since hold is on + mosaic mode,
    // it shows the lastMosaicGlyph (0x7F) instead of a space.
    const builder = new PageBuilder();
    builder.row(1);
    builder.mosaicColour("white"); // cell 0 = 0x17 (Set-After: isMosaic=true from cell 1)
    builder.mosaic(0x7f);          // cell 1 = 0x7F (becomes lastMosaicGlyph)
    builder.holdMosaics();         // cell 2 = 0x1E (Set-At: holdMosaics=true on cell 2)
    builder.alphaColour("white");  // cell 3 = 0x07 (Set-After spacing attr)
    const model = computeScreenModel(builder.build());
    // Cell 2 (hold mosaics, 0x1E): Set-At fires → holdMosaics=true; then glyph decision:
    //   holdMosaics=true AND isMosaic=true → show lastMosaicGlyph (0x7F)
    expect(model[1]?.[2]?.glyph).toBe(0x7f);
    expect(model[1]?.[2]?.isMosaic).toBe(true);
  });

  it("0x1F (release mosaics, Set-After): its own cell still shows held mosaic; next cell does not", () => {
    const builder = new PageBuilder();
    builder.row(1);
    builder.mosaicColour("white"); // cell 0 = 0x17 (Set-After: mosaic mode from cell 1)
    builder.mosaic(0x7f);          // cell 1 = 0x7F (lastMosaicGlyph = 0x7F)
    builder.holdMosaics();         // cell 2 = 0x1E (Set-At: holdMosaics=true)
    builder.releaseMosaics();      // cell 3 = 0x1F (Set-After: holdMosaics=false AFTER cell 3)
    builder.alphaColour("white");  // cell 4 = 0x07 (attribute cell)
    const model = computeScreenModel(builder.build());
    // Cell 3 (0x1F, Set-After): holdMosaics still true before Set-After → glyph = lastMosaicGlyph
    expect(model[1]?.[3]?.glyph).toBe(0x7f);
    // Cell 4 (0x07, attribute): holdMosaics is now false → glyph = 0x20 (space)
    expect(model[1]?.[4]?.glyph).toBe(0x20);
  });

  it("contiguous vs separated mosaics (Set-At) switch mosaicMode on the same cell", () => {
    const builder = new PageBuilder();
    builder.row(1);
    builder.mosaicColour("white");    // cell 0 = 0x17 (enters mosaic mode)
    builder.separatedMosaics();       // cell 1 = 0x1A (Set-At)
    builder.mosaic(0x7f);             // cell 2
    builder.contiguousMosaics();      // cell 3 = 0x19 (Set-At)
    builder.mosaic(0x7f);             // cell 4
    const model = computeScreenModel(builder.build());
    // Cell 1 (0x1A, Set-At): mosaicMode switches to separated on this cell
    expect(model[1]?.[1]?.mosaicMode).toBe("separated");
    // Cell 2: mosaicMode=separated
    expect(model[1]?.[2]?.mosaicMode).toBe("separated");
    // Cell 3 (0x19, Set-At): mosaicMode switches back to contiguous
    expect(model[1]?.[3]?.mosaicMode).toBe("contiguous");
    // Cell 4: mosaicMode=contiguous
    expect(model[1]?.[4]?.mosaicMode).toBe("contiguous");
  });

  it("mosaic codes 0x40–0x5F are blast-through (isMosaic=false) even in mosaic mode", () => {
    // 0x40–0x5F do NOT have bit 0x20 set, so they are G0 capitals, not G1 mosaics.
    const builder = new PageBuilder();
    builder.row(1);
    builder.mosaicColour("white"); // cell 0 — enter mosaic mode (Set-After)
    builder.rawCell(0x41);         // cell 1 = 'A' (0x41 is in 0x40–0x5F — blast-through)
    const model = computeScreenModel(builder.build());
    // Cell 1: isMosaic=false (0x41 is blast-through, not in 0x20–0x3F or 0x60–0x7F)
    expect(model[1]?.[1]?.isMosaic).toBe(false);
    expect(model[1]?.[1]?.glyph).toBe(0x41);
  });

  it("single start-box (0x0B once) has no effect — needs two in a row", () => {
    // Per teletext-spec: boxes need the code TWICE in a row. A single 0x0B does nothing.
    // We confirm the model computes without error and the next cell is unaffected.
    const builder = new PageBuilder();
    builder.row(1);
    builder.rawCell(0x0b); // start-box once
    builder.text("A");     // cell 1
    const model = computeScreenModel(builder.build());
    // Cell 0 is a spacing attribute → glyph = space (no hold active)
    expect(model[1]?.[0]?.glyph).toBe(0x20);
    // Cell 1 should have the 'A' glyph with default state (start-box alone did nothing)
    expect(model[1]?.[1]?.glyph).toBe(0x41);
    expect(model[1]?.[1]?.fg).toBe("white");
  });
});

// ---------------------------------------------------------------------------
// Additional integration examples
// ---------------------------------------------------------------------------

describe("computeScreenModel — integration examples", () => {
  it("a full row of spaces has all cells glyph=0x20, fg=white, bg=black", () => {
    const builder = new PageBuilder();
    // Row 1 is all spaces by default
    const model = computeScreenModel(builder.build());
    const row = model[1];
    expect(row?.length).toBe(40);
    for (const cell of row ?? []) {
      expect(cell.glyph).toBe(0x20);
      expect(cell.fg).toBe("white");
      expect(cell.bg).toBe("black");
    }
  });

  it("colour chain: red text then green text — colours propagate correctly", () => {
    const builder = new PageBuilder();
    builder.row(1);
    builder.alphaColour("red");   // cell 0 — Set-After: red from cell 1
    builder.text("HI");           // cells 1-2 — should be red
    builder.alphaColour("green"); // cell 3 — Set-After: green from cell 4
    builder.text("OK");           // cells 4-5 — should be green
    const model = computeScreenModel(builder.build());
    expect(model[1]?.[1]?.fg).toBe("red");
    expect(model[1]?.[2]?.fg).toBe("red");
    expect(model[1]?.[4]?.fg).toBe("green");
    expect(model[1]?.[5]?.fg).toBe("green");
  });

  it("model returns exactly 25 rows of 40 cells each", () => {
    const builder = new PageBuilder();
    const model = computeScreenModel(builder.build());
    expect(model.length).toBe(25);
    for (const row of model) {
      expect(row.length).toBe(40);
    }
  });
});
