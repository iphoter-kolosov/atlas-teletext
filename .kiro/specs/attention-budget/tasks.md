# Tasks: attention-budget

Package: `packages/editor`. Each task ≤ 1 hour, test-first. All teletext output goes through
`@atlas/teletext`'s public `index.ts`; no raw rows, no invented control codes.

Status legend: `[ ]` not started, `[x]` done. All start unchecked — the architect reviews this spec
before any implementation.

---

## [ ] T-SETUP-01 — Scaffold `packages/editor`

- `package.json` (name `@atlas/editor`, `"type":"module"`, `"exports":"./src/index.ts"`, dep `@atlas/teletext`
  via `workspace:*`, devDeps vitest + fast-check matching the teletext package).
- `tsconfig.json` (strict, ESM, Node 22), `vitest.config.ts`.
- Empty `src/index.ts`, `src/errors.ts`, `src/event.ts`.
- Confirm `pnpm install` and `pnpm --filter @atlas/editor test` run (zero tests acceptable).

**Depends on:** nothing (teletext package already exists).

---

## [ ] T-ERR-01 — Error types

Define `EditorErrorCode` union and `EditorError` + `Result` (mirror teletext `errors.ts`).
Unit test: each code is a distinct string; `ok`/`err` helpers round-trip.

**Depends on:** T-SETUP-01

---

## [ ] T-EV-01 — Event types and `validateEvent`

Write `event.test.ts` first:
- A fully-valid event validates.
- Missing `id`/`title`/… → `EVENT_MISSING_FIELD`.
- `kind` outside the set → `EVENT_BAD_KIND`; `urgency` outside the set → `EVENT_BAD_URGENCY`.
- `decision.options` length 5 → `EVENT_BAD_DECISION`; duplicate colour keys → `EVENT_BAD_DECISION`.
- Batch with one bad event: the good events still validate (no batch-wide drop).

Implement `AgentEvent`, `DecisionRequest`, `validateEvent`. Export `urgencyRank`.

**Depends on:** T-ERR-01

---

## [ ] T-MG-01 — `mergeByDedupeKey`

Write `merge.test.ts` first:
- Two events, same key → one merged, `count=2`, newest title/body, highest urgency, earliest deadline.
- `sourceIds` contains both ids, sorted.
- Different keys → not merged.
- Decision taken from the newest event that has one.

Implement `mergeByDedupeKey`.

**Depends on:** T-EV-01

---

## [ ] T-MG-PROP-01 — Merge properties E2, E3

Write `merge.prop.test.ts` (+ `test-support/arbitraries.ts` with `eventArb`):
- E2: `merge(merge(x))` equals `merge(x)` (idempotent).
- E3: for any permutation, `merge(perm(x))` equals `merge(x)` (order-independent).

**Depends on:** T-MG-01

---

## [ ] T-ORD-01 — `orderQueue` total order

Write `order.test.ts` first:
- Earlier deadline sorts first; null deadline sorts last.
- Equal deadline → higher urgency first.
- Equal deadline + urgency → earlier `receivedAt` first.
- Final tiebreak by `dedupeKey` ascending.

Implement `orderQueue`.

**Depends on:** T-MG-01

---

## [ ] T-ORD-PROP-01 — Ordering property E5

Write `order.prop.test.ts`:
- E5: for any event set, `orderQueue` output is sorted by the REQ-Q-001 comparator (check each adjacent pair).

**Depends on:** T-ORD-01

---

## [ ] T-POL-01 — `decideInterrupts`

Write `policy.test.ts` first:
- Below threshold → never an interrupt, not in heldBack.
- At/above threshold, budget available, gap elapsed → interrupt at `now`.
- Budget spent → `BUDGET_EXHAUSTED`.
- Gap not elapsed → `GAP_NOT_ELAPSED`.
- `priorInterrupts` counts against the daily budget.

Implement `UrgencyPolicy`, `decideInterrupts`. Validate policy (`POLICY_INVALID` for negative limits/gap).

**Depends on:** T-ORD-01

---

## [ ] T-POL-PROP-01 — Budget property E4

Write `policy.prop.test.ts` (+ `policyArb`):
- E4: #interrupts ≤ `maxInterruptionsPerDay`; consecutive interrupts ≥ `minGapMs` apart; every interrupt has
  urgency ≥ `interruptThreshold`.

**Depends on:** T-POL-01

---

## [ ] T-LAY-01 — `writeWrapped` and single-event block

Write `layout.test.ts` first:
- `writeWrapped(builder, text)` with a 60-char string → two rows, neither exceeds 40 cells, builder never
  returns `ROW_OVERFLOW`.
- One event lays a title row + body rows in the right magazine (decision→101, money→200, …).

Implement the row-writing helpers and per-event block via `PageBuilder`.

**Depends on:** T-EV-01 (types), teletext `PageBuilder`.

---

## [ ] T-LAY-02 — Magazine fill and subpage overflow

Write tests:
- Events beyond rows 1–23 of a magazine spill to a second subpage of the same page number, in queue order.
- Decision event: four options on row 24 with colour attributes; Fastext links set for the colour keys; unused
  links are `ABSENT_LINK`.

Implement `layoutMagazines`.

**Depends on:** T-LAY-01, T-ORD-01

---

## [ ] T-LAY-03 — Index page 100

Write tests:
- `buildIndexPage` lists each non-empty magazine with its waiting count and first page number.
- The produced page 100 decodes/encodes cleanly and matches the `100.tti` row shape.

Implement `buildIndexPage`.

**Depends on:** T-LAY-02

---

## [ ] T-LAY-PROP-01 — Page validity property E6

Write `layout.prop.test.ts`:
- E6: for any event set, every produced page satisfies `decodeTti(encodeTti(page))` deep-equals the page and no
  row exceeds 40 cells.

**Depends on:** T-LAY-03

---

## [ ] T-DESK-01 — `runDesk` end to end

Write `desk.test.ts` first:
- A small batch of mixed events → pages (incl. 100), interrupts, heldBack, all consistent.
- A bad event in the batch does not drop the good ones.

Implement `runDesk`.

**Depends on:** T-MG-01, T-ORD-01, T-POL-01, T-LAY-03

---

## [ ] T-DESK-PROP-01 — No-event-lost property E1

Write `desk.prop.test.ts`:
- E1: every accepted event id appears exactly once across — a page (via a merged event's `sourceIds`), an
  interrupt, or (for would-be interrupts) the held-back report; below-threshold events are accounted for by a
  page placement.

**Depends on:** T-DESK-01

---

## [ ] T-IDX-01 — Public exports

Export from `src/index.ts`: all types, `validateEvent`, `mergeByDedupeKey`, `orderQueue`, `decideInterrupts`,
`layoutMagazines`, `buildIndexPage`, `runDesk`, `urgencyRank`.
Confirm `pnpm --filter @atlas/editor build` and `test --run` pass and `tsc --noEmit` is clean.

**Depends on:** all prior.

---

## Dependency summary

```
T-SETUP-01
└── T-ERR-01
    └── T-EV-01
        ├── T-MG-01
        │   ├── T-MG-PROP-01 (E2, E3)
        │   └── T-ORD-01
        │       ├── T-ORD-PROP-01 (E5)
        │       └── T-POL-01
        │           └── T-POL-PROP-01 (E4)
        └── T-LAY-01
            └── T-LAY-02
                └── T-LAY-03
                    └── T-LAY-PROP-01 (E6)

T-DESK-01 ← T-MG-01 + T-ORD-01 + T-POL-01 + T-LAY-03
└── T-DESK-PROP-01 (E1)
T-IDX-01 ← all
```
