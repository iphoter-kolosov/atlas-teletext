# Requirements: sandbox

App: `apps/sandbox` — a replayable "company of agents" day. A judge watches one scripted day of agents
asking the owner for things, without touching anything real, and sees what the attention budget changes:
how many interruptions there would be if every event broke through (before) versus how many actually pass
the budget (after).

Stack (from `.kiro/steering/tech.md`): TypeScript (strict), ESM, Node 22, pnpm workspace. Tests with
vitest + fast-check. The app is built from the pure packages through their public `index.ts` only
(per `structure.md`): events and the desk come from `@atlas/editor`; pages and `.tti` export come from
`@atlas/teletext`. No I/O inside `replay`; time is injected.

Source of truth for teletext facts: `.kiro/steering/teletext-spec.md`.

---

## 1. Inputs

### REQ-SB-001
THE SYSTEM SHALL read the real anonymised daily totals from
`apps/sandbox/fixtures/real-interruptions-2026-10.json` and SHALL NOT modify that file nor invent any
number for it. The file holds per-day totals of agents asking the owner (signature requests, by-kind
counts, repeats, hand calls, secret asks, empty asks); no names, amounts or content.

### REQ-SB-002
THE SYSTEM SHALL provide a scripted fictional day in `apps/sandbox/fixtures/day-script.json` of about 60
events across the kinds the product covers (shop, hiring/people, overnight/night shift, deploys/system,
money, decisions), with fixed timestamps and using the event shape of `packages/editor` (REQ-EV-001).

### REQ-SB-003
THE `day-script.json` file SHALL be labelled as fictional inside the file itself (a top-level field), so no
reader can mistake the scripted day for the real totals of REQ-SB-001.

---

## 2. Replay

### REQ-SB-004
WHEN `replay(script)` is called, THE SYSTEM SHALL feed the script's events through `runDesk` of
`@atlas/editor` with an injected clock, and SHALL NOT call `Date.now`, `Math.random`, or any other source
of nondeterminism.

### REQ-SB-005
THE output of `replay` SHALL include: the list of teletext pages produced for the day, the interruptions
that passed the attention budget, and two counters — a **before** count (every accepted event is one
interruption) and an **after** count (interruptions that passed the budget).

### REQ-SB-006
WHEN the same script is replayed twice, THE SYSTEM SHALL produce identical pages byte for byte (identical
`.tti` for every page), identical interruptions, and identical counters.

### REQ-SB-007
THE replay SHALL never silently drop a decision event: every `decision`-kind event in the script that
validates SHALL be reachable on a page in the output (counted by the desk, surfaced in the before count,
and either interrupting or held back — never vanished).

### REQ-SB-008
THE **after** count SHALL never exceed the **before** count.

### REQ-SB-009
WHEN an event's urgency meets the policy threshold and the budget and gap allow it, THE SYSTEM SHALL NOT
delay that interruption past the policy's limits; an urgent event that the policy admits SHALL appear as an
interruption at the replay time, not be held back for a reason other than budget/gap.

---

## 3. Pages

### REQ-SB-010
THE SYSTEM SHALL lay out its pages with the existing page builder (`@atlas/teletext` `PageBuilder`), so no
row exceeds 40 cells, every page is 24 usable rows plus the header, and every page round-trips through
`.tti`.

### REQ-SB-011
THE SYSTEM SHALL produce page **300 "A day in the sandbox"**: a timeline of the scripted day by hour (how
many events arrived each hour of the scripted day).

### REQ-SB-012
THE SYSTEM SHALL produce page **301 "Before / after"** for the scripted day: the before count, the after
count, and the number held back, so the judge sees what the budget changed.

### REQ-SB-013
THE SYSTEM SHALL produce page **302 "Real week"**: the per-day totals from the real fixture (REQ-SB-001),
labelled as real totals of agents asking the owner, with no claim that the editor already ran on them.

### REQ-SB-014
EVERY page the app produces (300, 301, 302) SHALL fit within 24 rows × 40 cells and use only G0 printable
characters (0x20–0x7F); no control code or non-G0 glyph shall reach a cell.

---

## 4. Showcase seeding

### REQ-SB-015
WHEN the MCP server seeds the showcase channel at start, THE SYSTEM SHALL run the replay then and seed
pages 300, 301 and 302 into the showcase channel, so the TV shows them with no setup. The replay SHALL run
at seed time, not on a timer.

### REQ-SB-016
THE showcase index page 100 SHALL list every showcase page: 101, 150, 199, 300, 301 and 302.

---

## 5. Export

### REQ-SB-017
THE SYSTEM SHALL provide a package script that writes a `.tti` export of pages 100, 101, 300, 301 and 302
to `apps/sandbox/out`, so the architect can load them in the independent vbit2 loader.

---

## 6. Tests

### REQ-SB-018
THE test suite SHALL prove, property-based where it fits: (a) the same script gives identical bytes twice
(REQ-SB-006); (b) no decision event is lost by the replay (REQ-SB-007); (c) the after count never exceeds
the before count (REQ-SB-008); (d) every page passes the page contract (REQ-SB-014); (e) urgent events the
policy admits are not delayed past the policy limit (REQ-SB-009).
