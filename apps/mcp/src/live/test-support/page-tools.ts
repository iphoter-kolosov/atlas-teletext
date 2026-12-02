/** Helpers shared by the live tests. Not part of the shipped code. */

import { type TeletextPage, computeScreenModel } from "@atlas/teletext";

const ATTR_NAME: Record<number, string> = {
  1: "alphaRed",
  2: "alphaGreen",
  3: "alphaYellow",
  4: "alphaBlue",
  5: "alphaMagenta",
  6: "alphaCyan",
  7: "alphaWhite",
  8: "flash",
  9: "steady",
  12: "normalHeight",
  13: "doubleHeight",
  17: "mosaicRed",
  18: "mosaicGreen",
  19: "mosaicYellow",
  20: "mosaicBlue",
  21: "mosaicMagenta",
  22: "mosaicCyan",
  23: "mosaicWhite",
  24: "conceal",
  28: "blackBackground",
  29: "newBackground",
  30: "holdMosaics",
  31: "releaseMosaics",
};

/** Convert a built page into the JSON an agent would send to publish_page. */
export function pageToInput(page: TeletextPage): unknown {
  const rows: { row: number; cells: unknown[] }[] = [];
  page.rows.forEach((r, row) => {
    if (r.isDoubleHeightShadow) return; // not writable
    if (r.cells.every((c) => c === 0x20)) return;
    const ops: unknown[] = [];
    let run = "";
    for (const c of r.cells) {
      if (c >= 0x20) {
        run += String.fromCharCode(c);
        continue;
      }
      if (run !== "") {
        ops.push(run);
        run = "";
      }
      const name = ATTR_NAME[c];
      if (name === undefined) throw new Error(`no attribute name for code ${c}`);
      ops.push({ attr: name });
    }
    if (run !== "") ops.push(run);
    rows.push({ row, cells: ops });
  });
  const num = `${page.address.magazine}${page.address.page.toString(16).toUpperCase().padStart(2, "0")}`;
  return {
    num,
    rows,
    fastextLinks: page.fastextLinks.map((l) =>
      l.present
        ? {
            present: true,
            address: {
              magazine: l.address.magazine,
              page: l.address.page,
              subpage: l.address.subpage,
            },
          }
        : { present: false }
    ),
  };
}

/** Text of a row: attribute cells and held mosaics become spaces. */
export function rowText(page: TeletextPage, row: number): string {
  const model = computeScreenModel(page);
  const cells = model[row] ?? [];
  return cells
    .map((c) =>
      c.isMosaic || c.glyph < 0x20 || c.glyph > 0x7f ? " " : String.fromCharCode(c.glyph)
    )
    .join("");
}

/** Upper-case letter-words shown as text (mosaic cells excluded). */
export function pageWords(page: TeletextPage): Set<string> {
  const words = new Set<string>();
  for (let row = 0; row < 25; row++) {
    for (const w of rowText(page, row)
      .toUpperCase()
      .match(/[A-Z]+/g) ?? [])
      words.add(w);
  }
  return words;
}

/** Whole page text, rows joined by newlines. */
export function pageText(page: TeletextPage): string {
  return Array.from({ length: 25 }, (_, r) => rowText(page, r)).join("\n");
}

export function cellsOf(page: TeletextPage): number[][] {
  return page.rows.map((r) => [...r.cells]);
}
