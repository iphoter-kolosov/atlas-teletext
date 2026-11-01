/**
 * Property T-FASTEXT-01 stub (expanded in Task 15).
 *
 * For any TeletextPage and key index 0–3:
 * - If fastextLinks[k].present === false → no navigation target
 * - If fastextLinks[k].present === true → target matches fastextLinks[k].address
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  ABSENT_LINK,
  type FastextLink,
  type TeletextPage,
  formatPageAddress,
  makePageAddress,
  makeEmptyRow,
} from "@atlas/teletext";

/** Compute the navigation target for a Fastext key press, or null if absent. */
function fastextTarget(page: TeletextPage, keyIndex: 0 | 1 | 2 | 3): string | null {
  const link: FastextLink | undefined = page.fastextLinks[keyIndex];
  if (!link || !link.present) return null;
  return formatPageAddress(link.address);
}

/** Build a minimal TeletextPage with controlled Fastext links. */
function makeTestPage(links: readonly FastextLink[]): TeletextPage {
  const addrResult = makePageAddress(1, 0, 0);
  if (!addrResult.ok) throw new Error("bad address");
  const rows = Array.from({ length: 25 }, () => makeEmptyRow());
  const allLinks: FastextLink[] = [
    links[0] ?? ABSENT_LINK,
    links[1] ?? ABSENT_LINK,
    links[2] ?? ABSENT_LINK,
    links[3] ?? ABSENT_LINK,
    ABSENT_LINK,
    ABSENT_LINK,
  ];
  return {
    address: addrResult.value,
    rows,
    fastextLinks: allLinks,
    cycleTime: 8,
    pageStatus: 0x8000,
    subcode: 0,
    region: 0,
  };
}

const magazineArb = fc.integer({ min: 1, max: 8 }) as fc.Arbitrary<1|2|3|4|5|6|7|8>;
const pageNumArb = fc.integer({ min: 0, max: 0xff });

const presentLinkArb: fc.Arbitrary<FastextLink> = fc
  .record({ magazine: magazineArb, page: pageNumArb })
  .chain(({ magazine, page }) => {
    // Exclude 8FF (null-link sentinel)
    if (magazine === 8 && page === 0xff) {
      return fc.constant<FastextLink>(ABSENT_LINK);
    }
    const addrResult = makePageAddress(magazine, page, 0);
    if (!addrResult.ok) return fc.constant<FastextLink>(ABSENT_LINK);
    return fc.constant<FastextLink>({ present: true, address: addrResult.value });
  });

const fastextLinkArb: fc.Arbitrary<FastextLink> = fc.oneof(
  fc.constant<FastextLink>(ABSENT_LINK),
  presentLinkArb
);

describe("T-FASTEXT-01: Fastext key navigation invariant (stub)", () => {
  it("absent link produces no navigation target", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 3 }) as fc.Arbitrary<0 | 1 | 2 | 3>,
        (keyIndex) => {
          const links: FastextLink[] = [ABSENT_LINK, ABSENT_LINK, ABSENT_LINK, ABSENT_LINK];
          const page = makeTestPage(links);
          expect(fastextTarget(page, keyIndex)).toBeNull();
        }
      ),
      { numRuns: 100 }
    );
  });

  it("present link produces target matching fastextLinks address", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 3 }) as fc.Arbitrary<0 | 1 | 2 | 3>,
        fc.array(fastextLinkArb, { minLength: 4, maxLength: 4 }),
        (keyIndex, links) => {
          const page = makeTestPage(links as FastextLink[]);
          const target = fastextTarget(page, keyIndex);
          const link = page.fastextLinks[keyIndex];

          if (!link || !link.present) {
            expect(target).toBeNull();
          } else {
            expect(target).toBe(formatPageAddress(link.address));
          }
        }
      ),
      { numRuns: 200 }
    );
  });
});
