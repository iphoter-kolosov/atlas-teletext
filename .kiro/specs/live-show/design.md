# Design: live-show ("Atlas Live")

## Data flow

```
host anonymiser ──(JSONL file, one-way)──▶ LIVE_EVENTS_FILE
                                              │ fs.watch(file) + fs.watch(dir)   (no polling)
                                              ▼
                      LiveFeed (feed.ts)  ── LineSplitter ── parseLiveLine (contract.ts)  ──▶ rejected++ / accepted++
                          │ events (≤ 24 h), counters, onAir, version
                          ▼
                 buildLiveView (view.ts) ── computeBudget (budget.ts) ── @atlas/editor
                          │ LiveView: board, open asks, today's numbers, situation
                          ▼
                 pages.ts: 400 401 402 403 + index 100  ──▶ PageSink (engine.store.putPage, channel "show")
                          │
                          └─▶ subscribers: GET /api/live, GET /api/live/stream (SSE)
```

Files in `apps/mcp/src/live/`:

| file | purpose | I/O |
|---|---|---|
| `contract.ts` | `parseLiveLine`, enums, `LiveEvent` | none |
| `phrases.ts` | every template and static label, `vocabulary()` | none |
| `time.ts` | Europe/Budapest `HH:MM`, hour, day start (DST-safe) | none |
| `portrait.ts` | fixture text → sextant rows (`PortraitError`) | reads the fixture once |
| `budget.ts` | live events → `AgentEvent` → editor → interrupts and open asks | none |
| `view.ts` | `buildLiveView`: everything a page needs, pure | none |
| `pages.ts` | `buildLivePages`, `buildLiveIndexPage`, `enginePageSink` | writes via the sink |
| `feed.ts` | `LiveFeed`, `LiveFs`, `LiveClock`, `LineSplitter` | injected fs and clock |
| `index.ts` | public barrel for `server.ts`, `http.ts` | none |
| `test-support/` | fake fs/clock/sink, page text helpers (tests only) | none |

`apps/mcp/fixtures/atlas-portrait.txt` is the committed portrait.

## Privacy by construction

`LiveEvent` has no free-text field: `id` (hex, never rendered), `agent` (integer), three enums and `at`.
`phrases.ts` is the only module that holds on-screen words; `pages.ts` imports strings from it and formats
numbers itself. `vocabulary()` returns the word set of those tables (plus the fixed words page 100 already had),
so the property test can check any page against it. A rejected line is dropped at the splitter output: only a
counter changes. The feed's logger is only called with fixed messages and error codes, never with line text.

## Feed

State: `present`, `ino`, `offset`, `splitter`, a `StringDecoder`, `events: Map<key, LiveEvent>`,
`accepted`, `rejected`, `version`.

`refresh()` is the only entry from watchers and from `start()`:

1. `stat`. Missing → if it was present: reset, off air. Present → if it was missing: on air.
2. `ino` changed or `size < offset` → reset (offset 0, empty splitter and decoder, events and counters cleared).
3. Read `[offset, size)` in 64 KiB chunks. Each chunk goes through the decoder (UTF-8 can split across
   chunks), then the splitter. Each completed line (trailing `\r` removed, empty lines skipped) is parsed with the
   clock sampled once for the whole refresh.
4. If anything changed, `publish()` bumps `version`, rebuilds and stores pages, and notifies subscribers.

The splitter keeps at most 202 characters of the current line. When a line exceeds that it flips to
`overflow`: nothing more is buffered, and the line is counted once as rejected when its newline arrives.
This makes the result independent of how bytes are chunked.

Watchers: `fs.watch` on the directory (always, it sees creation, replacement and truncation) and on the file
(when it exists). Callbacks run `refresh()` synchronously inside a guard that logs an error code and carries on.
Events are coalesced for free: `refresh()` is idempotent and reads only new bytes.

Time: one `setTimeout` to the next 15-minute boundary. Every deadline is `at + SLA` with `at` and SLA both
multiples of 15 minutes, so overdue, night and the 24-hour window change only on boundaries.

## Attention budget

`budget.ts` calls only the editor's public API:

1. Each `asked` event becomes an `AgentEvent` (`id` = `<liveId>-asked`, `dedupeKey` = live id, `deadline` =
   `at + SLA`, `title`/`body` from templates), checked by `validateEvent`.
2. `mergeByDedupeKey` collapses repeats of the same live id. `doneIds` (from `done` events) marks resolved ones.
   Open = merged asks not in `doneIds`, ordered by `orderQueue`.
3. Interruptions: walk the merged asks sorted by (arrival, urgency desc, id). For each, call
   `decideInterrupts([m], policy, arrival)` with `priorInterrupts` = the interrupts already fired that Budapest
   day. A non-critical event that qualifies on urgency but arrives within `minGapMs` of the last interrupt of any
   day is held back before the call, so a gap that spans midnight is honoured (the editor's per-day policy
   cannot see the previous day). Critical always goes through.

This is the same walk as `apps/sandbox` (design.md, "replay"), with the day taken from Europe/Budapest.

## Pages

All pages go through `PageBuilder`; text is cut to fit and `must()` throws on any builder error.

### 400
```
row 0   400  ATLAS LIVE - ON AIR (green)
row 1-2 double-height title: ON AIR (red) / OFF AIR (white)
row 3-13  cols 0-11 portrait (11 rows), col 12 alpha attribute, cols 13-39 Atlas's lines
          rows 4-6 comment, rows 9-10 WAITING / OVERDUE
row 15  LIVE BOARD
row 16-21 up to 6 events: HH:MM + phrase, coloured by urgency
row 22  INTERRUPTIONS TODAY n/6
row 23  meter: mosaic blocks (6 segments, used ones cyan, red when spent, unused ones a thin line)
row 24  Fastext: WAITING (401) NUMBERS (402) PRIVACY (403) DAY (300), index 100
```

Portrait row layout (13 columns): `[mosaic colour][hold 0x1E][picture, cells 2..10][blank cell 11][alpha attribute]`.
The first two cells are attributes and cell 11 is blank in the fixture, so the usable image is 9 cells
(18 px) wide. A colour change in the middle replaces the cell by a mosaic-colour attribute that, with hold
on, repeats the cell before it. The architect's three-quarter fixture is drawn around that rule: the
replaced cells fall at the hair/face edge (cell 6 for the face, cell 9 back to hair, cell 8 in the last row
where the teal top starts), where a repeat looks like a natural edge. The cyan visor rims are in
portrait rows 4 and 5 (page rows 7 and 8), cells 7 and 8; cell 6 there is the colour change and repeats the
red mosaic.

The closing alpha attribute in column 12 is a Set-After code, so it shows the held glyph of column 11, which is
blank by contract. Hold stays on for the rest of the row, but the alpha attribute switches the model to
alphanumeric mode (REQ-LIVE-033): the text to the right, including its digits and `!`, is drawn as text.
Hold only matters for attribute cells while in mosaic mode.

### 401, 402, 403
Plain colour lines. 402's timeline: three cell rows of 24 cells (hour 0–23), each cell two pixels wide, height
`ceil(count / max × 9)` pixels, drawn bottom-up with mosaic cyan, plus an hour axis. 403 is static text plus two
counters.

### 100
`buildLiveIndexPage(onAir)` calls the editor's `buildIndexPage` with the 400 row first and then the six showcase
rows (101, 150, 199, 300, 301, 302), the same list `engine.ts` `buildShowcaseIndexPage` uses. It then puts a bust
crop of the portrait (the first `INDEX_PORTRAIT_ROWS` = 7 rows: hair, visor, face) on rows 12–18 with a two-line
caption (`DIAL 400 / FOR ATLAS LIVE`) on rows 14–15. Row 19 (`INDEX_CHANNEL_ROW`) stays empty: the TV stamps the
visitor's channel line there, and rows 19–23 hold no portrait cell. The six rows are listed in
`pages.ts` because `engine.ts` could not be edited in this session; a test compares them with
`demoSeedPages()[0]` row by row so the two cannot drift. Labels on page 100 keep the index's existing
mixed-case style (`400  Atlas Live (on air)`); every other live page is upper case.

## HTTP

`LiveFeed.status()` returns `{ onAir, accepted, rejected, version }`. `createApiHandler` gets an optional
`live` source with `status()` and `subscribe(listener, onClose)`. `/api/live` returns the JSON. The SSE route
writes the JSON on connect and on each notification, sends `: keep-alive` every 25 s, and ends on client close
or when the feed closes (so `startStand().close()` never waits on an open stream).

`GET /api/decisions/:num` answers `204` for a well-formed page number without a decision (REQ-LIVE-032); the
route is described in the mcp-contract design note.

## Open items

- Events older than 24 h leave the model, so an unanswered ask older than a day disappears. This follows the
  input contract (keep `at ≥ now − 24 h`); flagged in the journal.
- `validatePageInput` had no names for 0x1E/0x1F; REQ-LIVE-024 adds `holdMosaics` and `releaseMosaics`.
- When `engine.ts` can be edited: give `buildShowcaseIndexPage` an optional live label and remove the copy of
  the six rows from `pages.ts`.
- `.kiro/specs/teletext-format/design.md` still says alpha colour "leaves mosaic mode" (same misreading as the
  steering line, fixed in `teletext-spec.md`). Reword it when that file can be edited.
