# Tasks: sandbox

App: `apps/sandbox` (package `@atlas/sandbox`). Depends on `@atlas/editor` and `@atlas/teletext` through
their public `index.ts` only (per `structure.md`). Test-first where it fits. `replay` and the page builders
are pure; only the export CLI touches disk.

---

## [x] T-SB-01 — Scaffold `@atlas/sandbox`

- `package.json` (name `@atlas/sandbox`, `"type":"module"`, `exports: ./src/index.ts`), deps
  `@atlas/editor`/`@atlas/teletext` (`workspace:*`); devDeps vitest + fast-check + tsx + typescript.
  Scripts: `test`, `typecheck`, and `export` (`node --import tsx src/export.ts`).
- `tsconfig.json` (strict, ESM, Node 22) extending the base; `vitest.config.ts`.
- `src/index.ts` public barrel.

**Depends on:** editor + teletext packages exist.

---

## [x] T-SB-02 — Fixtures

- Leave `fixtures/real-interruptions-2026-10.json` untouched (REQ-SB-001).
- Author `fixtures/day-script.json`: ~60 events across shop/people/overnight/system/money/decision, with a
  top-level `fictional: true` label (REQ-SB-002/003), fixed `dayStart`, `now`, a `policy`, and fixed
  `receivedAt` timestamps spread across the day.

---

## [x] T-SB-03 — Script + real-week loaders (`script.ts`)

Tests first: a well-formed script loads; a script with `fictional !== true` is rejected; a script with a
malformed event is rejected with the editor reason code; the real week loads unchanged.
Implement `ReplayScript`/`RealWeek` types and `loadScript`/`loadRealWeek` (pure parse + validate).

---

## [x] T-SB-04 — `replay(script)` (`replay.ts`)

Tests first (property-based where it fits):
- same script → identical interrupts, before/after, and byte-identical page `.tti` twice (REQ-SB-006).
- every validating decision event is reachable on a page / counted (REQ-SB-007).
- after ≤ before (REQ-SB-008).
- an urgent event the policy admits is not held back for a non-budget/gap reason (REQ-SB-009).
Implement `replay` over `runDesk` with the injected clock (no `Date.now`, no random).

---

## [x] T-SB-05 — Pages 300 / 301 / 302 (`pages.ts`)

Tests first: each page is ≤ 24 rows × 40 cells, G0 only, round-trips through `.tti` (REQ-SB-014), and page
302 carries the "real totals" label with no editor claim (REQ-SB-013).
Implement `buildDayPage`, `buildBeforeAfterPage`, `buildRealWeekPage`, and `buildSandboxPages()` that loads
both fixtures, runs `replay`, and returns `[300, 301, 302]`.

---

## [x] T-SB-06 — Showcase seeding wiring (`@atlas/mcp`)

- Add `@atlas/sandbox` as a workspace dependency of `@atlas/mcp`.
- In `engine.ts` `demoSeedPages`, build 300/301/302 via `buildSandboxPages()` at seed time (REQ-SB-015).
- Rebuild page 100 to list 101, 150, 199, 300, 301, 302 (REQ-SB-016).
- Update the e2e test to assert 300/301/302 are readable by anyone.

---

## [x] T-SB-07 — `.tti` export (`export.ts` + `export` script)

Write pages 100, 101, 300, 301, 302 to `apps/sandbox/out/<num>.tti` (REQ-SB-017). Create `out/` if missing;
gitignore it. Smoke-check: the files exist and decode back to the same page.
