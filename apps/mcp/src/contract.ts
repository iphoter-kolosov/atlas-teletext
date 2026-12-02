/**
 * contract.ts — schema + Level 1 teletext validation with self-correcting errors.
 *
 * Two stages:
 *   1. Schema (zod): field presence/types → SCHEMA_INVALID with the field path.
 *   2. Build through @atlas/teletext PageBuilder; the row is flattened to cell
 *      codes first so ROW_OVERFLOW reports exactly how many cells over, and
 *      CHAR_NOT_G0 reports the exact column. Address/magazine/link errors pass the
 *      teletext reason code through unchanged (REQ-CON-004).
 *
 * The same validator backs both publish_page and the HTTP path, so agents and the
 * TV see identical rules.
 */

import {
  ALPHA_COLOUR_CODE,
  ATTR,
  type AlphaColour,
  MOSAIC_COLOUR_CODE,
  type MosaicColour,
  PageBuilder,
  type TeletextPage,
} from "@atlas/teletext";
import { z } from "zod";
import { type ContractError, type Result, fail, ok } from "./errors.js";

/** A cell op in a row: a run of G0 text, or a single named attribute cell. */
const attrNames = [
  "alphaRed",
  "alphaGreen",
  "alphaYellow",
  "alphaBlue",
  "alphaMagenta",
  "alphaCyan",
  "alphaWhite",
  "mosaicRed",
  "mosaicGreen",
  "mosaicYellow",
  "mosaicBlue",
  "mosaicMagenta",
  "mosaicCyan",
  "mosaicWhite",
  "flash",
  "steady",
  "conceal",
  "doubleHeight",
  "normalHeight",
  "blackBackground",
  "newBackground",
  // live-show REQ-LIVE-024: the Atlas portrait needs hold/release (0x1E, 0x1F).
  "holdMosaics",
  "releaseMosaics",
] as const;
type AttrName = (typeof attrNames)[number];

const ALPHA_BY_NAME: Partial<Record<AttrName, AlphaColour>> = {
  alphaRed: "red",
  alphaGreen: "green",
  alphaYellow: "yellow",
  alphaBlue: "blue",
  alphaMagenta: "magenta",
  alphaCyan: "cyan",
  alphaWhite: "white",
};
const MOSAIC_BY_NAME: Partial<Record<AttrName, MosaicColour>> = {
  mosaicRed: "red",
  mosaicGreen: "green",
  mosaicYellow: "yellow",
  mosaicBlue: "blue",
  mosaicMagenta: "magenta",
  mosaicCyan: "cyan",
  mosaicWhite: "white",
};
const SIMPLE_ATTR: Partial<Record<AttrName, number>> = {
  flash: ATTR.FLASH,
  steady: ATTR.STEADY,
  conceal: ATTR.CONCEAL,
  doubleHeight: ATTR.DOUBLE_HEIGHT,
  normalHeight: ATTR.NORMAL_HEIGHT,
  blackBackground: ATTR.BLACK_BACKGROUND,
  newBackground: ATTR.NEW_BACKGROUND,
  holdMosaics: ATTR.HOLD_MOSAICS,
  releaseMosaics: ATTR.RELEASE_MOSAICS,
};

const cellOp = z.union([z.string(), z.object({ attr: z.enum(attrNames) })]);

const fastextLink = z.union([
  z.object({ present: z.literal(false) }),
  z.object({
    present: z.literal(true),
    address: z.object({
      magazine: z.number(),
      page: z.number(),
      subpage: z.number().optional(),
    }),
  }),
]);

export const pageInputSchema = z.object({
  num: z.string().regex(/^[1-8][0-9A-Fa-f]{2}$/, "num must be a 3-char page like '200'"),
  subpage: z.number().int().min(0).max(99).optional(),
  rows: z.array(z.object({ row: z.number().int().min(0).max(24), cells: z.array(cellOp) })),
  fastextLinks: z.array(fastextLink).length(6).optional(),
  cycleTime: z.number().optional(),
});

export type PageInput = z.infer<typeof pageInputSchema>;

/** Map a 3-char page string to magazine + page number. */
function parseNum(num: string): { magazine: number; page: number } {
  return { magazine: Number.parseInt(num[0] ?? "1", 10), page: Number.parseInt(num.slice(1), 16) };
}

/** G0 printable range used by the TV. */
function isG0(code: number): boolean {
  return code >= 0x20 && code <= 0x7f;
}

function attrCode(name: AttrName): number {
  const alpha = ALPHA_BY_NAME[name];
  if (alpha) return ALPHA_COLOUR_CODE[alpha];
  const mosaic = MOSAIC_BY_NAME[name];
  if (mosaic) return MOSAIC_COLOUR_CODE[mosaic];
  const simple = SIMPLE_ATTR[name];
  if (simple !== undefined) return simple;
  // Unreachable: zod enum guarantees name ∈ attrNames.
  return 0x20;
}

/**
 * Validate a page input end to end. On success returns the built page.
 */
export function validatePageInput(input: unknown): Result<{ page: TeletextPage; num: string }> {
  // Stage 1: schema.
  const parsed = pageInputSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue ? issue.path.join(".") : "(root)";
    return fail({
      code: "SCHEMA_INVALID",
      reason: issue ? issue.message : "invalid page input",
      field,
    });
  }
  const data = parsed.data;

  // Stage 2: build through the PageBuilder.
  const { magazine, page } = parseNum(data.num);
  const subpage = data.subpage ?? 0;
  let builder: PageBuilder;
  try {
    builder = new PageBuilder(magazine, page, subpage);
  } catch (_e) {
    // Only reachable if the schema regex somehow lets an out-of-range address through.
    return fail({ code: "INVALID_PAGE", reason: `invalid address for ${data.num}` });
  }
  if (data.cycleTime !== undefined) builder.cycleTime(data.cycleTime);

  for (const rowInput of data.rows) {
    builder.row(rowInput.row);
    // Flatten the row's ops into cell codes so we can report the exact column of a
    // non-G0 character and the true overflow count.
    const codes: number[] = [];
    for (const op of rowInput.cells) {
      if (typeof op === "string") {
        for (let i = 0; i < op.length; i++) {
          const code = op.charCodeAt(i);
          if (!isG0(code)) {
            return fail({
              code: "CHAR_NOT_G0",
              reason: `character '${op[i]}' (code ${code}) at row ${rowInput.row} col ${codes.length} is not in the G0 set`,
              row: rowInput.row,
              col: codes.length,
              char: op[i],
            });
          }
          codes.push(code);
        }
      } else {
        codes.push(attrCode(op.attr));
      }
    }
    if (codes.length > 40) {
      return fail({
        code: "ROW_OVERFLOW",
        reason: `row ${rowInput.row} has ${codes.length} cells; ${codes.length - 40} over the 40-cell limit`,
        row: rowInput.row,
        over: codes.length - 40,
      });
    }
    for (const code of codes) {
      const r = builder.rawCell(code);
      if (!r.ok) {
        return fail({
          code: r.error.code as ContractError["code"],
          reason: r.error.reason,
          row: rowInput.row,
        });
      }
    }
  }

  // Fastext links.
  if (data.fastextLinks) {
    const r = builder.fastextLinks(data.fastextLinks);
    if (!r.ok) {
      return fail({ code: r.error.code as ContractError["code"], reason: r.error.reason });
    }
  }

  return ok({ page: builder.build(), num: data.num });
}
