# Design: sandbox (`apps/sandbox`)

## Overview

`apps/sandbox` is a small, **deterministic** app that replays one scripted fictional day of a company of
agents through the editorial desk and turns the result into teletext pages. It exists so a judge can watch
what the attention budget changes — the gap between "every agent ask is an interruption" (before) and "what
actually breaks through the budget" (after) — without touching anything real.

It is packaged as the workspace package `@atlas/sandbox` with a public `src/index.ts`, so the MCP server can
import it and seed its pages into the showcase channel at start (REQ-SB-015). It depends only on the pure
packages through their public `index.ts`:

- `@atlas/editor` — `decideInterrupts`, `mergeByDedupeKey`, `runDesk`, `AgentEvent`, `MergedEvent`,
  `UrgencyPolicy`, `DeskResult`, `Interrupt`, `HeldBack`.
- `@atlas/teletext` — `PageBuilder`, `encodeTti`, `TeletextPage`.

`replay` performs no I/O and reads no clock. The only times it uses are the events' own `receivedAt` values
and the script's `now`, never `Date.now`. There is no randomness anywhere.

```
day-script.json ─load─▶ ReplayScript ─replay(script)─▶ ReplayResult { pages, interrupts, before, after, waited, heldBack }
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
    replay.ts       replay(script): walks the day in time, deciding each merged event at its arrival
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
  readonly pages: readonly TeletextPage[];      // 300, 301, 302
  readonly interrupts: readonly Interrupt[];    // those that passed the budget (after), in fired order
  readonly heldBack: readonly HeldBack[];        // would-be interrupts held by budget/gap
  readonly before: number;                      // every accepted event = one interruption
  readonly after: number;                       // interrupts.length
  readonly waited: number;                       // before - after (accepted asks that did not interrupt)
  readonly desk: DeskResult;                    // the end-of-day desk result, for layout and tests
}
```

- `before` = number of **accepted** events (the desk's `rejected` are excluded; a rejected event was never
  a valid interruption). This is the "if every ask broke through" baseline.
- `after` = `interrupts.length`. By construction `after ≤ before` (REQ-SB-008): every interrupt comes from a
  distinct merged event, and a merged event has at least one accepted source.
- `waited` = `before - after`, the asks that did not interrupt (page 301's third count; `before = after +
  waited`).

---

## replay(script) — walking the day in time (REQ-SB-019)

```ts
function replay(script: ReplayScript, realWeek: RealWeek): ReplayResult
```

The old implementation called `runDesk(events, policy, script.now)` once, deciding the whole day at the
end-of-day instant. Every eligible event then competed at a single `now`, so after the first interrupt the
minimum gap (`now - lastAt < minGapMs`) blocked every other candidate and the day produced exactly one
interruption. That is the bug the architect found.

The fix walks the day:

1. `merged = mergeByDedupeKey(script.events)`.
2. For each merged event, compute its **arrival** = the earliest `receivedAt` across its `sourceIds` (when it
   first appeared). Sort the merged events by `(arrival asc, dedupeKey asc)` — a total order, so the walk is
   deterministic and byte-stable (REQ-SB-006).
3. Walk in that order with a running `priorInterrupts` list (seeded from `policy.priorInterrupts`). For each
   merged event call `decideInterrupts([m], { ...policy, priorInterrupts }, arrival)` — i.e. decide **this**
   event at **its own** arrival time, carrying forward every interrupt issued so far. Because each merged
   event is decided exactly once, a prior interrupt is never double-counted against the budget; the gap and
   budget play out across the day; the critical bypass (REQ-AB-006) fires even when the budget is spent.
   Append any interrupt's `at` to `priorInterrupts` and collect interrupts / held-back entries.
4. Run one end-of-day `runDesk(script.events, policy, script.now)` to get `desk` (pages + `rejected`) for the
   page layout and the reachability tests. Its own interrupt decision is NOT used — the walk is the source of
   truth for interrupts/heldBack.
5. `before = script.events.length - desk.rejected.length`; `after = interrupts.length`;
   `waited = before - after`. Build pages 300/301/302 and return.

Determinism (REQ-SB-006): merge is order-independent, the arrival sort is a total order, `decideInterrupts`
is a pure function, and the page builders read only the inputs. Replaying the same `script` twice yields
identical pages, so `encodeTti` of each page is byte-identical.

---

## Pages

All pages are built with `PageBuilder` (REQ-SB-010) and kept within row 0 (header) + rows 1–23 (body) +
row 24 (Fastext). Text is sanitised to G0 (0x20–0x7F) before writing, so no non-G0 glyph or control code can
reach a cell (REQ-SB-014). Column width is capped at 39 after a one-cell colour attribute.

### Page 300 — "A day in the sandbox" (REQ-SB-011)

Header row 0: `300  A DAY IN THE SANDBOX`. A histogram of the scripted day in **twelve two-hour groups**
(`00-02` … `22-24`), one row per group: `HH-EE  nn <bar>` where `nn` is the count and `<bar>` is a run of
block characters (G0 `#`), capped so the row fits in 40 cells. The group is derived from
`(event.receivedAt - script.dayStart)` (never a clock) and clamped into `[0, 11]`. Because all twelve groups
fit in the 23 body rows and every event is clamped into a group, the bars sum to exactly the event count —
the earlier defect (hours after 20 fell off, so the page summed to 56 of 60) is gone. `eventsPerTwoHourGroup`
is exported so a test can assert the sum equals `script.events.length`.

### Page 301 — "Before / after" (REQ-SB-012)

Header row 0: `301  BEFORE / AFTER`. Three counts that add up: `Before (every ask)`, `After (broke through)`,
and `Waited for the page` = before − after, plus the visible identity `Before = After + Waited` and a one-line
note on what the budget saved. There is no separate "held back" line: a held-back ask is simply one that
waited, so listing it as well would double-count (the earlier defect: Before 60, After 1, Held back 8 did not
add up).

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

- No `Date.now`, no `Math.random` anywhere in `src`.
- `replay` and the page builders are pure functions of their inputs.
- The real fixture is read-only; the scripted fixture carries `fictional: true`.
- Every page goes through `PageBuilder`, so the 40-cell and G0 guarantees are enforced by the builder, and
  `encodeTti` round-trips each page.
