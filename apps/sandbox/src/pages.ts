/**
 * pages.ts — the sandbox pages 300, 301, 302, built with the shared PageBuilder.
 *
 * Every row is ≤ 40 cells and G0-only: text is sanitised (0x20–0x7F) and sliced to
 * 39 cells after a one-cell colour attribute, so no control code or non-G0 glyph
 * can reach a cell (REQ-SB-014). Row 0 is the header; rows 1–23 the body; row 24
 * the Fastext prompt. Pages are pure functions of their inputs (REQ-SB-006).
 */

import {
  ABSENT_LINK,
  ALPHA_COLOUR_CODE,
  type FastextLink,
  PageBuilder,
  type TeletextPage,
  makePageAddress,
} from "@atlas/teletext";
import type { RealWeek, ReplayScript } from "./script.js";

const WIDTH = 40;
const LAST_ROW = 23;
/** Top and middle sextants lit (0x20 | 0x0F): a bar cell with a gap under it, so rows stay apart. */
const BAR_MOSAIC = 0x2f;

/** Throw on a builder error — the wrappers guarantee valid writes, so any error is a bug. */
function must<T>(
  r: { ok: true; value: T } | { ok: false; error: { code: string; reason: string } },
): T {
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

/** Write a coloured label line at `row`, sliced to fit after the one-cell attribute. */
function line(
  builder: PageBuilder,
  row: number,
  colour: keyof typeof ALPHA_COLOUR_CODE,
  text: string,
): void {
  builder.row(row);
  must(builder.rawCell(ALPHA_COLOUR_CODE[colour]));
  must(builder.text(sanitise(text).slice(0, WIDTH - 1)));
}

/** Greedy word-wrap into lines of at most `usable` cells; nothing dropped. */
function wrap(text: string, usable: number): string[] {
  const width = Math.max(1, usable);
  const words = sanitise(text)
    .split(" ")
    .filter((w) => w.length > 0);
  const lines: string[] = [];
  let cur = "";
  for (const word of words) {
    let w = word;
    while (w.length > width) {
      if (cur !== "") {
        lines.push(cur);
        cur = "";
      }
      lines.push(w.slice(0, width));
      w = w.slice(width);
    }
    if (cur === "") cur = w;
    else if (cur.length + 1 + w.length <= width) cur += ` ${w}`;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur !== "") lines.push(cur);
  return lines;
}

/** Index link (slot 5) → page 100, so every sandbox page can get home. */
function indexLinks(): FastextLink[] {
  const links: FastextLink[] = Array.from({ length: 6 }, () => ABSENT_LINK);
  const l100 = makePageAddress(1, 0x00, 0);
  if (l100.ok) links[5] = { present: true, address: l100.value };
  return links;
}

/** The two-hour group a scripted event falls into (0..11). */
const GROUP_SPAN_HOURS = 2;
const GROUP_COUNT = 24 / GROUP_SPAN_HOURS; // 12 groups of two hours cover the whole day

/**
 * Count the scripted events into 12 two-hour groups. The group index is derived
 * from `receivedAt - dayStart` (never a clock). Events outside 00:00–24:00 are
 * clamped into the nearest group so the histogram total always equals the number
 * of events (REQ-SB-011): nothing falls off the page.
 */
export function eventsPerTwoHourGroup(script: ReplayScript): number[] {
  const groups = new Array<number>(GROUP_COUNT).fill(0);
  for (const e of script.events) {
    const ms = e.receivedAt - script.dayStart;
    const hour = Math.floor(ms / 3_600_000);
    let g = Math.floor(hour / GROUP_SPAN_HOURS);
    if (g < 0) g = 0;
    if (g >= GROUP_COUNT) g = GROUP_COUNT - 1;
    groups[g] = (groups[g] ?? 0) + 1;
  }
  return groups;
}

/**
 * Page 300 — "A day in the sandbox" (REQ-SB-011): a histogram of the scripted day
 * in 12 two-hour groups, so all of a 24-hour day fits on the 23 body rows and the
 * bars sum to the event count. The group is derived from `receivedAt - dayStart`
 * (never a clock).
 */
export function buildDayPage(script: ReplayScript): TeletextPage {
  const builder = new PageBuilder(3, 0x00, 0); // 300
  builder.cycleTime(20);

  builder.row(0);
  must(builder.rawCell(ALPHA_COLOUR_CODE.green));
  must(builder.text("300  A DAY IN THE SANDBOX"));

  line(builder, 2, "cyan", "  Events per 2 hours (scripted day)");

  const groups = eventsPerTwoHourGroup(script);
  const maxCount = Math.max(1, ...groups);
  // Row layout: alpha colour (1) + "HH-HH nn " (9) + mosaic colour (1) + bar. In alpha
  // mode "#" is the UK G0 pound sign, so the bar must be drawn as solid mosaics instead.
  const LABEL_CELLS = 9;
  const barMax = WIDTH - 1 - LABEL_CELLS - 1;

  let row = 4;
  for (let g = 0; g < GROUP_COUNT && row <= LAST_ROW; g++) {
    const count = groups[g] ?? 0;
    const startHour = g * GROUP_SPAN_HOURS;
    const endHour = startHour + GROUP_SPAN_HOURS;
    const hh = startHour.toString().padStart(2, "0");
    const ee = endHour.toString().padStart(2, "0");
    const nn = count.toString().padStart(2, " ");
    const barCells = count === 0 ? 0 : Math.max(1, Math.round((count / maxCount) * barMax));
    line(builder, row, "yellow", `${hh}-${ee} ${nn} `);
    if (barCells > 0) {
      must(builder.mosaicColour("yellow"));
      for (let i = 0; i < barCells; i++) must(builder.mosaic(BAR_MOSAIC));
    }
    row += 1;
  }

  must(builder.fastextLinks(indexLinks()));
  return builder.build();
}

/**
 * Page 301 — "Before / after" (REQ-SB-012): the before count, the after count, and
 * how many waited for the page. The three add up: before = after + waited, where
 * `waited` is every accepted event that did NOT interrupt. There is no separate
 * "held back" line — a held-back event is simply one that waited.
 */
export function buildBeforeAfterPage(
  before: number,
  after: number,
  waited: number,
): TeletextPage {
  const builder = new PageBuilder(3, 0x01, 0); // 301
  builder.cycleTime(20);

  builder.row(0);
  must(builder.rawCell(ALPHA_COLOUR_CODE.green));
  must(builder.text("301  BEFORE / AFTER"));

  line(builder, 2, "cyan", "  The scripted day, budget off vs on");
  line(builder, 4, "white", `  Before (every ask):   ${before}`);
  line(builder, 5, "white", `  After  (broke through): ${after}`);
  line(builder, 6, "white", `  Waited for the page:   ${waited}`);
  line(builder, 7, "green", "  Before = After + Waited");

  const saved = Math.max(0, before - after);
  line(builder, 9, "green", `  The budget kept ${saved} asks off`);
  line(builder, 10, "green", "  your phone.");

  must(builder.fastextLinks(indexLinks()));
  return builder.build();
}

/**
 * Page 302 — "Real week" (REQ-SB-013): the per-day totals from the real fixture,
 * labelled as real totals of agents asking the owner, with NO claim that the
 * editor ran on them.
 */
export function buildRealWeekPage(week: RealWeek): TeletextPage {
  const builder = new PageBuilder(3, 0x02, 0); // 302
  builder.cycleTime(20);

  builder.row(0);
  must(builder.rawCell(ALPHA_COLOUR_CODE.green));
  must(builder.text("302  REAL WEEK"));

  line(builder, 2, "cyan", "  Real totals: agents asking the owner");
  line(builder, 3, "cyan", "  (not editor output)");

  let row = 5;
  for (const d of week.days) {
    if (row > LAST_ROW) break;
    // "MM-DD" from a YYYY-MM-DD day string (sanitised; fall back to the raw day).
    const mmdd = /^\d{4}-(\d{2})-(\d{2})$/.exec(d.day);
    const label = mmdd ? `${mmdd[1]}-${mmdd[2]}` : sanitise(d.day).slice(0, 5);
    line(
      builder,
      row,
      "yellow",
      `  ${label}  sig=${d.signatureRequests}  hand=${d.humanHandCalls}`,
    );
    row += 1;
  }

  // Provenance: show the source line, wrapped, if space remains.
  if (row < LAST_ROW) {
    row += 1;
    for (const w of wrap(week.source, WIDTH - 3)) {
      if (row > LAST_ROW) break;
      line(builder, row, "white", `  ${w}`);
      row += 1;
    }
  }

  must(builder.fastextLinks(indexLinks()));
  return builder.build();
}
