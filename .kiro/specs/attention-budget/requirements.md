# Requirements: attention-budget

Package: `packages/editor` — the "editorial desk". Pure TypeScript, no I/O, deterministic.
Time is always passed in as a parameter; the desk never reads the clock itself.

This is the core idea of Atlas Teletext (see `.kiro/steering/product.md`): agents never interrupt the
human. They hand **events** to the desk, and the desk decides what becomes a page and what — rarely —
may interrupt. Nothing is ever silently dropped.

Pages are produced through the `@atlas/teletext` `PageBuilder`, so no row can exceed 40 cells and every
page round-trips through `.tti`. The desk never emits raw rows.

Source of truth for teletext facts: `.kiro/steering/teletext-spec.md`.

---

## 1. Events in

### REQ-EV-001
WHEN an agent hands an event to the desk, THE SYSTEM SHALL accept a record with these fields:
`id` (string, unique), `agent` (string, the source agent), `kind` (one of the magazine kinds: `decision`,
`money`, `overnight`, `people`, `shop`, `system`), `title` (string), `body` (string), `urgency`
(one of `low`, `normal`, `high`, `critical`), `deadline` (epoch milliseconds or `null` for none),
`dedupeKey` (string), and an optional `decision` request (see REQ-EV-004).

### REQ-EV-002
WHEN an event is accepted, THE SYSTEM SHALL also record the time it arrived (`receivedAt`, epoch ms,
passed in by the caller) so ordering and merging are deterministic and do not depend on wall-clock reads.

### REQ-EV-003
IF an event is missing a required field, or a field is out of its allowed set, THEN THE SYSTEM SHALL reject
that event with a machine-readable reason code (e.g. `EVENT_MISSING_FIELD`, `EVENT_BAD_KIND`,
`EVENT_BAD_URGENCY`) and SHALL NOT partially accept it. Rejection never loses other events in the same batch.

### REQ-EV-004
WHEN an event carries a decision request, THE SYSTEM SHALL accept `decision: { actionId, prompt, options }`
where `options` is a list of up to four coloured choices (`red`, `green`, `yellow`, `cyan`) each with a short
label. A decision event is routed to magazine 1xx regardless of its `kind`.

---

## 2. Merge by dedupe key

### REQ-MG-001
WHEN two or more accepted events share the same `dedupeKey`, THE SYSTEM SHALL merge them into a single
**merged event** rather than showing each one.

### REQ-MG-002
WHEN events are merged, THE SYSTEM SHALL keep a `count` equal to the number of source events, keep the
**newest** `title` and `body` (by `receivedAt`, ties broken by `id` ascending for determinism), and keep the
**highest** urgency and the **earliest** non-null `deadline` across the group.

### REQ-MG-003
WHEN events are merged, THE SYSTEM SHALL retain the `id` of every source event in a `sourceIds` list, so no
event is ever lost and the merge can be audited.

### REQ-MG-004
Merging SHALL be **idempotent** (merging an already-merged set changes nothing) and **order-independent**
(the merged result does not depend on the order the events were handed in).

---

## 3. Queue order

### REQ-Q-001
WHEN the desk orders merged events for display, THE SYSTEM SHALL sort by `deadline` ascending (null deadlines
last), then by `urgency` descending (`critical` > `high` > `normal` > `low`), then by `receivedAt` ascending,
then by `id` ascending. The order SHALL be a total order (deterministic, no ties left unresolved).

---

## 4. Attention budget and interruption

### REQ-AB-001
THE SYSTEM SHALL accept an **urgency policy** as input: a daily interruption limit (`maxInterruptionsPerDay`,
a non-negative integer), a minimum urgency that is allowed to interrupt (`interruptThreshold`, e.g. `critical`),
and a minimum spacing between interruptions (`minGapMs`, a non-negative integer — "one interrupt per window").

### REQ-AB-002
WHEN the desk decides interruptions for a window, THE SYSTEM SHALL mark a **non-critical** event as an
**interrupt** only if ALL of: its urgency ≥ `interruptThreshold`; the number of interrupts already issued today
is below `maxInterruptionsPerDay`; and at least `minGapMs` has elapsed since the previous interrupt. Everything
else waits on a page. (Critical events are governed by REQ-AB-006.)

### REQ-AB-003
THE SYSTEM SHALL never issue more than `maxInterruptionsPerDay` **non-critical** interrupts for a given day,
regardless of how many non-critical events qualify. Critical interrupts (REQ-AB-006) are not bounded by this
limit, so the total number of interrupts in a day MAY exceed `maxInterruptionsPerDay` by the number of critical
events, and never otherwise.

### REQ-AB-004
WHEN a **non-critical** event qualifies on urgency but is held back by the limit or the gap, THE SYSTEM SHALL
record it in a **held-back report** with a reason code (`BUDGET_EXHAUSTED`, `GAP_NOT_ELAPSED`, or
`BELOW_THRESHOLD`) and the event id. Nothing is silently dropped: every accepted event is either on a page,
interrupting, or in the held-back report with a reason. A critical event (REQ-AB-006) is never held back.

### REQ-AB-005
THE SYSTEM SHALL be deterministic: the same events, same policy, same `now` produce the same interrupts and the
same held-back report.

### REQ-AB-006 — critical always breaks through
WHEN an event's urgency is `critical`, THE SYSTEM SHALL mark it as an **interrupt** regardless of the daily
budget (`maxInterruptionsPerDay`) and regardless of the minimum gap (`minGapMs`). A critical event is the one
thing the owner must never miss, so neither a spent budget nor an open gap may hold it back, and a critical
event SHALL NEVER appear in the held-back report. A fired critical interrupt still records its time, so it
advances the gap and spends a slot the way any interrupt does for the *next* event's budget/gap arithmetic —
it simply cannot itself be refused. (Implication of REQ-AB-003: the daily cap bounds only non-critical
interrupts; critical events are additive on top.) A critical event below `interruptThreshold` is impossible,
because `critical` is the highest urgency, so a valid threshold is always ≤ critical.

---

## 5. Magazine layout

### REQ-ML-001
WHEN the desk lays merged events into pages, THE SYSTEM SHALL map kinds to magazines per `product.md`:
`decision` → 1xx, `money` → 2xx, `overnight` → 3xx, `people` → 4xx, `shop` → 5xx, `system` → 8xx. Page `100`
is the index and is produced separately (see REQ-ML-004).

### REQ-ML-002
WHEN more events fall in one magazine than fit on one page, THE SYSTEM SHALL place the overflow on **subpages**
of the same page number, in queue order (REQ-Q-001), filling each subpage before starting the next.

### REQ-ML-003
WHEN a page or row is built, THE SYSTEM SHALL use the `@atlas/teletext` `PageBuilder`; IF any text would exceed
40 cells, THE SYSTEM SHALL truncate or wrap it through the builder so the builder never returns `ROW_OVERFLOW`.
No raw rows are emitted.

### REQ-ML-004
WHEN the desk produces output, THE SYSTEM SHALL also produce an index page `100` that lists, per magazine, how
many items are waiting and the first page number to dial, matching the existing `100.tti` layout.

### REQ-ML-005
WHEN a decision event is laid out, THE SYSTEM SHALL render its coloured options on the Fastext prompt row (row
24) and set the page's Fastext links so the four colour keys map to the decision options.

---

## 6. Output shape

### REQ-OUT-001
WHEN the desk runs, THE SYSTEM SHALL return a result containing: the list of built `TeletextPage`s (including
page 100), the list of interrupts (each with the event id, page number to open, and reason it was allowed), and
the held-back report (REQ-AB-004). The result is a pure value; the desk performs no I/O.

### REQ-OUT-002
THE SYSTEM SHALL expose its public API through `packages/editor/src/index.ts` only; apps depend on it through
that entry point (per `structure.md`).

---

## 7. Correctness properties

### REQ-PROP-E1 (no event lost)
FOR ALL accepted events: every event id appears exactly once in exactly one of — a page (via a merged event's
`sourceIds`), an interrupt, or the held-back report.

### REQ-PROP-E2 (merge idempotent)
FOR ALL event sets: merging the set, then merging the result again, yields an equal merged set.

### REQ-PROP-E3 (merge order-independent)
FOR ALL event sets and all permutations of them: the merged result is equal.

### REQ-PROP-E4 (budget bounds the non-critical interrupts)
FOR ALL event sets and policies: the number of **non-critical** interrupts is ≤ `maxInterruptionsPerDay`;
consecutive **non-critical** interrupts are at least `minGapMs` apart; every interrupt has urgency ≥
`interruptThreshold`; and every **critical** event at/above threshold interrupts (REQ-AB-006). The total
interrupt count is therefore ≤ `maxInterruptionsPerDay` + (number of critical interrupts).

### REQ-PROP-E5 (ordering holds)
FOR ALL event sets: the events on pages appear in the total order of REQ-Q-001.

### REQ-PROP-E6 (every page encodes validly)
FOR ALL produced pages: `decodeTti(encodeTti(page))` equals the page, and no row exceeds 40 cells.
