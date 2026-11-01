/**
 * Property T-RENDER-01:
 * For any TeletextPage, paint() only accesses model[0..24][0..39].
 * Implemented by wrapping the model in a Proxy that records out-of-bounds accesses.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type CellDisplay,
  type TeletextPage,
  ABSENT_LINK,
  computeScreenModel,
  makePageAddress,
} from "@atlas/teletext";
import { CanvasRenderer } from "./canvas-renderer.js";

// ---------------------------------------------------------------------------
// Arbitrary TeletextPage generator
// ---------------------------------------------------------------------------

const cellArb = fc.integer({ min: 0x00, max: 0x7f });
const rowArb = fc
  .array(cellArb, { minLength: 40, maxLength: 40 })
  .map((cells) => ({ cells, isDoubleHeightShadow: false }));

const pageArb: fc.Arbitrary<TeletextPage> = fc
  .array(rowArb, { minLength: 25, maxLength: 25 })
  .map((rows) => {
    const addrResult = makePageAddress(1, 0, 0);
    if (!addrResult.ok) throw new Error("bad address");
    return {
      address: addrResult.value,
      rows,
      fastextLinks: Array.from({ length: 6 }, () => ABSENT_LINK),
      cycleTime: 8,
      pageStatus: 0x8000,
      subcode: 0,
      region: 0,
    } satisfies TeletextPage;
  });

// ---------------------------------------------------------------------------
// Guarded model proxy
// ---------------------------------------------------------------------------

interface BoundsViolation {
  row: number;
  col: number;
}

type CellGrid = readonly (readonly CellDisplay[])[];

function makeGuardedModel(model: CellGrid, violations: BoundsViolation[]): CellGrid {
  return new Proxy(model, {
    get(target, prop) {
      if (typeof prop === "string" && /^\d+$/.test(prop)) {
        const r = Number(prop);
        if (r < 0 || r > 24) {
          violations.push({ row: r, col: -1 });
          return undefined;
        }
        const row = target[r];
        if (!row) return row;
        return new Proxy(row, {
          get(rowTarget, colProp) {
            if (typeof colProp === "string" && /^\d+$/.test(colProp)) {
              const c = Number(colProp);
              if (c < 0 || c > 39) {
                violations.push({ row: r, col: c });
                return undefined;
              }
            }
            return (rowTarget as unknown as Record<string | symbol, unknown>)[colProp];
          },
        });
      }
      return (target as unknown as Record<string | symbol, unknown>)[prop];
    },
  });
}

// ---------------------------------------------------------------------------
// Mock canvas context
// ---------------------------------------------------------------------------

function mockCtx(): CanvasRenderingContext2D {
  return {
    fillStyle: "",
    fillRect: () => {},
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  } as unknown as CanvasRenderingContext2D;
}

// ---------------------------------------------------------------------------
// Property test
// ---------------------------------------------------------------------------

describe("T-RENDER-01: paint() never accesses out-of-bounds cells", () => {
  it("for all generated pages, paint stays within [0..24][0..39]", () => {
    fc.assert(
      fc.property(pageArb, fc.boolean(), fc.boolean(), (page, reveal, flashPhase) => {
        const model = computeScreenModel(page);
        const violations: BoundsViolation[] = [];
        const guarded = makeGuardedModel(model, violations);

        const renderer = new CanvasRenderer();
        const canvas = {
          width: 0,
          height: 0,
          style: { width: "", height: "", imageRendering: "" },
          getContext: () => mockCtx(),
        } as unknown as HTMLCanvasElement;
        renderer.mount(canvas, 480, 500);
        renderer.paint(guarded, reveal, flashPhase);

        expect(violations).toHaveLength(0);
      }),
      { numRuns: 200 }
    );
  });
});
