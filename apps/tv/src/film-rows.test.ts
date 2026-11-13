/**
 * T-FILM-02 (tv-ui REQ-FILM-006, REQ-TEST-008): in film mode at 1920 × 1080 and
 * 1366 × 768 the first and the last row are fully inside the screen box, and the box
 * is fully inside the window.
 *
 * Defect from the 1920 × 1080 recording: the tops of "101 DECISIONS" and of the clock
 * (row 0) touched or were cut by the window edge.
 *
 * The browser's `image-rendering: pixelated` upscale is MODELLED (nearest neighbour:
 * screen pixel Y shows canvas pixel floor((Y + 0.5) · 500 / cssH)); jsdom has no real
 * canvas and no layout, so this is the closest check possible without a browser.
 * "Rows" are the 25 teletext rows 0…24 (header … Fastext prompt).
 */
import { computeScreenModel, decodeTti } from "@atlas/teletext";
import { describe, expect, it } from "vitest";
import { FILM_MIN_INSET, filmScreenSize } from "./film.js";
import { CANVAS_H, CANVAS_W, CELL_H, CanvasRenderer } from "./renderer/canvas-renderer.js";
import { COLOUR_MAP } from "./renderer/colours.js";

const WINDOWS = [
  [1920, 1080],
  [1366, 768],
] as const;

// Row 0: white header text. Row 24: white text on the Fastext prompt row.
const PAGE_TTI = "PN,10100\nPS,8000\nCT,8,T\nOL,0,\u001BG101 DECISIONS\nOL,24,\u001BGSign  Later  Skip\n";

function px(v: string): number {
  const m = /^(\d+)px$/.exec(v);
  if (!m?.[1]) throw new Error(`not a px size: "${v}"`);
  return Number(m[1]);
}

/** Render the page through CanvasRenderer.mount/paint in film mode into a pixel buffer. */
function renderFilm(vw: number, vh: number): { pixels: string[]; cssW: number; cssH: number } {
  const decoded = decodeTti(PAGE_TTI);
  if (!decoded.ok) throw new Error(decoded.error.reason);
  const page = decoded.value[0];
  if (!page) throw new Error("no page");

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
      // Every draw call stays inside the canvas: nothing is painted above row 0 or below row 24.
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(CANVAS_W);
      expect(y + h).toBeLessThanOrEqual(CANVAS_H);
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) pixels[yy * CANVAS_W + xx] = style;
    },
  } as unknown as CanvasRenderingContext2D;
  const canvas = {
    width: 0,
    height: 0,
    style: { width: "", height: "", imageRendering: "" },
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;

  const renderer = new CanvasRenderer();
  renderer.mount(canvas, vw, vh, { film: true });
  renderer.paint(computeScreenModel(page), false, true);
  return { pixels, cssW: px(canvas.style.width), cssH: px(canvas.style.height) };
}

/** Canvas row shown by screen pixel row Y (nearest neighbour, pixel-centre rule). */
function canvasYOf(Y: number, cssH: number): number {
  return Math.floor(((Y + 0.5) * CANVAS_H) / cssH);
}

describe("T-FILM-02: film mode, first and last rows fully inside", () => {
  for (const [vw, vh] of WINDOWS) {
    describe(`${vw} × ${vh}`, () => {
      const size = filmScreenSize(vw, vh);

      it("mount sets the CSS size filmScreenSize computed", () => {
        const r = renderFilm(vw, vh);
        expect([r.cssW, r.cssH]).toEqual([size.cssW, size.cssH]);
      });

      it("the screen box is fully inside the window, with the inset above row 0 and below row 24", () => {
        expect(size.offsetX).toBeGreaterThanOrEqual(0);
        expect(size.offsetX + size.cssW).toBeLessThanOrEqual(vw);
        expect(size.offsetY).toBeGreaterThanOrEqual(FILM_MIN_INSET);
        expect(size.offsetY + size.cssH).toBeLessThanOrEqual(vh - FILM_MIN_INSET);
      });

      it("the first screen pixel row shows canvas row 0 and the last shows canvas row 24 (to its last pixel)", () => {
        const first = canvasYOf(0, size.cssH);
        const last = canvasYOf(size.cssH - 1, size.cssH);
        expect(Math.floor(first / CELL_H)).toBe(0);
        expect(first).toBe(0);
        expect(Math.floor(last / CELL_H)).toBe(24);
        expect(last).toBe(CANVAS_H - 1);
      });

      it("each of the 25 rows owns exactly cellH whole screen pixel rows, starting at row·cellH", () => {
        const owned = new Array<number>(25).fill(0);
        const firstY = new Array<number>(25).fill(-1);
        for (let Y = 0; Y < size.cssH; Y++) {
          const row = Math.floor(canvasYOf(Y, size.cssH) / CELL_H);
          owned[row] = (owned[row] ?? 0) + 1;
          if (firstY[row] === -1) firstY[row] = Y;
        }
        expect(owned).toEqual(new Array<number>(25).fill(size.cellH));
        expect(firstY).toEqual(Array.from({ length: 25 }, (_, r) => r * size.cellH));
      });

      it("the canvas paints rows 0 and 24 over their full height and width", () => {
        const { pixels } = renderFilm(vw, vh);
        const painted = (y0: number, y1: number): number => {
          let n = 0;
          for (let y = y0; y < y1; y++) for (let x = 0; x < CANVAS_W; x++) if (pixels[y * CANVAS_W + x] !== "") n++;
          return n;
        };
        expect(painted(0, CELL_H)).toBe(CANVAS_W * CELL_H);
        expect(painted(24 * CELL_H, 25 * CELL_H)).toBe(CANVAS_W * CELL_H);
        expect(painted(0, CANVAS_H)).toBe(CANVAS_W * CANVAS_H);
      });

      it("the top of the header text is at least FILM_MIN_INSET below the window edge", () => {
        const { pixels } = renderFilm(vw, vh);
        const white = COLOUR_MAP.white;
        let topCanvasY = -1;
        for (let y = 0; y < CELL_H && topCanvasY === -1; y++) {
          for (let x = 0; x < CANVAS_W; x++) {
            if (pixels[y * CANVAS_W + x] === white) {
              topCanvasY = y;
              break;
            }
          }
        }
        expect(topCanvasY).toBeGreaterThanOrEqual(0); // the header text is drawn
        let topScreenY = 0;
        while (canvasYOf(topScreenY, size.cssH) < topCanvasY) topScreenY++;
        expect(size.offsetY + topScreenY).toBeGreaterThanOrEqual(FILM_MIN_INSET);
      });
    });
  }
});
