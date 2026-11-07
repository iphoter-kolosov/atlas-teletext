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
WHEN `replay(script)` is called, THE SYSTEM SHALL feed the script's events through the editor (`@atlas/editor`)
with an injected clock, and SHALL NOT call `Date.now`, `Math.random`, or any other source of nondeterminism.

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
interruption, not be held back for a reason other than budget/gap. A `critical` event SHALL always appear as
an interruption (REQ-AB-006) and SHALL NEVER be held back.

### REQ-SB-019 — walk the day in time (the fix for "one interruption all day")
THE replay SHALL NOT decide the whole day at a single instant. It SHALL walk the merged events **in the order
they arrived** (ascending `receivedAt`, ties broken by `dedupeKey` for a total order) and SHALL decide each
merged event at **its own arrival time** (the earliest `receivedAt` across the merged sources), carrying the
interrupts already issued forward as the policy's `priorInterrupts`. This way the daily budget and the minimum
gap play out across the day as they would live — not all competing at one `now`, where the gap would block
everything after the first — and the critical bypass (REQ-AB-006) reaches the owner even when the budget is
spent or the gap is open. The walk SHALL remain deterministic (REQ-SB-006): same script → same interrupts,
same counters, same bytes.

---

## 3. Pages

### REQ-SB-010
THE SYSTEM SHALL lay out its pages with the existing page builder (`@atlas/teletext` `PageBuilder`), so no
row exceeds 40 cells, every page is 24 usable rows plus the header, and every page round-trips through
`.tti`.

### REQ-SB-011
THE SYSTEM SHALL produce page **300 "A day in the sandbox"**: a histogram of the scripted day grouped into
**twelve two-hour groups** (`00-02`, `02-04`, … `22-24`), so the whole 24-hour day fits in the 23 body rows.
The group of an event is derived from `receivedAt - dayStart` (never a clock) and clamped into `[0, 11]`, so
the histogram bars SHALL sum to exactly the number of scripted events — nothing falls off the page.

### REQ-SB-012
THE SYSTEM SHALL produce page **301 "Before / after"** for the scripted day showing three counts that add up:
the **before** count (every accepted event is one ask), the **after** count (asks that broke through the
budget), and **"waited for the page"** = before − after (every accepted ask that did not interrupt). The page
SHALL make the identity visible (`before = after + waited`). There SHALL NOT be a separate "held back" line: a
held-back ask is simply one that waited, so counting it separately would double-count.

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

### REQ-SB-020 — hand-computed timeline and day-script guards
THE test suite SHALL include (a) a small, hand-authored script with events at known times whose expected
interrupt/wait outcome is computed from the rules (REQ-AB-002/006), not read back from the code, proving that
more than one interruption happens across a day, that the gap and budget hold back the right non-critical
events, and that a critical event breaks through a spent budget; and (b) assertions on the real day-script
fixture that every critical event's dedupeKey is among the interrupts, that `after` is at least the number of
critical events, and that the page-300 histogram sums to the scripted event count (REQ-SB-011).
