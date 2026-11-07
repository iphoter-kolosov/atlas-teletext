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

/**
 * Page 300 — "A day in the sandbox" (REQ-SB-011): a per-hour histogram of the
 * scripted day. The hour is derived from `receivedAt - dayStart` (never a clock).
 */
export function buildDayPage(script: ReplayScript): TeletextPage {
  const builder = new PageBuilder(3, 0x00, 0); // 300
  builder.cycleTime(20);

  builder.row(0);
  must(builder.rawCell(ALPHA_COLOUR_CODE.green));
  must(builder.text("300  A DAY IN THE SANDBOX"));

  line(builder, 2, "cyan", "  Events per hour (scripted day)");

  // Count events per hour-of-day 0..23.
  const perHour = new Array(24).fill(0) as number[];
  for (const e of script.events) {
    const ms = e.receivedAt - script.dayStart;
    const hour = Math.floor(ms / 3_600_000);
    if (hour >= 0 && hour < 24) perHour[hour] = (perHour[hour] ?? 0) + 1;
  }
  const maxCount = Math.max(1, ...perHour);
  // Bar budget: "HH  nn  " is 8 cells; leave the rest for the bar within 39.
  const barMax = WIDTH - 1 - 8;

  let row = 4;
  for (let h = 0; h < 24 && row <= LAST_ROW; h++) {
    const count = perHour[h] ?? 0;
    if (count === 0) continue;
    const barLen = Math.max(1, Math.round((count / maxCount) * barMax));
    const hh = h.toString().padStart(2, "0");
    const nn = count.toString().padStart(2, " ");
    line(builder, row, "yellow", `${hh}  ${nn}  ${"#".repeat(barLen)}`);
    row += 1;
  }

  must(builder.fastextLinks(indexLinks()));
  return builder.build();
}

/**
 * Page 301 — "Before / after" (REQ-SB-012): the before and after counts and how
 * many the budget held back. Integers only; no claim about the real fixture.
 */
export function buildBeforeAfterPage(
  before: number,
  after: number,
  heldBack: number,
): TeletextPage {
  const builder = new PageBuilder(3, 0x01, 0); // 301
  builder.cycleTime(20);

  builder.row(0);
  must(builder.rawCell(ALPHA_COLOUR_CODE.green));
  must(builder.text("301  BEFORE / AFTER"));

  line(builder, 2, "cyan", "  The scripted day, budget off vs on");
  line(builder, 4, "white", `  Before (every ask):   ${before}`);
  line(builder, 5, "white", `  After  (budget on):   ${after}`);
  line(builder, 6, "white", `  Held back:            ${heldBack}`);

  const saved = Math.max(0, before - after);
  line(builder, 8, "green", `  The budget kept ${saved} asks off`);
  line(builder, 9, "green", "  your phone.");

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
