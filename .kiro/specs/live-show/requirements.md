# Requirements: live-show ("Atlas Live")

App: `apps/mcp` (code in `apps/mcp/src/live/`). The stand becomes a live show hosted by **Atlas**, the AI that
runs the owner's company of agents. A private anonymiser on the host writes a JSONL file; the stand reads it,
runs it through the attention budget (`@atlas/editor`) and publishes four pages (400–403) plus an updated
index (100) into the read-only showcase channel. The TV (a separate task) reads `/api/live` and
`/api/live/stream`.

Source of truth for teletext facts: `.kiro/steering/teletext-spec.md`. Pure packages are used through their
public `index.ts` only (`structure.md`).

Time zone for "today", "night" and every time shown on screen: **Europe/Budapest**.

---

## 1. Input contract (the second privacy layer)

The anonymiser lives outside this repository and is not trusted by this stand. Every line is re-validated.

### REQ-LIVE-001
THE SYSTEM SHALL accept a line from `LIVE_EVENTS_FILE` only when it is a JSON object with exactly these 7
keys and no others: `v` (the number 1), `id` (8–16 lowercase hex characters), `agent` (`"Agent <1-99>"`),
`kind` (`signature|deploy|job|incident|night`), `phase` (`asked|done`), `urgency`
(`low|normal|high|critical`), `at` (epoch ms).

### REQ-LIVE-002
`parseLiveLine(line)` SHALL return `null` WHEN any of these holds: the line is longer than 200 characters; it
is not valid JSON; it is not a plain object; any of the 7 keys is missing; ANY other key is present; `v` is not
1; `id` does not match `^[0-9a-f]{8,16}$`; `agent` does not match `^Agent ([1-9]|[1-9][0-9])$`;
`kind`, `phase` or `urgency` is outside its enum; `at` is not a safe positive integer; `at` is not a multiple
of 900000 (15 minutes); `at` is in the future.

### REQ-LIVE-003
WHEN a line is rejected, THE SYSTEM SHALL increment a `rejected` counter and SHALL NOT store the line, any
part of it, or any value derived from it, and SHALL NOT write its content to any log.

### REQ-LIVE-004
THE parsed event SHALL carry the agent as an **integer** (1–99) re-formatted from the match, and SHALL carry
no other string than the three enums and the id. The id is never rendered.

## 2. Nothing but templates reaches a screen

### REQ-LIVE-005
THE SYSTEM SHALL build every on-screen phrase from the fixed template tables in
`apps/mcp/src/live/phrases.ts`. The only data inserted into a template is: the agent number (an integer 1–99),
a count (integer), the enum values mapped through the tables, and times formatted from `at` or `now` as
`HH:MM` in Europe/Budapest. The lower-case placeholder `{n}` is the only non-upper-case text in a template;
tests strip it before checking that a template is upper-case G0.

### REQ-LIVE-006
THE SYSTEM SHALL write live pages in upper-case G0 only (letters, digits, space and `. , : ! / - + ( )`),
with every row ≤ 40 cells. THE SYSTEM SHALL NOT use `·` or any other non-G0 character. Digits and `!` that
follow an alpha colour attribute on a row that began with mosaics (page 400's side text) are text, not
sextants (REQ-LIVE-033).

## 3. The feed (event-driven, no polling)

### REQ-LIVE-007
WHEN `LiveFeed.start()` runs and the file exists, THE SYSTEM SHALL read the whole file once, keep only events
with `at ≥ now − 24 h`, and remember the byte offset reached.

### REQ-LIVE-008
WHEN the file (or its directory) changes, THE SYSTEM SHALL read only the bytes from the remembered offset,
SHALL keep a partial trailing line until its newline arrives, and SHALL treat `\r\n` like `\n`.
Appending the same bytes in any chunking SHALL give the same accepted events and counters as one write.

### REQ-LIVE-009
IF the file is shorter than the remembered offset, or is replaced by a different file (different inode), THEN
THE SYSTEM SHALL re-read from byte 0 and SHALL reset its events and counters to what the new content holds.
IF the file disappears, THE SYSTEM SHALL go off air and reset.

### REQ-LIVE-010
THE SYSTEM SHALL NOT poll the file. It SHALL react to `fs.watch` events on the file and on its directory (so a
file that is created, replaced or truncated is seen). THE SYSTEM MAY use one `setTimeout` to the next 15-minute
boundary to re-render as time passes (overdue, night, 24 h window); that timer is a time event, not file polling.

### REQ-LIVE-011
THE SYSTEM SHALL read the clock and the file system through injected interfaces so tests run without real time
or disk, and `close()` SHALL stop every watcher and timer and end every subscriber.

### REQ-LIVE-012
THE SYSTEM SHALL bound memory per line: a line that grows beyond 201 characters before its newline arrives
SHALL be counted once as rejected and the rest of it discarded without buffering.

## 4. Off air

### REQ-LIVE-013
IF `LIVE_EVENTS_FILE` is unset or the file does not exist, THEN THE SYSTEM SHALL be **off air**: page 400
shows `OFF AIR` with the Atlas portrait and points to page 300; pages 401–403 still render (403 explains
privacy, counters 0); page 100 lists `400 Atlas Live (off air)`.

### REQ-LIVE-014
WHEN the file appears, THE SYSTEM SHALL go on air without a restart and SHALL rebuild pages 400–403 and 100.

## 5. Attention budget

### REQ-LIVE-015
THE SYSTEM SHALL map each accepted event to an `AgentEvent` (`@atlas/editor`) whose `id`, `title`, `body`,
`agent` and `dedupeKey` are built only from the template tables and the parsed integer/enums, and SHALL pass it
through `validateEvent`. A failure there is a bug and SHALL throw with the reason code.

### REQ-LIVE-016
THE SYSTEM SHALL dedupe by the live `id`: an `asked` event with no `done` event of the same `id` is **open**;
a `done` with the same `id` resolves it. Repeated identical lines SHALL NOT create a second open item.

### REQ-LIVE-017
THE SYSTEM SHALL give every `asked` event the deadline `at + SLA(urgency)` with SLA critical 15 min, high 1 h,
normal 4 h, low 24 h, and SHALL list open items with `orderQueue` (earliest deadline first).

### REQ-LIVE-018
THE SYSTEM SHALL decide interruptions with `decideInterrupts` using: at most **6 per Europe/Budapest day**,
`minGapMs` 3 600 000, threshold `high`; `critical` always breaks through. Only `asked` events can interrupt.
Each `asked` event is decided once, at its own `at`, in the order (`at`, urgency descending, id), carrying
forward the interrupts already issued that day. A gap that spans midnight still holds a non-critical event.

## 6. Pages

All pages are stored with `engine.store.putPage` in the showcase channel (`show`), like `seedPages`, and are
regenerated on every accepted event, on every on-air change and on every 15-minute boundary.

### REQ-LIVE-019 — page 400 "ATLAS LIVE - ON AIR"
THE SYSTEM SHALL render on page 400: header row 0; a double-height title (rows 1–2: `ON AIR` or `OFF AIR`);
the Atlas portrait in columns 0–12 on rows 3–13; to its right Atlas's comment, chosen by situation (off air,
quiet, N waiting, critical open, interruptions spent, night 22:00–07:00; first match in that order wins, night
only when nothing else applies); a board of the last 6 events (`HH:MM` + template phrase, coloured by
urgency); the meter `INTERRUPTIONS TODAY n/6` with mosaic blocks; row 24 Fastext red 401, green 402,
yellow 403, cyan 300, index 100.
*Design note:* the title cannot sit beside the portrait. A double-height row blanks the whole row below it
(teletext-spec, Set-After table), so a title on a portrait row would erase the next portrait row.

### REQ-LIVE-020 — page 401 "DECISIONS WAITING"
THE SYSTEM SHALL list open `asked` events by deadline, one per row as `AGENT n - KIND - DUE HH:MM`, overdue
rows red and flashing, with the count in the title, and nothing else. WHEN more than 18 are open, a last line
`k MORE WAITING` is shown.

### REQ-LIVE-021 — page 402 "TODAY IN NUMBERS"
THE SYSTEM SHALL show, for the current Budapest day: asked and done counts per kind; interruptions versus
held back; and a 24-hour timeline of mosaic bars, one cell (two pixel columns) per hour.

### REQ-LIVE-022 — page 403 "HOW WE KEEP THE OWNER PRIVATE"
THE SYSTEM SHALL explain: one-way feed (host → stand, nothing goes back); a whitelist of 7 fields; 1 hour
delay and 15-minute rounding done by the anonymiser before the file; no names, amounts or free text ever; this
stand re-validates every line; and SHALL show live counters `ACCEPTED: n` and `REJECTED LINES: n`.

### REQ-LIVE-023 — index 100
THE SYSTEM SHALL list `400 Atlas Live (on air)` or `400 Atlas Live (off air)` as the first row of page 100,
then the existing rows (101, 150, 199, 300, 301, 302), and a **bust crop** of the Atlas portrait: only the
first 7 portrait rows (hair, visor, face) on rows 12–18, with the caption `DIAL 400 / FOR ATLAS LIVE`
beside it. It SHALL rebuild 100 whenever on-air state changes. Existing `buildShowcaseIndexPage` semantics
are otherwise unchanged.
*Changed 2026-12-02:* the portrait used to fill rows 12–22 and collided with the TV's channel line (REQ-LIVE-031).

### REQ-LIVE-024
EVERY live page SHALL pass `validatePageInput`, round-trip through `encodeTti`/`decodeTti` unchanged, and be
valid Level 1. To make hold/release mosaics expressible at the MCP boundary, `validatePageInput` SHALL
accept the attribute names `holdMosaics` and `releaseMosaics` (codes 0x1E, 0x1F).

## 7. Atlas portrait

### REQ-LIVE-025
THE SYSTEM SHALL keep the portrait as a fixed fixture `apps/mcp/fixtures/atlas-portrait.txt`: 28 pixels wide
(14 cells), 30, 33 or 36 pixels high, one character per sextant pixel from the alphabet `.` black, `R` red hair,
`W` white skin, `C` teal (cyan) top, `B` blue visor, `K` dark (black), `Y`, `M`. The picture (architect's redraw v2,
2026-12-02, after review: "must read as a red-haired woman with a visor at a glance") is a front view, 36 px high:
red hair over the top and framing BOTH sides of a white face five cells wide, a solid blue visor band across the
eyes, a dark mouth, a white neck into a teal top. Columns 0–1 and 13 stay black (attribute cells).

### REQ-LIVE-026
`portrait.ts` SHALL convert each 2×3 pixel block to a sextant code `0x20 | bits`
(top-left 0x01, top-right 0x02, mid-left 0x04, mid-right 0x08, bottom-left 0x10, bottom-right 0x40; codes
0x20–0x3F and 0x60–0x7F, never 0x40–0x5F). A colour change SHALL use a mosaic-colour attribute cell with
Hold Mosaics on, so the attribute cell repeats the previous mosaic instead of leaving a black gap; the cell's
colour is the majority non-black colour of its 6 pixels. Cells 0, 1 (the colour and hold attributes) and 11
(whose repeat would show in the closing attribute cell) SHALL be black in the fixture; the converter SHALL
fail with `PORTRAIT_MARGIN` otherwise. Each converted row is 12 cells; 13 columns are reserved.

## 8. HTTP, configuration, wiring

### REQ-LIVE-027
`GET /api/live` SHALL return `{"onAir":boolean,"accepted":n,"rejected":n,"version":n}`.

### REQ-LIVE-028
`GET /api/live/stream` SHALL be Server-Sent Events: it sends the same JSON as `data:` on connect and on every
change, a `: keep-alive` comment every 25 s, and ends when the client disconnects or the feed closes.

### REQ-LIVE-029
THE configuration SHALL have `liveEventsFile?: string`, read from the environment variable
`LIVE_EVENTS_FILE`. `startStand` SHALL start the `LiveFeed` after `seedOnce` and close it in `close()`.

### REQ-LIVE-030
A hook `.kiro/hooks/live-privacy-check.json` SHALL, on save of `apps/mcp/src/live/**`, ask the agent to run
the privacy property tests.

## 9. Fixes after the architect's run (2026-12-02)

### REQ-LIVE-031 — page 100 row 19 stays empty
THE index page 100 SHALL keep row 19 empty (every cell 0x20), and no portrait cell SHALL be on rows 19–23. The
TV writes the visitor's channel line ("Your channel: KEY") on row 19 of page 100
(`apps/tv/src/nav/channel-overlay.ts`, `CHANNEL_ROW = 19`).

### REQ-LIVE-032 — no decision is not an error
`GET /api/decisions/:num` SHALL answer `204 No Content` (empty body) WHEN `:num` is a well-formed page number
(magazine 1–8, two hex digits) and no decision is attached to it, `200` with the metadata when there is one,
and `404` only for a malformed request (`:num` is not a page number). A `404` for an ordinary page made the
browser log a red console error on every page change. The TV treats `204` as "no decision".

### REQ-LIVE-033 — alpha colour exits mosaic mode (shared screen model)
`computeScreenModel` SHALL treat the alpha colour codes 0x01–0x07 as Set-After codes that switch to
alphanumeric mode (ETSI EN 300 706 §12.2): the cells after one are G0 text (`isMosaic=false`) while the
hold-mosaics state is kept, and the alpha attribute cell itself is still drawn in mosaic mode (it shows the
held mosaic). Before this fix the digits and `!` of page 400's side text ("DIAL 300", "CRITICAL! LOOK AT 401")
were drawn as sextants, on the TV too, which renders from the same model.

---

## 10. Correctness properties (fast-check)

### REQ-LIVE-P01 (contract is exact)
FOR ANY string, `parseLiveLine` returns an event only when the line satisfies REQ-LIVE-001/002. Lines with an
extra key (names, amounts, URLs), unicode or control characters are `null`.

### REQ-LIVE-P02 (nothing leaks)
FOR ANY sequence of arbitrary lines fed to a `LiveFeed`, on each of pages 100 and 400–403: every row has 40
cells, every non-mosaic glyph is G0, and the set of words is within the template vocabulary (digits and times
excluded). The line `{"v":1,"id":"abcdef12","agent":"Agent 3","kind":"deploy","phase":"asked",
"urgency":"low","at":<valid>,"name":"Igor","amount":"EUR 12000","url":"https://x.io"}` is rejected and none of
`IGOR`, `12000`, `HTTPS`, `X.IO` appears on any page.

### REQ-LIVE-P03 (counters add up)
`accepted + rejected` equals the number of non-empty lines read, and the counter shown on page 403 equals
`rejected`.

### REQ-LIVE-P04 (chunking and truncation)
Appending lines in arbitrary chunk splits gives the same events and counters as one write. Truncation resets.

### REQ-LIVE-P05 (budget)
Interruptions per Budapest day ≤ 6 not counting critical ones, and no two non-critical interruptions are
within 1 hour of each other or of a critical one.
