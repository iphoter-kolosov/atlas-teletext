/**
 * pages.ts — Atlas Live pages 400–403 and the index 100 (REQ-LIVE-019..024).
 *
 * Every word comes from phrases.ts; numbers and HH:MM times are formatted here.
 * Everything goes through PageBuilder, so no row can exceed 40 cells and every
 * page round-trips through .tti. A builder error is a bug and throws.
 */

import { buildIndexPage } from "@atlas/editor";
import {
  ABSENT_LINK,
  ALPHA_COLOUR_CODE,
  type FastextLink,
  PageBuilder,
  type TeletextPage,
  type TeletextRow,
  encodeTti,
  formatPageAddress,
  makePageAddress,
} from "@atlas/teletext";
import type { Engine } from "../engine.js";
import { LIVE_KINDS, type LiveUrgency } from "./contract.js";
import { KIND_LABEL, TEXT, commentLines, eventPhrase } from "./phrases.js";
import { PORTRAIT_RESERVED_COLS, loadPortraitRows } from "./portrait.js";
import { formatHHMM } from "./time.js";
import type { LiveView } from "./view.js";

type Colour = keyof typeof ALPHA_COLOUR_CODE;

const URGENCY_COLOUR: Record<LiveUrgency, Colour> = {
  critical: "red",
  high: "yellow",
  normal: "white",
  low: "green",
};

/** Open items shown on page 401 before the "k MORE WAITING" line. */
export const MAX_OPEN_ROWS = 18;

function must<T>(
  r: { ok: true; value: T } | { ok: false; error: { code: string; reason: string } }
): T {
  if (!r.ok) throw new Error(`teletext builder error ${r.error.code}: ${r.error.reason}`);
  return r.value;
}

function fit(text: string, max: number): string {
  return text.slice(0, max);
}

/** A coloured line: one colour attribute cell, then text (cut to fit). */
function line(b: PageBuilder, row: number, colour: Colour, text: string): void {
  b.row(row);
  must(b.alphaColour(colour));
  must(b.text(fit(text, 39)));
}

function header(b: PageBuilder, num: string, text: string): void {
  b.row(0);
  must(b.alphaColour("green"));
  must(b.text(fit(`${num}  ${text}`, 39)));
}

/** Double-height title on row 1; row 2 becomes its shadow. */
function title(b: PageBuilder, colour: Colour, text: string): void {
  b.row(1);
  must(b.alphaColour(colour));
  must(b.doubleHeight());
  must(b.text(fit(text, 37)));
}

function link(magazine: number, page: number): FastextLink {
  return { present: true, address: must(makePageAddress(magazine, page, 0)) };
}

/** Row 24: coloured prompt, links red 401, green 402, yellow 403, cyan 300, index 100. */
function fastext(b: PageBuilder): void {
  b.row(24);
  must(b.alphaColour("red"));
  must(b.text(`${TEXT.fastext.red} `));
  must(b.alphaColour("green"));
  must(b.text(`${TEXT.fastext.green} `));
  must(b.alphaColour("yellow"));
  must(b.text(`${TEXT.fastext.yellow} `));
  must(b.alphaColour("cyan"));
  must(b.text(TEXT.fastext.cyan));
  must(b.fastextLinks([link(4, 1), link(4, 2), link(4, 3), link(3, 0), ABSENT_LINK, link(1, 0)]));
}

function newPage(page: number): PageBuilder {
  const b = new PageBuilder(4, page, 0);
  b.cycleTime(15);
  return b;
}

// ---------------------------------------------------------------------------
// 400
// ---------------------------------------------------------------------------

/** Meter of `total` two-cell segments; used segments cyan (red when spent). */
function meterRow(b: PageBuilder, row: number, used: number, total: number): void {
  const filled = Math.min(used, total);
  b.row(row);
  must(b.mosaicColour(filled > 0 ? (used >= total ? "red" : "cyan") : "white"));
  for (let i = 0; i < total; i++) {
    const code = i < filled ? 0x7f : 0x70;
    must(b.mosaic(code));
    must(b.mosaic(code));
    if (i < total - 1) {
      // The gap cell carries the colour change between used and unused segments.
      if (filled > 0 && i + 1 === filled) must(b.mosaicColour("white"));
      else must(b.mosaic(0x20));
    }
  }
}

export function buildPage400(view: LiveView): TeletextPage {
  const b = newPage(0x00);
  header(b, "400", view.onAir ? TEXT.headerOn : TEXT.headerOff);
  title(b, view.onAir ? "red" : "white", view.onAir ? TEXT.titleOn : TEXT.titleOff);

  const side = new Map<number, { colour: Colour; text: string }>();
  commentLines(view.situation, view.open.length).forEach((text, i) => {
    side.set(4 + i, { colour: "cyan", text });
  });
  if (view.onAir) {
    side.set(9, {
      colour: view.open.length > 0 ? "yellow" : "white",
      text: `${TEXT.waitingLabel} ${view.open.length}`,
    });
    side.set(10, {
      colour: view.overdue > 0 ? "red" : "white",
      text: `${TEXT.overdueLabel} ${view.overdue}`,
    });
  }

  // Portrait: 14 cells, then the alpha attribute in column 14, then Atlas's lines.
  loadPortraitRows().forEach((cells, r) => {
    const row = 3 + r;
    b.row(row);
    for (const code of cells) must(b.rawCell(code));
    const s = side.get(row);
    must(b.alphaColour(s?.colour ?? "white"));
    if (s) must(b.text(fit(s.text, 40 - PORTRAIT_RESERVED_COLS)));
  });

  line(b, 15, "cyan", TEXT.boardLabel);
  if (!view.onAir) {
    line(b, 16, "white", TEXT.boardOff);
  } else if (view.board.length === 0) {
    line(b, 16, "white", TEXT.boardEmpty);
  } else {
    view.board.forEach((e, i) => {
      line(
        b,
        16 + i,
        URGENCY_COLOUR[e.urgency],
        `${formatHHMM(e.at)} ${eventPhrase(e.phase, e.kind, e.agent)}`
      );
    });
  }

  if (view.onAir) {
    // Over budget only critical events get through (budget rule), so the count is capped at the budget
    // and the extra ones get their own red label: "8/6" read as a broken limit (owner, 02.12.2026).
    const within = Math.min(view.interruptionsToday, view.budget);
    const extra = view.interruptionsToday - within;
    b.row(22);
    must(b.alphaColour("cyan"));
    must(b.text(`${TEXT.meter} ${within}/${view.budget}`));
    if (extra > 0) {
      must(b.alphaColour("red"));
      must(b.text(`+${extra} ${TEXT.critical}`));
    }
    meterRow(b, 23, within, view.budget);
    if (extra > 0) {
      must(b.alphaColour("red"));
      must(b.text(TEXT.criticalWhy));
    }
  }

  fastext(b);
  return b.build();
}

// ---------------------------------------------------------------------------
// 401
// ---------------------------------------------------------------------------

export function buildPage401(view: LiveView): TeletextPage {
  const b = newPage(0x01);
  header(b, "401", TEXT.header);
  title(b, "yellow", `${TEXT.waitingTitle} ${Math.min(view.open.length, 999)}`);

  if (!view.onAir) {
    line(b, 4, "white", TEXT.boardOff);
  } else if (view.open.length === 0) {
    line(b, 4, "green", TEXT.nothingWaiting);
  } else {
    view.open.slice(0, MAX_OPEN_ROWS).forEach((o, i) => {
      const text = `${TEXT.agent} ${o.agent} - ${KIND_LABEL[o.kind]} - ${TEXT.due} ${formatHHMM(o.deadline)}`;
      b.row(4 + i);
      if (o.overdue) {
        must(b.alphaColour("red"));
        must(b.flash());
        must(b.text(fit(text, 38)));
      } else {
        must(b.alphaColour(URGENCY_COLOUR[o.urgency]));
        must(b.text(fit(text, 39)));
      }
    });
    if (view.open.length > MAX_OPEN_ROWS) {
      line(
        b,
        4 + MAX_OPEN_ROWS,
        "white",
        `${view.open.length - MAX_OPEN_ROWS} ${TEXT.moreWaiting}`
      );
    }
  }

  fastext(b);
  return b.build();
}

// ---------------------------------------------------------------------------
// 402
// ---------------------------------------------------------------------------

/** Sextant code for a cell with `n` lit pixel rows from the bottom (0–3), both columns. */
function barCode(n: number): number {
  if (n <= 0) return 0x20;
  if (n === 1) return 0x20 | 0x10 | 0x40;
  if (n === 2) return 0x20 | 0x04 | 0x08 | 0x10 | 0x40;
  return 0x7f;
}

/** Bar height in pixels (0–9) for each of the 24 hours. */
export function barHeights(hourly: readonly number[]): number[] {
  const max = Math.max(1, ...hourly);
  return hourly.map((c) => (c <= 0 ? 0 : Math.max(1, Math.ceil((c / max) * 9))));
}

export function buildPage402(view: LiveView): TeletextPage {
  const b = newPage(0x02);
  header(b, "402", TEXT.header);
  title(b, "cyan", TEXT.numbersTitle);

  const head = `${TEXT.kindHead.padEnd(12)}${TEXT.askedHead.padStart(6)}${TEXT.doneHead.padStart(6)}`;
  line(b, 4, "cyan", head);
  LIVE_KINDS.forEach((kind, i) => {
    const asked = String(view.today.asked[kind]).padStart(6);
    const done = String(view.today.done[kind]).padStart(6);
    line(b, 5 + i, "white", `${KIND_LABEL[kind].padEnd(12)}${asked}${done}`);
  });

  line(
    b,
    11,
    "yellow",
    `${TEXT.interruptions.padEnd(18)}${view.today.interruptions} ${TEXT.of} ${view.budget}`
  );
  line(b, 12, "white", `${TEXT.heldBack.padEnd(18)}${view.today.heldBack}`);

  // 24 hours, one cell (two pixel columns) per hour, 9 pixels high over 3 rows.
  line(b, 14, "cyan", TEXT.byHour);
  const heights = barHeights(view.today.hourly);
  for (let band = 2; band >= 0; band--) {
    b.row(15 + (2 - band));
    must(b.mosaicColour("cyan"));
    for (const h of heights) must(b.mosaic(barCode(Math.min(3, Math.max(0, h - 3 * band)))));
  }

  const axis = new Array<string>(24).fill(" ");
  axis[0] = "0";
  axis[6] = "6";
  axis[12] = "1";
  axis[13] = "2";
  axis[18] = "1";
  axis[19] = "8";
  line(b, 18, "white", axis.join(""));

  fastext(b);
  return b.build();
}

// ---------------------------------------------------------------------------
// 403
// ---------------------------------------------------------------------------

export function buildPage403(view: LiveView): TeletextPage {
  const b = newPage(0x03);
  header(b, "403", TEXT.header);
  title(b, "cyan", TEXT.privacyTitle);

  TEXT.privacyLines.forEach((text, i) => {
    if (text.length > 0) line(b, 4 + i, "white", text);
  });
  line(b, 17, "green", `${TEXT.accepted} ${view.accepted}`);
  line(b, 18, view.rejected > 0 ? "yellow" : "white", `${TEXT.rejected} ${view.rejected}`);

  fastext(b);
  return b.build();
}

/** Pages 400–403, in order. */
export function buildLivePages(view: LiveView): TeletextPage[] {
  return [buildPage400(view), buildPage401(view), buildPage402(view), buildPage403(view)];
}

// ---------------------------------------------------------------------------
// 100
// ---------------------------------------------------------------------------

/**
 * The rows engine.ts `buildShowcaseIndexPage` lists, after the new 400 row.
 * Kept in step by a test that compares this page with `demoSeedPages()[0]`.
 */
const SHOWCASE_ROWS = [
  { page: "101", label: "Decisions waiting", waiting: 1 },
  { page: "150", label: "Build status", waiting: 0 },
  { page: "199", label: "Connect your agent", waiting: 0 },
  { page: "300", label: "A day in the sandbox", waiting: 0 },
  { page: "301", label: "Before / after", waiting: 0 },
  { page: "302", label: "Real week", waiting: 0 },
];

/** First row of the portrait on page 100. */
export const INDEX_PORTRAIT_ROW = 11;

/** Portrait rows kept on page 100: a bust crop (hair, visor, smile, neck). */
export const INDEX_PORTRAIT_ROWS = 8;

/**
 * The TV writes the visitor's channel line ("Your channel: KEY") on this row of
 * page 100 (apps/tv/src/nav/channel-overlay.ts, CHANNEL_ROW). It stays empty here.
 */
export const INDEX_CHANNEL_ROW = 19;

export function buildLiveIndexPage(onAir: boolean): TeletextPage {
  const base = buildIndexPage({
    rows: [
      { page: "400", label: onAir ? TEXT.indexLabelOn : TEXT.indexLabelOff, waiting: 0 },
      ...SHOWCASE_ROWS,
    ],
  });

  const rows: TeletextRow[] = [...base.rows];
  loadPortraitRows()
    .slice(0, INDEX_PORTRAIT_ROWS)
    .forEach((cells, r) => {
      const caption = TEXT.indexCaption[r - 2] ?? "";
      const out: number[] = [...cells, ALPHA_COLOUR_CODE.cyan];
      for (let i = 0; i < caption.length; i++) out.push(caption.charCodeAt(i));
      while (out.length < 40) out.push(0x20);
      rows[INDEX_PORTRAIT_ROW + r] = { cells: out.slice(0, 40), isDoubleHeightShadow: false };
    });
  return { ...base, rows };
}

// ---------------------------------------------------------------------------
// sink
// ---------------------------------------------------------------------------

export interface PageSink {
  put(pages: readonly TeletextPage[], now: number): void;
}

/** Store pages in the read-only showcase channel, like seedPages. */
export function enginePageSink(engine: Engine): PageSink {
  return {
    put(pages, now) {
      const channel = engine.channels.showcase(now);
      for (const page of pages) {
        engine.store.putPage({
          channelId: channel.id,
          num: formatPageAddress(page.address),
          subpage: page.address.subpage,
          tti: encodeTti(page),
          expiry: null,
        });
      }
    },
  };
}
