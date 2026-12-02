/**
 * Alpha colour codes (0x01–0x07) select alphanumeric mode (ETSI EN 300 706 §12.2,
 * Set-After). Cells after one are G0 text, never mosaics, while the hold-mosaics
 * state is kept. Regression: "DIAL 300 FOR A REPLAY" on page 400 drew its digits
 * as sextants because the model stayed in mosaic mode after an alpha colour.
 */
import { describe, expect, it } from "vitest";
import { PageBuilder } from "./builder.js";
import { computeScreenModel } from "./screen-model.js";

describe("computeScreenModel — alpha colour exits mosaic mode", () => {
  function row(): PageBuilder {
    const builder = new PageBuilder();
    builder.row(1);
    builder.mosaicColour("red"); // cell 0 = 0x11
    builder.holdMosaics(); //       cell 1 = 0x1E
    builder.mosaic(0x7f); //        cell 2 = full block, becomes the held mosaic
    builder.alphaColour("white"); // cell 3 = 0x07 (Set-After)
    builder.text("300!"); //        cells 4–7
    return builder;
  }

  it("digits and '!' after an alpha colour are text cells (isMosaic=false)", () => {
    const model = computeScreenModel(row().build());
    const expected = [0x33, 0x30, 0x30, 0x21]; // 3 0 0 !
    expected.forEach((glyph, i) => {
      const cell = model[1]?.[4 + i];
      expect(cell?.glyph).toBe(glyph);
      expect(cell?.isMosaic).toBe(false);
      expect(cell?.fg).toBe("white");
    });
  });

  it("the alpha attribute cell itself (Set-After) still shows the held mosaic", () => {
    const model = computeScreenModel(row().build());
    const attr = model[1]?.[3];
    expect(attr?.glyph).toBe(0x7f);
    expect(attr?.isMosaic).toBe(true);
    expect(attr?.fg).toBe("red"); // the colour change applies from the next cell
  });

  it("the hold-mosaics state is kept; only the mode changes", () => {
    const model = computeScreenModel(row().build());
    for (let c = 4; c <= 7; c++) expect(model[1]?.[c]?.holdMosaics).toBe(true);
  });

  it("a spacing attribute after the alpha colour is a plain space, not the held mosaic", () => {
    const builder = row();
    builder.alphaColour("yellow"); // cell 8: alphanumeric mode, hold still on
    const model = computeScreenModel(builder.build());
    expect(model[1]?.[8]?.glyph).toBe(0x20);
    expect(model[1]?.[8]?.isMosaic).toBe(false);
  });

  it("a later mosaic colour enters mosaic mode again", () => {
    const builder = row();
    builder.mosaicColour("cyan"); // cell 8 (Set-After)
    builder.mosaic(0x23); //         cell 9
    const model = computeScreenModel(builder.build());
    expect(model[1]?.[9]?.isMosaic).toBe(true);
    expect(model[1]?.[9]?.glyph).toBe(0x23);
    expect(model[1]?.[9]?.fg).toBe("cyan");
  });
});
