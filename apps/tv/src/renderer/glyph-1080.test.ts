/**
 * T-GLYPH-02 (tv-ui REQ-GLYPH-005): U, n, 0 and o match their source bitmaps on a
 * 1920 × 1080 window, normal and double height, normal and film mode.
 *
 * Pipeline under test:
 *   page → computeScreenModel → CanvasRenderer.paint (480 × 500 canvas, recorded into a
 *   pixel buffer) → CSS scale to the size mount() sets for 1920 × 1080.
 * The CSS step is a MODEL of the browser's `image-rendering: pixelated` upscale
 * (nearest neighbour: screen pixel X shows canvas pixel floor((X + 0.5) · 480 / cssW)).
 * jsdom has no real canvas, so this is the closest check possible without a browser.
 *
 * For every source pixel of the 6 × 10 cell (gap column and gap row included) we collect
 * the screen pixels that land in it; there must be at least one, and all of them must be
 * foreground iff the source pixel is on.
 *
 * Film mode sizes the screen from whole-pixel cells with a safe inset (REQ-FILM-001):
 * 1400 × 1050 at 1920 × 1080 (it was 1440 × 1080, with row 0 on the window edge).
 */
import { type CellDisplay, computeScreenModel, decodeTti } from "@atlas/teletext";
import { describe, expect, it } from "vitest";
import { CANVAS_H, CANVAS_W, CELL_H, CELL_W, CanvasRenderer } from "./canvas-renderer.js";
import { COLOUR_MAP } from "./colours.js";
import { getGlyph } from "./font.js";

// Row 1: white text, normal height. Row 3: double height (ESC 'M' = 0x0D), row 4 = bottom half.
// The letters sit next to each other on purpose: the old renderer fused neighbouring strokes.
const TEXT = "Un0o EUR 12000 invoice 101";
const PAGE_TTI = `PN,10100\nPS,8000\nCT,8,T\nOL,1,\u001BG${TEXT}\nOL,3,\u001BM${TEXT}\n`;
const TARGETS = [0x55, 0x6e, 0x30, 0x6f] as const; // U n 0 o

function makePixelCanvas(): { canvas: HTMLCanvasElement; pixels: string[] } {
  const pixels: string[] = new Array<string>(CANVAS_W * CANVAS_H).fill("");
  let style = "";
  const ctx = {
    get fillStyle() {
      return style;
    },
    set fillStyle(s: string) {
      style = s;
    },
    fillRect(x: number, y: number, w: number, h: number) {
      expect(Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(w) && Number.isInteger(h)).toBe(true);
      for (let yy = Math.max(0, y); yy < Math.min(CANVAS_H, y + h); yy++) {
        for (let xx = Math.max(0, x); xx < Math.min(CANVAS_W, x + w); xx++) pixels[yy * CANVAS_W + xx] = style;
      }
    },
  } as unknown as CanvasRenderingContext2D;
  const canvas = {
    width: 0,
    height: 0,
    style: { width: "", height: "", imageRendering: "" },
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
  return { canvas, pixels };
}

function px(v: string): number {
  const m = /^(\d+)px$/.exec(v);
  if (!m?.[1]) throw new Error(`not a px size: "${v}"`);
  return Number(m[1]);
}

function sourceOn(code: number, c: number, r: number): boolean {
  if (c >= 5 || r >= 9) return false; // gap column / gap row
  return ((getGlyph(code)[r] ?? 0) & (1 << (4 - c))) !== 0;
}

interface Rendered {
  model: CellDisplay[][];
  pixels: string[];
  cssW: number;
  cssH: number;
}

function renderAt1080(film: boolean): Rendered {
  const decoded = decodeTti(PAGE_TTI);
  if (!decoded.ok) throw new Error(decoded.error.reason);
  const page = decoded.value[0];
  if (!page) throw new Error("no page");
  const model = computeScreenModel(page) as CellDisplay[][];
  const { canvas, pixels } = makePixelCanvas();
  const renderer = new CanvasRenderer();
  renderer.mount(canvas, 1920, 1080, { film });
  renderer.paint(model, false, true);
  return { model, pixels, cssW: px(canvas.style.width), cssH: px(canvas.style.height) };
}

/**
 * Compare one character cell on screen against its source bitmap.
 * `rowsSpanned` = 1 for normal height, 2 for a double-height pair starting at `row`.
 */
function compareCell(
  r: Rendered,
  row: number,
  col: number,
  code: number,
  rowsSpanned: 1 | 2,
  fg: string
): string[] {
  const problems: string[] = [];
  const samples = new Map<string, boolean[]>(); // "c,r" → fg? per screen pixel
  const cellX0 = col * CELL_W;
  const cellY0 = row * CELL_H;
  const boxH = CELL_H * rowsSpanned;

  for (let Y = 0; Y < r.cssH; Y++) {
    const cy = Math.floor(((Y + 0.5) * CANVAS_H) / r.cssH);
    const ly = cy - cellY0;
    if (ly < 0 || ly >= boxH) continue;
    const sr = Math.floor((ly * 10) / boxH);
    for (let X = 0; X < r.cssW; X++) {
      const cx = Math.floor(((X + 0.5) * CANVAS_W) / r.cssW);
      const lx = cx - cellX0;
      if (lx < 0 || lx >= CELL_W) continue;
      const sc = Math.floor((lx * 6) / CELL_W);
      const key = `${sc},${sr}`;
      const list = samples.get(key) ?? [];
      list.push(r.pixels[cy * CANVAS_W + cx] === fg);
      samples.set(key, list);
    }
  }

  for (let sr = 0; sr < 10; sr++) {
    for (let sc = 0; sc < 6; sc++) {
      const list = samples.get(`${sc},${sr}`) ?? [];
      if (list.length === 0) {
        problems.push(`source (${sc},${sr}) has no screen pixel`);
        continue;
      }
      const want = sourceOn(code, sc, sr);
      const wrong = list.filter((v) => v !== want).length;
      if (wrong > 0) problems.push(`source (${sc},${sr}) want ${want ? "on" : "off"}: ${wrong}/${list.length} screen px wrong`);
    }
  }
  return problems;
}

describe("T-GLYPH-02: U, n, 0, o at 1920 × 1080", () => {
  for (const film of [false, true]) {
    const label = film ? "film mode" : "normal mode";

    it(`${label}: mount gives the expected screen size`, () => {
      const r = renderAt1080(film);
      expect([r.cssW, r.cssH]).toEqual(film ? [1400, 1050] : [1333, 1000]);
    });

    for (const code of TARGETS) {
      const ch = String.fromCharCode(code);

      it(`${label}: every '${ch}' at normal height matches its bitmap`, () => {
        const r = renderAt1080(film);
        const row = 1;
        const cols = r.model[row]?.flatMap((cell, c) => (cell.glyph === code ? [c] : [])) ?? [];
        expect(cols.length).toBeGreaterThan(0);
        for (const c of cols) {
          const cell = r.model[row]?.[c];
          expect(cell?.height).toBe("normal");
          expect(compareCell(r, row, c, code, 1, COLOUR_MAP[cell?.fg ?? "white"])).toEqual([]);
        }
      });

      it(`${label}: every '${ch}' at double height matches its bitmap (top + bottom)`, () => {
        const r = renderAt1080(film);
        const row = 3;
        const cols = r.model[row]?.flatMap((cell, c) => (cell.glyph === code ? [c] : [])) ?? [];
        expect(cols.length).toBeGreaterThan(0);
        for (const c of cols) {
          expect(r.model[row]?.[c]?.height).toBe("double-top");
          expect(r.model[row + 1]?.[c]?.height).toBe("double-bottom");
          expect(compareCell(r, row, c, code, 2, COLOUR_MAP[r.model[row]?.[c]?.fg ?? "white"])).toEqual([]);
        }
      });
    }

    it(`${label}: neighbouring letters never touch ("UR" in EUR, "nv" in invoice)`, () => {
      const r = renderAt1080(film);
      for (const row of [1, 3]) {
        const cells = r.model[row] ?? [];
        for (const [a, b] of [[0x55, 0x52], [0x6e, 0x76]] as const) {
          const c = cells.findIndex((cell, i) => cell.glyph === a && cells[i + 1]?.glyph === b);
          expect(c).toBeGreaterThanOrEqual(0);
          // The whole gap column (source col 5) of the left letter is background on screen.
          const gapX0 = c * CELL_W + 10;
          const fg = COLOUR_MAP[cells[c]?.fg ?? "white"];
          for (let y = row * CELL_H; y < (row + 1) * CELL_H; y++) {
            for (let x = gapX0; x < gapX0 + 2; x++) expect(r.pixels[y * CANVAS_W + x]).not.toBe(fg);
          }
        }
      }
    });
  }
});
