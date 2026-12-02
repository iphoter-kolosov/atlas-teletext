# Tasks: live-show

Code in `apps/mcp/src/live/`. Each task is ≤ 1 hour and test-first: write the test file, then the code. The
architect runs `pnpm`, `vitest`, `tsc` and `biome`; Kiro has no shell.

---

## [x] T-LIVE-01 — Scaffold, config, hook
- Add `fast-check` to `apps/mcp` devDependencies.
- `config.ts`: `liveEventsFile?: string` from `LIVE_EVENTS_FILE` (empty → undefined). Test in `src/live/config.test.ts`.
- Hook `.kiro/hooks/live-privacy-check.json`: on save of `apps/mcp/src/live/**`, ask the agent to run the privacy tests.
**Covers:** REQ-LIVE-029, REQ-LIVE-030

## [x] T-LIVE-02 — `parseLiveLine`
Tests first: `contract.test.ts` (each rejection rule; accepted line; agent re-formatted as integer),
`contract.prop.test.ts` (P01 against an independent oracle; arbitrary strings; extra keys).
Implement `contract.ts`.
**Covers:** REQ-LIVE-001..004, P01

## [x] T-LIVE-03 — Templates and Budapest time
Tests first: `phrases.test.ts` (G0 upper-case, widths ≤ 33 for agent 99, required example phrases, vocabulary),
`time.test.ts` (CET, CEST, both DST switch days, `HH:MM`).
Implement `phrases.ts`, `time.ts`.
**Covers:** REQ-LIVE-005, REQ-LIVE-006

## [x] T-LIVE-04 — Atlas portrait
Tests first: `portrait.test.ts` (size, alphabet, margins, golden table of all 11 rows, hair at both edges, cyan
visor, only codes 0x20–0x3F/0x60–0x7F, error codes). Write the fixture; implement `portrait.ts`.
**Covers:** REQ-LIVE-025, REQ-LIVE-026

## [x] T-LIVE-05 — Attention budget
Tests first: `budget.test.ts` (dedupe, resolve, SLA deadlines, order, 6 per day, 1 h gap, critical, midnight gap,
Budapest day), `budget.prop.test.ts` (P05). Implement `budget.ts`.
**Covers:** REQ-LIVE-015..018, P05

## [x] T-LIVE-06 — `LiveView`
Tests first: `view.test.ts` (board of 6, counts per kind for today, hourly buckets, situation priority).
Implement `view.ts`.
**Covers:** REQ-LIVE-019 (situation), REQ-LIVE-021 (numbers)

## [x] T-LIVE-07 — Pages 400–403
Tests first: `pages.test.ts` (row widths, G0, round trip, `validatePageInput` via `pageToInput`, Fastext, portrait
cells in `computeScreenModel`, off air). Extend `apps/mcp/src/contract.ts` with `holdMosaics`/`releaseMosaics`.
Implement `pages.ts`.
**Covers:** REQ-LIVE-013, REQ-LIVE-019..022, REQ-LIVE-024

## [x] T-LIVE-08 — Index 100
Tests first (in `pages.test.ts`): first row text, existing rows kept (compared with `demoSeedPages()[0]`), portrait on
rows 12–22, round trip. Implement `buildLiveIndexPage` and `enginePageSink`. `engine.ts` is unchanged (the in-place
edit was denied); `pages.ts` lists the six showcase rows itself, guarded by the drift test.
(The portrait on page 100 became a bust crop on rows 12–18 in T-LIVE-16.)
**Covers:** REQ-LIVE-023

## [x] T-LIVE-09 — `LiveFeed`
Tests first with a fake fs and clock: `feed.test.ts` (initial read and 24 h filter, append, partial line, CRLF,
truncation, replace, file appears, file removed, boundary timer, close, no `setInterval`),
`feed.prop.test.ts` (P03, P04). Implement `feed.ts`.
**Covers:** REQ-LIVE-007..014, P03, P04

## [x] T-LIVE-10 — Privacy through the whole path
Tests: `privacy.prop.test.ts` (P02: arbitrary lines through a `LiveFeed` into pages; the Igor line; vocabulary),
`privacy.test.ts` (counter on 403 equals `rejected`).
**Covers:** REQ-LIVE-003, REQ-LIVE-005, P02, P03

## [x] T-LIVE-11 — HTTP, SSE and wiring
Tests first: `http.live.test.ts` (`/api/live` JSON, SSE connect + change + close with the stand),
`stand.live.test.ts` (real file, real `fs.watch`: off air → file appears → on air → pages stored).
Implement the routes in `http.ts`, wire `startStand`.
**Covers:** REQ-LIVE-027..029

## [x] T-LIVE-12 — Journal and wrap-up
Journal entry written to `docs/kiro-journal-2026-12-02-live-show.md` (appending to `docs/kiro-journal.md` was
denied); the architect appends it to the journal. List changed files.

---

## Fixes after the architect's run (2026-12-02)

The architect ran vitest (247/252, 5 failures), tsc and looked at the stand in a browser. These tasks fix what
that run found.

## [x] T-LIVE-13 — Alpha colour exits mosaic mode (shared screen model)
Test first: `packages/teletext/src/screen-model.alpha-mode.test.ts` (row `mosaicRed, holdMosaics, 0x7F, alphaWhite,
"300!"` gives text cells `3`,`0`,`0`,`!` with `isMosaic=false`; the alpha attribute cell itself still shows the held
mosaic; hold state is kept; a later mosaic colour re-enters mosaic mode). Fix `applySetAfter` in `screen-model.ts`
(`state.isMosaic = false`). Reword the steering line in `teletext-spec.md`. No existing test encoded the old behaviour.
This fixes page 400's side text and the TV, which renders from the same model (ETSI EN 300 706 §12.2). `pages.test.ts`
gains a check that the side text has no mosaic cells.
**Covers:** REQ-LIVE-006, REQ-LIVE-033

## [x] T-LIVE-14 — Template test strips `{n}`
`phrases.test.ts`: remove `{n}` before matching the upper-case G0 regex (the placeholder is lower case).
**Covers:** REQ-LIVE-005

## [x] T-LIVE-15 — New portrait fixture
The architect redrew `atlas-portrait.txt` (three-quarter view, 33 px). The fixture is not changed. `portrait.test.ts`:
golden table of all 11 rows (worked out by hand from the fixture), cyan visor cells in portrait rows 4 and 5
(columns 7 and 8; column 6 is the colour-change cell that repeats the red mosaic before it), margins, visor rows.
`pages.test.ts`: the same cells on page 400.
**Covers:** REQ-LIVE-025, REQ-LIVE-026

## [x] T-LIVE-16 — Page 100: bust crop, row 19 empty
Tests first (`pages.test.ts`): the portrait on page 100 is the first 7 rows on rows 12–18; row 19 is all 0x20 and rows
19–23 hold no portrait cell; the caption stays beside it. Implement in `buildLiveIndexPage` (`INDEX_PORTRAIT_ROWS`,
`INDEX_CHANNEL_ROW`). The TV writes the visitor's channel line on row 19.
**Covers:** REQ-LIVE-023, REQ-LIVE-031

## [x] T-LIVE-17 — `GET /api/decisions/:num` answers 204 without a decision
Tests first (`apps/mcp/test/decisions-get.http.test.ts`): a well-formed number with no decision gives `204` and an
empty body; a page with a decision still gives `200`; a malformed number gives `404`. Implement in `http.ts`; add
the route to `.kiro/specs/mcp-contract/design.md`. The TV is not touched.
**Covers:** REQ-LIVE-032

## [x] T-LIVE-18 — Privacy tests re-checked against the model fix
Reviewed `privacy.prop.test.ts`, `privacy.test.ts` and `test-support/page-tools.ts` (read only, no change).
`rowText` now returns digits and `!` after an alpha colour on portrait rows; `pageWords` takes letters only, so the
vocabulary check is unchanged, and the forbidden-value check (`IGOR`, `12000`, `HTTPS`, ...) sees a few more cells
that no template can produce. The counter check reads rows 17 and 18 of page 403, which have no mosaics. By reading,
they still hold; they have not been run (no shell).
**Covers:** REQ-LIVE-P02, REQ-LIVE-P03

## [x] T-LIVE-19 — Portrait v2: wider, front view, blue visor (architect, after review)
The review of the v4 screenshots found the three-quarter portrait unreadable ("a red blob with a thin white strip").
The architect redrew the fixture at 14 cells × 12 rows (28 × 36 px), added `B` (blue) to the alphabet, widened the
reserved columns to 15 (side text ≤ 25 cells), moved the bust on page 100 to rows 11–18 (8 rows, row 19 stays free
for the TV's channel line), regenerated the golden table and rewrote the portrait/page tests (hair on both sides,
white face cols 5–9, blue visor row, teal top). Checked by eye at 1× on the TV.
**Covers:** REQ-LIVE-025, REQ-LIVE-026
