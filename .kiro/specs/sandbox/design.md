# Design: sandbox (`apps/sandbox`)

## Overview

`apps/sandbox` is a small, **deterministic** app that replays one scripted fictional day of a company of
agents through the editorial desk and turns the result into teletext pages. It exists so a judge can watch
what the attention budget changes — the gap between "every agent ask is an interruption" (before) and "what
actually breaks through the budget" (after) — without touching anything real.

It is packaged as the workspace package `@atlas/sandbox` with a public `src/index.ts`, so the MCP server can
import it and seed its pages into the showcase channel at start (REQ-SB-015). It depends only on the pure
packages through their public `index.ts`:

- `@atlas/editor` — `runDesk`, `AgentEvent`, `UrgencyPolicy`, `DeskResult`.
- `@atlas/teletext` — `PageBuilder`, `encodeTti`, `TeletextPage`.

`replay` performs no I/O and reads no clock. Time is the fixed `now` passed into `runDesk`, derived from the
script, never `Date.now`. There is no randomness anywhere.

```
day-script.json ─load─▶ ReplayScript ─replay(script)─▶ ReplayResult { pages, interrupts, before, after, heldBack }
real-...-2026-10.json ─load─▶ RealWeek ──────────────────────────────┐
                                                                      ▼
                             pages 300 / 301 / 302  ◀── page builders (PageBuilder)
```

---

## Module layout

```
apps/sandbox/
  fixtures/
    real-interruptions-2026-10.json   given, immutable (REQ-SB-001)
    day-script.json                   scripted fictional day, ~60 events (REQ-SB-002/003)
  src/
    index.ts        public API: replay, loadScript, loadRealWeek, buildSandboxPages, SANDBOX_* consts
    script.ts       ReplayScript / RealWeek types + loaders (pure parse + validate)
    replay.ts       replay(script): feeds events through runDesk with the injected clock
    pages.ts        buildDayPage(300), buildBeforeAfterPage(301), buildRealWeekPage(302)
    export.ts       writeTti(pages, dir): CLI entry for the `export` script (the only I/O module)
    *.test.ts, *.prop.test.ts
  out/              generated .tti exports (gitignored); created by the export script
```

Only `export.ts` touches the filesystem. `script.ts` loaders take already-parsed JSON (the fixtures are
imported as data), so `replay` and the page builders stay pure and testable with `:memory:`-style inputs.

---

## Data shapes

### ReplayScript (fictional day)

```ts
interface ReplayScript {
  readonly fictional: true;          // REQ-SB-003 — label in the file
  readonly label: string;            // human description
  readonly dayStart: number;         // epoch ms, start of the scripted day (00:00)
  readonly now: number;              // epoch ms, the fixed "current time" of the replay
  readonly policy: UrgencyPolicy;    // the attention-budget policy for the day
  readonly events: readonly AgentEvent[]; // ~60 events, each REQ-EV-001 shaped, with fixed receivedAt
}
```

The loader validates `fictional === true` and that every event passes `@atlas/editor`'s `validateEvent`
(so a malformed script fails fast rather than silently dropping events).

### RealWeek (real totals)

```ts
interface RealDay {
  readonly day: string;
  readonly signatureRequests: number;
  readonly byKind: Readonly<Record<string, number>>;
  readonly maxRepeatsOfOneAction: number;
  readonly humanHandCalls: number;
  readonly secretAsks: number;
  readonly emptyAgentAsks: number;
}
interface RealWeek { readonly source: string; readonly days: readonly RealDay[]; }
```

The loader reads the fixture as-is and never mutates it (REQ-SB-001).

### ReplayResult

```ts
interface ReplayResult {
  readonly pages: readonly TeletextPage[];      // 300, 301, 302 (and the desk's own pages are available)
  readonly interrupts: readonly Interrupt[];    // those that passed the budget (after)
  readonly before: number;                      // every accepted event = one interruption
  readonly after: number;                       // interrupts.length
  readonly heldBack: readonly HeldBack[];        // would-be interrupts held by budget/gap/threshold
  readonly desk: DeskResult;                    // the raw desk result, for tests
}
```

- `before` = number of **accepted** events (the desk's `rejected` are excluded; a rejected event was never
  a valid interruption). This is the "if every ask broke through" baseline.
- `after` = `interrupts.length`. By construction `after ≤ before` (REQ-SB-008): every interrupt comes from
  an accepted, queued event, and merging only reduces the count.

---

## replay(script)

```ts
function replay(script: ReplayScript): ReplayResult
```

1. Call `runDesk(script.events, script.policy, script.now)` — the single deterministic pass
   (validate → merge → order → decideInterrupts → layout). No clock, no randomness.
2. If `runDesk` fails (every event invalid), throw with the reason code — a scripted day is authored, so a
   total failure is a bug, not a runtime condition. (Individual rejects are kept in `desk.rejected`.)
3. `before` = `desk` accepted count. Because `runDesk` does not expose the accepted array directly, the
   count is `script.events.length - desk.rejected.length`.
4. `after` = `desk.interrupts.length`; `heldBack` = `desk.heldBack`.
5. Build pages 300/301/302 from the script, the desk result, and the real week (passed in or loaded by the
   caller for page 302). Return `{ pages, interrupts, before, after, heldBack, desk }`.

Determinism (REQ-SB-006): `runDesk` is already deterministic; the page builders read only the inputs; no
step reads the clock or randomness. Replaying the same `script` twice therefore yields identical pages, so
`encodeTti` of each page is byte-identical.

---

## Pages

All pages are built with `PageBuilder` (REQ-SB-010) and kept within row 0 (header) + rows 1–23 (body) +
row 24 (Fastext). Text is sanitised to G0 (0x20–0x7F) before writing, so no non-G0 glyph or control code can
reach a cell (REQ-SB-014). Column width is capped at 39 after a one-cell colour attribute.

### Page 300 — "A day in the sandbox" (REQ-SB-011)

Header row 0: `300  A DAY IN THE SANDBOX`. A per-hour histogram of the scripted day: for each hour
`00..23` that has at least one event, a row `HH  nn  <bar>` where `nn` is the count and `<bar>` is a run of
block characters (G0 `#`), capped so the row fits in 40 cells. The hour is derived from
`(event.receivedAt - script.dayStart)` so it does not read the clock.

### Page 301 — "Before / after" (REQ-SB-012)

Header row 0: `301  BEFORE / AFTER`. Lines: the before count, the after count, the number held back, and a
one-line note on what the budget did (e.g. "budget kept N asks off your phone"). All integers, no claims
about the real fixture.

### Page 302 — "Real week" (REQ-SB-013)

Header row 0: `302  REAL WEEK`. A label line making clear these are **real totals of agents asking the
owner** (not editor output), then one row per day: `MM-DD  sig=NN hand=NN`. The source string from the
fixture is shown (sanitised, wrapped) so the provenance is visible. No line claims the editor ran on these
numbers.

---

## Showcase seeding (REQ-SB-015/016)

`apps/mcp` adds `@atlas/sandbox` as a workspace dependency. `demoSeedPages` (engine.ts) calls
`buildSandboxPages()` (which loads both fixtures, runs `replay`, and returns pages 300/301/302) and includes
them in the seed set. This runs inside `seedOnce`, i.e. at seed time, not on a timer. The index page 100 is
built with an explicit list of every showcase page — 101, 150, 199, 300, 301, 302 — rather than only the
desk's queued pages, so the judge can dial any of them.

To keep the MCP server out of the filesystem, `buildSandboxPages()` imports the two fixtures as JSON data
(no disk read at seed time); only the `export` CLI writes files.

---

## Export (REQ-SB-017)

`export.ts` is a tiny CLI wired as the `export` package script
(`node --import tsx src/export.ts`). It builds pages 100, 101, 300, 301, 302 (100 and 101 via the same
builders the MCP seed uses, re-exported from `@atlas/mcp` through a small pure helper, or rebuilt locally to
avoid an app→app import for 100/101), encodes each with `encodeTti`, and writes `apps/sandbox/out/<num>.tti`.
`out/` is created if missing and is gitignored.

Design note on 100/101: to avoid importing `@atlas/mcp` from `@atlas/sandbox` (which would reverse the seed
dependency and create a cycle), the sandbox export builds its own 100 (index listing the showcase pages) and
101 (a representative sealed-decision page) using `@atlas/editor`/`@atlas/teletext` directly. These are
export artefacts for the vbit2 loader, not the live showcase pages (those are still built and seeded by
`@atlas/mcp`), so a small divergence in seal code is acceptable and documented.

---

## Determinism & purity summary

- No `Date.now`, no `Math.random` anywhere in `src` except nothing — the export CLI uses only fixed data.
- `replay` and the page builders are pure functions of their inputs.
- The real fixture is read-only; the scripted fixture carries `fictional: true`.
- Every page goes through `PageBuilder`, so the 40-cell and G0 guarantees are enforced by the builder, and
  `encodeTti` round-trips each page.
