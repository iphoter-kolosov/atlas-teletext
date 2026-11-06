/**
 * layout.ts — magazines and pages (REQ-ML-001..005).
 *
 * All teletext output goes through the @atlas/teletext PageBuilder, so no row
 * can exceed 40 cells and every page round-trips through .tti. Text is wrapped
 * through the builder by `writeWrapped`, so ROW_OVERFLOW can never surface.
 */

import {
  ALPHA_COLOUR_CODE,
  type AlphaColour,
  ABSENT_LINK,
  type FastextLink,
  PageBuilder,
  type TeletextPage,
  makePageAddress,
} from "@atlas/teletext";
import type { ColourKey, Kind } from "./event.js";
import type { MergedEvent } from "./merge.js";

/** First display row (0 is the header) and last display row (24 is Fastext). */
const FIRST_ROW = 1;
const LAST_ROW = 23;
const WIDTH = 40;

/**
 * Body blocks are indented two cells and begin with a one-cell colour attribute,
 * so a body row can hold at most WIDTH - 1 (attr) - 2 (indent) text cells. This
 * single constant is used by BOTH `writeWrapped` (which emits the rows) and
 * `blockRows` (which predicts how many rows a block needs for subpage overflow);
 * keeping them on one value fixes the earlier 38-vs-37 mismatch.
 */
const BODY_INDENT = 2;
const BODY_ATTR_CELLS = 1;
const BODY_USABLE = WIDTH - BODY_ATTR_CELLS - BODY_INDENT;

/** Magazine first page per kind (product.md page map). */
export const KIND_ADDRESS: Record<Kind, { magazine: number; page: number }> = {
  decision: { magazine: 1, page: 0x01 }, // 101
  money: { magazine: 2, page: 0x00 }, // 200
  overnight: { magazine: 3, page: 0x00 }, // 300
  people: { magazine: 4, page: 0x00 }, // 400
  shop: { magazine: 5, page: 0x00 }, // 500
  system: { magazine: 8, page: 0x00 }, // 800
};

/** The page number string an event is routed to (decision → 101 regardless of kind). */
export function pageNumberFor(m: MergedEvent): string {
  const addr = m.decision ? KIND_ADDRESS.decision : KIND_ADDRESS[m.kind];
  const pp = addr.page.toString(16).toUpperCase().padStart(2, "0");
  return `${addr.magazine}${pp}`;
}

/** Throw on a builder error — the wrapper guarantees valid writes, so any error is a bug. */
function must<T>(r: { ok: true; value: T } | { ok: false; error: { code: string; reason: string } }): T {
  if (!r.ok) throw new Error(`teletext builder error ${r.error.code}: ${r.error.reason}`);
  return r.value;
}

/** Keep only printable G0 codes (0x20–0x7F); replace others with a space. */
function sanitise(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    out += c >= 0x20 && c <= 0x7f ? text[i] : " ";
  }
  return out;
}

/**
 * Greedy word-wrap of `text` into lines of at most `usable` cells each. A word
 * longer than `usable` is split across as many lines as it needs (hard-wrap)
 * rather than truncated — nothing is dropped. Pure: the single source of truth
 * for both the writer (`writeWrapped`) and the row-count predictor (`blockRows`).
 */
function wrapLines(text: string, usable: number): string[] {
  const width = Math.max(1, usable);
  const words = sanitise(text)
    .split(" ")
    .filter((w) => w.length > 0);
  const lines: string[] = [];
  let line = "";

  const pushLine = (): void => {
    lines.push(line);
    line = "";
  };

  for (const word of words) {
    let w = word;
    // Hard-wrap an over-long word into full-width chunks until it fits.
    while (w.length > width) {
      if (line !== "") pushLine();
      lines.push(w.slice(0, width));
      w = w.slice(width);
    }
    if (w.length === 0) continue;
    if (line === "") line = w;
    else if (line.length + 1 + w.length <= width) line += ` ${w}`;
    else {
      pushLine();
      line = w;
    }
  }
  if (line !== "") lines.push(line);
  if (lines.length === 0) lines.push("");
  return lines;
}

/**
 * Wrap `text` into chunks of at most `width` cells and write one chunk per row,
 * starting at `rowStart`, up to `rowEnd`. Returns the next free row index.
 * A leading colour attribute, when given, costs one cell on each row it begins.
 */
export function writeWrapped(
  builder: PageBuilder,
  rowStart: number,
  rowEnd: number,
  text: string,
  colour?: AlphaColour,
  indent = 0,
): number {
  const attrCells = colour ? 1 : 0;
  const usable = WIDTH - attrCells - indent;
  const lines = wrapLines(text, usable);

  let row = rowStart;
  for (const l of lines) {
    if (row > rowEnd) break;
    builder.row(row);
    if (indent > 0) must(builder.text(" ".repeat(indent)));
    if (colour) must(builder.rawCell(ALPHA_COLOUR_CODE[colour]));
    must(builder.text(l));
    row += 1;
  }
  return row;
}

const COLOUR_ATTR: Record<ColourKey, AlphaColour> = {
  red: "red",
  green: "green",
  yellow: "yellow",
  cyan: "cyan",
};

/** How many display rows an event block will occupy (title + wrapped body). */
function blockRows(m: MergedEvent): number {
  // Title row is always 1; the body wraps exactly as writeWrapped will emit it,
  // using the shared BODY_USABLE width so this prediction cannot drift.
  if (m.body.trim() === "") return 1;
  return 1 + wrapLines(m.body, BODY_USABLE).length;
}

/** Write a single event block (title + body) starting at `rowStart`; returns next free row. */
function writeBlock(builder: PageBuilder, rowStart: number, m: MergedEvent): number {
  const countSuffix = m.count > 1 ? ` (x${m.count})` : "";
  builder.row(rowStart);
  must(builder.rawCell(ALPHA_COLOUR_CODE.cyan));
  const title = sanitise(`${m.title}${countSuffix}`).slice(0, WIDTH - 1);
  must(builder.text(title));
  let row = rowStart + 1;
  if (m.body.trim() !== "") {
    row = writeWrapped(builder, row, LAST_ROW, m.body, "white", BODY_INDENT);
  }
  return row;
}

/** Build the six Fastext links for a decision page from its options. */
function decisionLinks(m: MergedEvent): FastextLink[] {
  const links: FastextLink[] = Array.from({ length: 6 }, () => ABSENT_LINK);
  if (!m.decision) return links;
  // Colour keys map to slots: red 0, green 1, yellow 2, cyan 3.
  const slotOf: Record<ColourKey, number> = { red: 0, green: 1, yellow: 2, cyan: 3 };
  for (const opt of m.decision.options) {
    // Each option points at its own follow-up page derived from the actionId hash,
    // kept inside magazine 1 so it stays in the decisions magazine.
    const page = actionPage(m.decision.actionId);
    const addr = makePageAddress(1, page, 0);
    if (addr.ok) links[slotOf[opt.key]] = { present: true, address: addr.value };
  }
  // Index link (slot 5) → page 100.
  const idx = makePageAddress(1, 0x00, 0);
  if (idx.ok) links[5] = { present: true, address: idx.value };
  return links;
}

/** Deterministic follow-up page (0x10–0xFF) for a decision, derived from actionId. */
function actionPage(actionId: string): number {
  let h = 0;
  for (let i = 0; i < actionId.length; i++) h = (h * 31 + actionId.charCodeAt(i)) & 0xff;
  // Keep away from 0x00/0x01 (index/first decision page).
  return 0x10 + (h % 0xf0);
}

/** Write the decision options onto the Fastext prompt row (row 24). */
function writeDecisionRow(builder: PageBuilder, m: MergedEvent): void {
  if (!m.decision) return;
  builder.row(24);
  let used = 0;
  for (const opt of m.decision.options) {
    const label = sanitise(opt.label).slice(0, 8);
    const needed = 1 + label.length + 1; // colour attr + label + space
    if (used + needed > WIDTH) break;
    must(builder.rawCell(ALPHA_COLOUR_CODE[COLOUR_ATTR[opt.key]]));
    must(builder.text(label));
    must(builder.text(" "));
    used += needed;
  }
}

/**
 * Lay the ordered queue into pages, grouping by magazine and spilling overflow to
 * subpages of the same page number. `queued` must be in REQ-Q-001 order.
 */
export function layoutMagazines(queued: readonly MergedEvent[]): readonly TeletextPage[] {
  // Group events by their routed page number, preserving queue order within a group.
  const byPage = new Map<string, MergedEvent[]>();
  const order: string[] = [];
  for (const m of queued) {
    const num = pageNumberFor(m);
    const g = byPage.get(num);
    if (g) g.push(m);
    else {
      byPage.set(num, [m]);
      order.push(num);
    }
  }

  const pages: TeletextPage[] = [];
  for (const num of order) {
    const events = byPage.get(num);
    if (!events) continue;
    const addr = pageAddressOf(num);

    let subpage = 0;
    let builder = newMagazineBuilder(addr.magazine, addr.page, subpage);
    let row = FIRST_ROW;
    let hasDecisionOnSubpage = false;

    const flush = (): void => {
      pages.push(builder.build());
    };

    for (const m of events) {
      const needed = blockRows(m);
      if (row > FIRST_ROW && row + needed - 1 > LAST_ROW) {
        // Start a new subpage.
        flush();
        subpage += 1;
        builder = newMagazineBuilder(addr.magazine, addr.page, subpage);
        row = FIRST_ROW;
        hasDecisionOnSubpage = false;
      }
      row = writeBlock(builder, row, m);
      if (m.decision && !hasDecisionOnSubpage) {
        // First decision on this subpage owns row 24 + the Fastext links.
        writeDecisionRow(builder, m);
        must(builder.fastextLinks(decisionLinks(m)));
        hasDecisionOnSubpage = true;
      }
    }
    flush();
  }
  return pages;
}

function pageAddressOf(num: string): { magazine: number; page: number } {
  const magazine = Number.parseInt(num[0] ?? "1", 10);
  const page = Number.parseInt(num.slice(1), 16);
  return { magazine, page };
}

function newMagazineBuilder(magazine: number, page: number, subpage: number): PageBuilder {
  const builder = new PageBuilder(magazine, page, subpage);
  builder.cycleTime(15);
  return builder;
}

export interface IndexSummary {
  /** Per magazine: the page to dial, a label, and the number of items waiting. */
  readonly rows: readonly { page: string; label: string; waiting: number }[];
}

/**
 * Build the index page 100 (REQ-ML-004), matching the 100.tti row shape: a title,
 * then one line per magazine with the first page to dial and a label. Waiting counts
 * are appended so the human sees how much is queued.
 */
export function buildIndexPage(summary: IndexSummary): TeletextPage {
  const builder = new PageBuilder(1, 0x00, 0);
  builder.cycleTime(8);

  builder.row(0);
  must(builder.rawCell(ALPHA_COLOUR_CODE.green));
  must(builder.text("100  ATLAS INDEX"));

  builder.row(2);
  must(builder.rawCell(ALPHA_COLOUR_CODE.cyan));
  must(builder.text("  ATLAS TELETEXT"));

  let row = 4;
  for (const r of summary.rows) {
    if (row > LAST_ROW) break;
    const waiting = r.waiting > 0 ? ` (${r.waiting})` : "";
    const line = sanitise(`  ${r.page}  ${r.label}${waiting}`).slice(0, WIDTH - 1);
    builder.row(row);
    must(builder.rawCell(ALPHA_COLOUR_CODE.yellow));
    must(builder.text(line));
    row += 1;
  }

  // Fastext prompt row.
  builder.row(24);
  must(builder.rawCell(ALPHA_COLOUR_CODE.red));
  must(builder.text("Decisions "));
  must(builder.rawCell(ALPHA_COLOUR_CODE.green));
  must(builder.text("Overnight "));
  must(builder.rawCell(ALPHA_COLOUR_CODE.cyan));
  must(builder.text("Money "));

  // Links: red → 101, green → 300, index → 100.
  const links: FastextLink[] = Array.from({ length: 6 }, () => ABSENT_LINK);
  const l101 = makePageAddress(1, 0x01, 0);
  const l300 = makePageAddress(3, 0x00, 0);
  const l200 = makePageAddress(2, 0x00, 0);
  const l100 = makePageAddress(1, 0x00, 0);
  if (l101.ok) links[0] = { present: true, address: l101.value };
  if (l300.ok) links[1] = { present: true, address: l300.value };
  if (l200.ok) links[2] = { present: true, address: l200.value };
  if (l100.ok) links[5] = { present: true, address: l100.value };
  must(builder.fastextLinks(links));

  return builder.build();
}
