/**
 * T-RENDER-02: Pixel probe test.
 *
 * Since jsdom does not implement canvas pixel read-back (getImageData always
 * returns zeros), this test verifies the contract via the mock ctx approach:
 * we record every fillRect call and check that the colour used for the cell
 * at a known position matches the `fg` or `bg` of the expected CellDisplay.
 *
 * For the real pixel check (Task 14 / Playwright), a browser is required.
 */
import { describe, expect, it } from "vitest";
import {
  type CellDisplay,
  computeScreenModel,
  decodeTti,
} from "@atlas/teletext";
import { COLOUR_MAP } from "./colours.js";
import { CanvasRenderer } from "./canvas-renderer.js";

// ---------------------------------------------------------------------------
// Build a minimal page inline (avoid filesystem reads in tests)
// ---------------------------------------------------------------------------

const FIXTURE_TTI = `PN,10000
SC,0000
PS,8000
RE,0
CT,8,T
OL,0, ATLAS
OL,1,\u001BGHello World
`;

// ---------------------------------------------------------------------------
// Mock canvas that records fillRect calls
// ---------------------------------------------------------------------------

interface FillCall {
  style: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function makeMockCanvas(): { canvas: HTMLCanvasElement; calls: FillCall[] } {
  const calls: FillCall[] = [];
  let currentStyle = "";

  const ctx: CanvasRenderingContext2D = {
    get fillStyle() { return currentStyle; },
    set fillStyle(s: string) { currentStyle = s; },
    fillRect(x: number, y: number, w: number, h: number) {
      calls.push({ style: currentStyle, x, y, w, h });
    },
  } as unknown as CanvasRenderingContext2D;

  const canvas: HTMLCanvasElement = {
    width: 0,
    height: 0,
    style: { width: "", height: "", imageRendering: "" },
    getContext: (_id: string) => ctx,
  } as unknown as HTMLCanvasElement;

  return { canvas, calls };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("T-RENDER-02: canvas renderer pixel probe", () => {
  it("background fills row 0 col 0 with the expected bg colour", () => {
    const result = decodeTti(FIXTURE_TTI);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const pages = result.value;
    const page = pages[0];
    expect(page).toBeDefined();
    if (!page) return;

    const model = computeScreenModel(page);
    const cell: CellDisplay | undefined = model[1]?.[0];
    expect(cell).toBeDefined();
    if (!cell) return;

    const { canvas, calls } = makeMockCanvas();
    const renderer = new CanvasRenderer();
    renderer.mount(canvas, 480, 500);
    renderer.paint(model, false, true);

    // The very first rect for row 1, col 0 should be the background fill.
    // Row 1 starts at canvas Y = 20 (1 * CELL_H), col 0 at X = 0.
    const bgCalls = calls.filter((c) => c.y === 20 && c.x === 0);
    expect(bgCalls.length).toBeGreaterThan(0);

    const expectedBg = COLOUR_MAP[cell.bg];
    const firstBg = bgCalls[0];
    expect(firstBg?.style).toBe(expectedBg);
  });

  it("computeScale returns 1 when viewport equals native size", () => {
    const renderer = new CanvasRenderer();
    expect(renderer.computeScale(480, 500)).toBe(1);
  });

  it("computeScale returns 2 when viewport is twice native", () => {
    const renderer = new CanvasRenderer();
    expect(renderer.computeScale(960, 1000)).toBe(2);
  });

  it("computeScale returns fractional for small viewport", () => {
    const renderer = new CanvasRenderer();
    const scale = renderer.computeScale(240, 250);
    expect(scale).toBeCloseTo(0.5, 1);
  });

  it("computeScale uses the smaller dimension as the constraint", () => {
    const renderer = new CanvasRenderer();
    // Wide but short — constrained by height
    expect(renderer.computeScale(1920, 500)).toBe(1);
  });
});
