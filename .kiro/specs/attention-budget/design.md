# Design: attention-budget (`packages/editor`)

## Overview

`packages/editor` is a **pure, deterministic** TypeScript library — the editorial desk. It takes a batch of
agent events plus an urgency policy plus the current time, and returns pages, interrupts, and a held-back
report. It performs no I/O and never reads the clock; `now` is always a parameter.

It depends on `@atlas/teletext` (through its public `index.ts`) for the `PageBuilder`, `encodeTti`, and page
types. It depends on nothing else at runtime.

Pipeline (all pure functions):

```
events ──validate──▶ accepted ──merge(dedupeKey)──▶ merged ──order──▶ queued
                                                                        │
                                            ┌───────────────────────────┤
                                            ▼                           ▼
                                   decideInterrupts(policy, now)   layoutMagazines(builder)
                                            │                           │
                                            ▼                           ▼
                                   interrupts + heldBack          TeletextPage[] (+ page 100)
```

---

## Module layout

```
packages/editor/
  src/
    event.ts           Event + MergedEvent types, validateEvent()
    merge.ts           mergeByDedupeKey()
    order.ts           orderQueue() — the total order (REQ-Q-001)
    policy.ts          UrgencyPolicy type, urgencyRank, decideInterrupts()
    layout.ts          layoutMagazines(), buildIndexPage() — uses @atlas/teletext PageBuilder
    desk.ts            runDesk() — the one public entry: ties the pipeline together
    errors.ts          typed reason-code union (mirrors teletext errors.ts style)
    index.ts           public re-exports
    test-support/
      arbitraries.ts   fast-check arbitraries (eventArb, policyArb) — non-test module
  src/
    event.test.ts
    merge.test.ts            merge.prop.test.ts
    order.test.ts            order.prop.test.ts
    policy.test.ts           policy.prop.test.ts
    layout.test.ts           layout.prop.test.ts
    desk.test.ts             desk.prop.test.ts   (the E1..E6 properties live here)
  package.json
  tsconfig.json
  vitest.config.ts
```

Property suites import arbitraries from `test-support/arbitraries.ts` (the lesson from teletext-format: a
shared non-test module so each `describe` registers once).

---

## Data types

```ts
export type Kind = "decision" | "money" | "overnight" | "people" | "shop" | "system";
export type Urgency = "low" | "normal" | "high" | "critical";
export type ColourKey = "red" | "green" | "yellow" | "cyan";

export interface DecisionRequest {
  readonly actionId: string;
  readonly prompt: string;
  readonly options: readonly { key: ColourKey; label: string }[]; // ≤ 4
}

export interface AgentEvent {
  readonly id: string;
  readonly agent: string;
  readonly kind: Kind;
  readonly title: string;
  readonly body: string;
  readonly urgency: Urgency;
  readonly deadline: number | null;   // epoch ms
  readonly dedupeKey: string;
  readonly receivedAt: number;        // epoch ms, caller-supplied (determinism)
  readonly decision?: DecisionRequest;
}

export interface MergedEvent {
  readonly dedupeKey: string;
  readonly count: number;
  readonly kind: Kind;
  readonly title: string;             // newest
  readonly body: string;              // newest
  readonly urgency: Urgency;          // highest
  readonly deadline: number | null;   // earliest non-null, else null
  readonly receivedAt: number;        // newest (for ordering stability)
  readonly sourceIds: readonly string[]; // every source id, sorted ascending
  readonly decision?: DecisionRequest;   // from the newest event that had one
}

export interface UrgencyPolicy {
  readonly maxInterruptionsPerDay: number;
  readonly interruptThreshold: Urgency;
  readonly minGapMs: number;
  readonly dayStart: number;          // epoch ms of the start of "today"
  readonly priorInterrupts: readonly number[]; // epoch ms of interrupts already issued today
}

export type HeldReason = "BUDGET_EXHAUSTED" | "GAP_NOT_ELAPSED" | "BELOW_THRESHOLD";

export interface Interrupt {
  readonly eventDedupeKey: string;
  readonly pageNumber: string;        // where to open, e.g. "101"
  readonly at: number;                // when it is allowed to fire (epoch ms)
}

export interface HeldBack {
  readonly eventDedupeKey: string;
  readonly reason: HeldReason;
}

export interface DeskResult {
  readonly pages: readonly TeletextPage[];   // includes page 100
  readonly interrupts: readonly Interrupt[];
  readonly heldBack: readonly HeldBack[];
}

export type EditorErrorCode =
  | "EVENT_MISSING_FIELD" | "EVENT_BAD_KIND" | "EVENT_BAD_URGENCY"
  | "EVENT_BAD_DECISION" | "POLICY_INVALID";
```

`urgencyRank: Record<Urgency, number>` = low 0, normal 1, high 2, critical 3.

---

## `event.ts` — validation

`validateEvent(raw: unknown): Result<AgentEvent, EditorError>`.

Strict boundary (agents send JSON through MCP): every required field present and well-typed; `kind` and
`urgency` in their sets; `deadline` is `null` or a finite number; `decision.options` length ≤ 4 and each key a
distinct `ColourKey`. Any failure → a reason code; never a partial accept. Batch validation collects per-event
results so one bad event does not drop the rest (REQ-EV-003).

---

## `merge.ts` — merge by dedupe key

`mergeByDedupeKey(events: readonly AgentEvent[]): readonly MergedEvent[]`

Group by `dedupeKey`. For each group:
- `count` = group size.
- newest = max by `(receivedAt, id)`; `title`/`body`/`decision` taken from newest (decision from newest event
  that actually has one).
- `urgency` = max by `urgencyRank`.
- `deadline` = min of non-null deadlines, else null.
- `sourceIds` = all ids, sorted ascending.
- `kind` = kind of the newest (events sharing a dedupeKey are expected to share a kind; if they differ, newest
  wins and this is noted — a future validation could reject mixed kinds).

Idempotent because a `MergedEvent` fed back as an event-like with the same `dedupeKey` reproduces itself.
Order-independent because every reducer (max, min, set union) is commutative and associative, and ties are
broken by stable, value-based keys (`id`) — never by input position.

---

## `order.ts` — the total order

`orderQueue(merged: readonly MergedEvent[]): readonly MergedEvent[]`

Comparator (REQ-Q-001), applied in order until one differs:
1. `deadline` ascending, null last.
2. `urgencyRank` descending.
3. `receivedAt` ascending.
4. `dedupeKey` ascending (final tiebreak → total order; dedupeKey is unique per merged event).

---

## `policy.ts` — interruption decision

`decideInterrupts(queued, policy, now): { interrupts, heldBack }`

Walk `queued` in order. Maintain `issued` = `[...policy.priorInterrupts]` and `lastAt` = max(issued) or
`-Infinity`.

For each event:
- If `urgencyRank(urgency) < urgencyRank(interruptThreshold)` → not eligible (it simply waits on a page; it is
  only added to `heldBack` with `BELOW_THRESHOLD` if it would otherwise have been eligible by deadline — see
  note). 
- Else if `issued.length - priorCount >= maxInterruptionsPerDay` (today's budget spent) → `heldBack`
  `BUDGET_EXHAUSTED`.
- Else if `now - lastAt < minGapMs` → `heldBack` `GAP_NOT_ELAPSED`.
- Else → interrupt: record at `now`, push `now` into `issued`, set `lastAt = now`.

Determinism: single pass over a totally-ordered list with integer arithmetic; same inputs → same output.

**Note on BELOW_THRESHOLD reporting:** to keep REQ-PROP-E1 clean ("every event is on a page, interrupting, or
held-back with a reason"), events below threshold are *not* listed in heldBack — being on a page is their normal
destiny, not a hold-back. Held-back means "wanted to interrupt but couldn't." The property test for E1 counts a
page placement as the home for below-threshold events. `BELOW_THRESHOLD` is reserved for a future "explain why
this didn't interrupt" view and documented here so the reason code set is stable.

---

## `layout.ts` — magazines and pages

`layoutMagazines(queued, now): readonly TeletextPage[]` and `buildIndexPage(summary): TeletextPage`.

Kind → magazine first page: decision 101, money 200, overnight 300, people 400, shop 500, system 800. (Page 100
is the index.) Within a magazine, events fill rows 1–23; row 0 is the header, row 24 is Fastext.

Each event occupies a fixed block of rows (title row + wrapped body rows). A `writeWrapped(builder, text)`
helper wraps text to ≤ 40 cells per row **through the builder**, so `ROW_OVERFLOW` can never surface: it slices
the string at a 40-cell boundary (counting attribute cells it inserts) and continues on the next row. When a
magazine's rows 1–23 are full, a new subpage of the same page number starts; events continue in queue order.

Decision events (magazine 1xx): the four `options` are written on row 24 with their colour attributes, and the
page's six Fastext links are set so red/green/yellow/cyan point to the follow-up pages (or, in the MVP, to a
decision-confirmation page number derived from `actionId`). Links beyond the option count are `ABSENT_LINK`.

`buildIndexPage` writes page 100: one line per magazine with the waiting count and the first page to dial,
matching the existing `apps/tv/fixtures/100.tti` layout so the TV renders it identically.

All builder calls are checked; a returned error is a programming bug (the wrapper guarantees no overflow) and is
thrown with the reason code, never swallowed.

---

## `desk.ts` — the entry point

```ts
export function runDesk(
  rawEvents: readonly unknown[],
  policy: UrgencyPolicy,
  now: number
): Result<DeskResult, EditorError>;
```

1. `validateEvent` each raw event; collect accepted + rejections. (Rejections are returned as part of the error
   channel only if *all* fail; otherwise accepted events proceed and rejected ids are surfaced in a future
   `rejected` list — for the MVP a single bad event yields a per-event error without dropping the batch.)
2. `mergeByDedupeKey`.
3. `orderQueue`.
4. `decideInterrupts(policy, now)`.
5. `layoutMagazines` + `buildIndexPage`.
6. Assemble `DeskResult`.

Deterministic end to end: no randomness, no clock reads, no I/O.

---

## Property-test strategy (E1–E6)

| Property | File | Arbitraries | Check |
|---|---|---|---|
| E1 no event lost | desk.prop.test.ts | eventArb[] | every id appears once across pages(sourceIds)/interrupts/heldBack-or-page |
| E2 merge idempotent | merge.prop.test.ts | eventArb[] | merge(merge(x)) == merge(x) |
| E3 order-independent | merge.prop.test.ts | eventArb[] + permutation | merge(perm(x)) == merge(x) |
| E4 budget never exceeded | policy.prop.test.ts | eventArb[] + policyArb | #interrupts ≤ max; gaps ≥ minGap; urgency ≥ threshold |
| E5 ordering holds | order.prop.test.ts | eventArb[] | pages list events in the REQ-Q-001 total order |
| E6 pages encode validly | layout.prop.test.ts | eventArb[] | decodeTti(encodeTti(page)) == page; no row > 40 cells |

---

## Out of scope

- Persistence of interrupts across days (the policy carries `priorInterrupts` in; the caller persists them).
- Real notification delivery — the desk only *marks* interrupts; the MCP/TV layer delivers them.
- Seal verification of decisions — that is the `seal` spec; the desk only carries the `decision` payload through.
- National character subsets — events are authored in the English G0 subset for the MVP.
