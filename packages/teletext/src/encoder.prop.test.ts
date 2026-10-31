/**
 * Property tests for encoder + decoder round-trip (task T-DEC-PROP-01).
 *
 * Property P2: for all pages produced by the builder arbitrary,
 *   decodeTti(encodeTti(page))[0] deep-equals the original page.
 *
 * Property P3: for all OL lines produced by the encoder,
 *   no raw byte < 0x20 other than 0x1B (ESC) in a valid ESC pair.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decodeTti } from "./decoder.js";
import { encodeTti } from "./encoder.js";
import { applyOps, builderOpArb } from "./test-support/arbitraries.js";

describe("Encoder/Decoder property tests", () => {
  it("P2: encode → decode round-trip produces equal page", () => {
    fc.assert(
      fc.property(
        fc.array(builderOpArb, { minLength: 0, maxLength: 30 }),
        (ops) => {
          const page = applyOps(ops).build();
          const tti = encodeTti(page);
          const decodeResult = decodeTti(tti);

          expect(decodeResult.ok).toBe(true);
          if (!decodeResult.ok) return;

          const decoded = decodeResult.value[0];
          expect(decoded).toBeDefined();
          if (!decoded) return;

          // Address
          expect(decoded.address.magazine).toBe(page.address.magazine);
          expect(decoded.address.page).toBe(page.address.page);
          expect(decoded.address.subpage).toBe(page.address.subpage);

          // Metadata
          expect(decoded.cycleTime).toBe(page.cycleTime);
          expect(decoded.pageStatus).toBe(page.pageStatus);
          expect(decoded.subcode).toBe(page.subcode);
          expect(decoded.region).toBe(page.region);

          // Rows 0–24: cells and shadow flag must round-trip exactly
          expect(decoded.rows.length).toBeGreaterThanOrEqual(25);
          for (let r = 0; r <= 24; r++) {
            const origRow = page.rows[r];
            const decRow = decoded.rows[r];
            expect(origRow?.cells).toEqual(decRow?.cells);
            expect(origRow?.isDoubleHeightShadow).toBe(decRow?.isDoubleHeightShadow);
          }

          // Fastext links
          for (let i = 0; i < 6; i++) {
            const origLink = page.fastextLinks[i];
            const decLink = decoded.fastextLinks[i];
            expect(origLink?.present).toBe(decLink?.present);
            if (origLink?.present && decLink?.present) {
              expect(origLink.address.magazine).toBe(decLink.address.magazine);
              expect(origLink.address.page).toBe(decLink.address.page);
            }
          }
        }
      )
    );
  });

  it("P3: no raw byte < 0x20 except 0x1B in valid ESC pair in OL lines", () => {
    fc.assert(
      fc.property(
        fc.array(builderOpArb, { minLength: 0, maxLength: 30 }),
        (ops) => {
          const page = applyOps(ops).build();
          const tti = encodeTti(page);
          const lines = tti.split("\n");

          for (const line of lines) {
            if (!line.startsWith("OL,")) continue;
            const commaIdx = line.indexOf(",", 3);
            if (commaIdx === -1) continue;
            const rowText = line.slice(commaIdx + 1);

            for (let i = 0; i < rowText.length; i++) {
              const b = rowText.charCodeAt(i);
              if (b < 0x20) {
                // Must be ESC and must be followed by a valid paired byte
                expect(b).toBe(0x1b);
                expect(i + 1).toBeLessThan(rowText.length);
                const next = rowText.charCodeAt(i + 1);
                expect(next).toBeGreaterThanOrEqual(0x40);
                expect(next).toBeLessThanOrEqual(0x5f);
                i += 1; // skip the paired byte
              }
            }
          }
        }
      )
    );
  });
});
