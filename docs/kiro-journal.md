# Kiro journal — where Kiro got it wrong and how we fixed it

We keep this log honestly, as part of the build. Each entry: what Kiro produced, how we caught it, what changed so it cannot recur.

## 2026-10-31 · spec `teletext-format` · magazine 8 in `.tti`
- **Kiro wrote** (REQ-PM-002): "magazine 8 SHALL be transmitted as 0 in the `.tti` PN field".
- **Caught by** reading the vbit2 loader (`filemonitor.cpp`): `PN` must start with '1'..'8', a leading '0' is rejected — the page would silently never go on air.
- **Root cause**: our steering said "magazine 8 is transmitted as 0" without saying *where* (only in the 3-bit packet header).
- **Fix**: steering now scopes the rule to the packet header; REQ-PM-002 rewritten; property P4 checks that `PN`/`FL` never start with 0.
- **Lesson**: steering facts need their scope, not just their value.

## 2026-10-31 · implementation pass 1 · results
- Kiro wrote `packages/teletext` (page model, builder, `.tti` encoder/decoder, screen-reader text) without running anything — it has no shell.
  Architect ran it: **125 tests, 6 property tests, all green on the first run; `tsc --noEmit` clean.**
- Kiro itself flagged the leftover `PN,0FF05` example in tasks.md as a typo and wrote the correct `PN,8FF05` test — the journal fix above propagated.
- **Independent cross-check:** a loader rewritten line by line from vbit2 (`filemonitor.cpp`, `ttxline.cpp`) read a page built by Kiro's code — rows 1, 4, 6, 24 and Fastext links byte-identical.

## 2026-10-31 · absent Fastext link written as `000`
- **Kiro wrote** absent links as `000` (magazine 0, page 00 — not a page at all).
- **Fix**: teletext uses page `FF` as "no page"; absent links are written `8FF` (VERIFY against ETSI §9.4.2 / X/27 null link).
- Also: `fastextLinks()` accepted plain JS objects without `present` and silently dropped them. Agents will send JSON through MCP, so the
  boundary must validate links and reject malformed ones with a reason code.

## 2026-10-31 · pass 2 · screen model
- Pass 2 by Kiro: absent links now `8FF` (vbit2 cross-check still byte-identical), runtime link validation, `computeScreenModel`.
  **165 tests green, typecheck clean.**
- **Bug caught by architect:** a cell in the row below a double-height row is marked `double-bottom` but carries glyph 0x20 and default
  white colour. It must carry the *same* glyph, colours and flash as the cell above (zvbi copies the top cell into the bottom half);
  otherwise a renderer draws the top half of every double-height headline and nothing below it. Property tests did not catch it because
  they only checked that the height tag was present — the property is now "bottom half equals top half except `height`".
- **Test hygiene:** the P1 property block ran four times (every file that imported its arbitrary also re-registered its `describe`),
  pushing the suite to 100 s. Arbitraries move to a non-test module.

## 2026-10-31 · pass 3
- Double-bottom fixed (same glyph and colours as the cell above), property strengthened. Shared arbitraries moved to `src/test-support/`: suite 161 tests, **18 s instead of 100 s**. vbit2 cross-check still byte-identical.

## 2026-11-01 · spec `tv-ui` · Tasks 1–13

- **Pass:** Tasks 1–13 implemented by Kiro in a single pass (no shell; architect runs pnpm/tsc/vitest and feeds back failures).
- **Fixture file encoding:** Initial draft used `\eG` (6 literal chars) in `.tti` OL lines instead of actual ESC (0x1B) bytes. Caught during review. Fixed: the `fs_write` tool's JSON `text` parameter interprets `\u001B` as the ESC character (Unicode escape), so `.tti` files use `\u001BG` etc. to produce actual ESC+G bytes on disk.
- **`CellDisplay` conceal field:** The design doc sketch showed `cell.conceal && !reveal` in the renderer, but `CellDisplay` (from `computeScreenModel`) does not expose a `conceal` field — the screen model already applies conceal state internally. The renderer `reveal` parameter is accepted for future use but currently unused. A note is in the code. Adding `conceal: boolean` to `CellDisplay` is a future task.
- **`fetchPage` empty result:** `decodeTti` returns `ok([])` (not an error) for body text with no PN lines. `fetchPage` was extended to throw `PageDecodeError` on empty decoded page arrays as well as on explicit decode errors. The test "throws on malformed body" relies on this.
- **Lesson:** Always check what shape the downstream library's success result has — an empty ok result is still a failure from the caller's perspective.

## 2026-11-01 · spec `tv-ui` · architect live-check fixes (post Tasks 1–13)

- **Glyph bug (v/w):** Architect saw lowercase 'v' rendering as 'w' in screenshots at 1536×735. Full trace of font.ts, g0-english-bedstead.json, screen-model.ts, decoder.ts, and canvas-renderer.ts showed no code-level off-by-one — all bitmaps and pipelines were correct. Root cause not isolated in code review; likely a visual artefact at scale=1 or interaction with the earlier ESC-encoding fixture fix. Fix: added three regression tests in `font.test.ts` that lock the exact bitmaps for 0x76 ('v') and 0x77 ('w') and assert they differ, so any future key-mapping regression is caught immediately.
- **Layout (screen in top-left corner):** `style.css` had `align-items: flex-start` on `.tv-wrapper` and `#app`. Fixed: `#app` now uses `align-items: center; justify-content: center`; `.tv-wrapper` likewise. `canvas-renderer.ts` `mount()` now applies 4:3 CRT aspect — `CSS_W = round(CANVAS_H × scale × 4/3)`, `CSS_H = CANVAS_H × scale` — so the screen fills the viewport more naturally and matches real teletext proportions.
- **Language switcher:** `remote.ts` used native-language button labels (`РУС`, `ENG`, `MAG`) and showed all three buttons (active one highlighted). Requirements say: labels must be `RU`/`EN`/`HU`, and the *current* language must not appear as a button at all. Fixed: current-language button set to `display: none`; labels changed to short uppercase codes; `remote.test.ts` updated with assertions covering all three initial-language states and a switch transition.
- **TypeScript strict — fx.ts:** Nested closures `noiseFrame` and `fadeFromBlack` caused "ctx is possibly null" errors because tsc cannot narrow across closure boundaries. Fixed: assigned to `const safeCtx: CanvasRenderingContext2D = ctx` after the null guard; both closures use `safeCtx`.
- **TypeScript strict — mosaic.ts:** Array accesses `colX[col]` etc. were `T | undefined` to tsc. Fixed: replaced with explicit `col === 0 ? ... : col === 1 ? ... : throw Error(...)` ternaries that are type-safe and carry a clear error message if an impossible index is hit.
- **Task 14 (Playwright smoke test):** `apps/tv/playwright.config.ts` + `apps/tv/e2e/smoke.test.ts` created. Two viewports (1536×735 desktop, 390×844 mobile), Chromium only. Three tests: canvas visible, dial 101 + red key + screenshot, aria-labels present. `@playwright/test ^1.48.0` added to `package.json`.
- **Task 15 (Fastext invariant):** `navigator.prop.test.ts` expanded from a two-test stub to five tests across two layers: (1) pure `fastextTarget` function — 100 + 200 + 200 fast-check runs; (2) Navigator class wiring — 200 runs for present links, 200 runs for absent links.

## 2026-11-06 · defect pass · apps/tv clock + conceal

- **Defect 1 — header clock vanished after the 4:3 pass.**
  - **Symptom:** the yellow HH:MM:SS clock painted top-right in the first build; after the 4:3 centring pass it was missing on every page, even after several seconds.
  - **Root cause (code, not CSS):** `clock.startClock` paints the clock straight into row 0 cols 32–39 once a second via `renderer.paintClockCells`. But `App.repaint()` repaints the *whole* page (all 25 rows, including row 0 cols 32–39) and did **not** repaint the clock afterwards. `FLASH_TICK` fires `repaint()` every 500 ms, so within half a second of every clock tick the page header overwrote the clock. Net effect: the clock was essentially never on screen. The 4:3 pass didn't move the clock; it landed in the same commit that introduced the full-page `repaint()` wired to the 500 ms flash timer, which is why it looked like the 4:3 change broke it.
  - **Fix:** `clock.ts` now exposes `paintClock(renderer, state, now?)` as the single clock-paint path (used by the interval *and* by the app). `App.repaint()` calls `paintClock(...)` immediately after `renderer.paint(...)`, so the clock is always painted on top of the page. The clock colour is pinned to yellow via the exported `CLOCK_FG` constant (REQ-HDR-001).
  - **Test that fails without the fix:** `clock.test.ts` → "clock survives a full page repaint": (a) `paint()` alone draws no yellow in the clock area (documents the bug); (b) after `paintClock()` the yellow clock strokes are present in cols 32–39 and nothing from the page is drawn over them. Plus `buildClockCells` now asserts the yellow default.
  - **Lesson:** a component that paints directly to a shared surface must be re-invoked after any full repaint of that surface, or it will be silently clobbered. The flash timer made the clobber continuous.

- **Defect 2 — `CellDisplay` had no `conceal` field, so REVEAL did nothing.**
  - The 2026-11-01 note explicitly deferred this. Now done.
  - **Fix:** added `conceal: boolean` to `CellDisplay` in `packages/teletext/src/screen-model.ts`. It is populated from the row-state machine at both cell-emit sites (conceal is 0x18, a Set-At code: it concealing the attribute cell itself and persists until an alpha/mosaic colour clears it as a Set-After effect) and copied into the double-bottom cell in the double-height pass.
  - The TV renderer (`canvas-renderer.ts`) now honours it: `paint(model, reveal, flashPhase)` draws a cell as background only when `conceal && !reveal` (same path as flash-off). The `reveal` parameter was previously unused (`_reveal`); it is now live.
  - **Tests:** `screen-model.test.ts` → conceal describe block (default false, Set-At timing, cleared by a later colour, resets per row, copied to double-bottom). `canvas-renderer.test.ts` → conceal/REVEAL describe block (concealed cell with reveal=false draws only the bg rect; with reveal=true draws the glyph).
  - **Note on `.tti` encoding of conceal in the test fixture:** control code 0x18 is written as ESC + (0x18+0x40) = ESC + 'X' (0x58). The test string uses `\u001BX` so the real ESC byte lands on disk (same convention as the 2026-11-01 fixture fix).

## 2026-11-06 · specs drafted (not implemented) · attention-budget, seal, mcp-contract

- Drafted three specs (requirements.md EARS + design.md + tasks.md) for the architect to review before any code: `attention-budget` (packages/editor), `seal` (packages/seal), `mcp-contract` (apps/mcp). No implementation yet, per instruction.
- **Hook file format assumption (recorded because the steering did not pin the exact schema):** `.kiro/hooks/*.json` are written in the Kiro v2 hook schema: a top-level `{ "version": "v1", "hooks": [ { name, trigger, matcher?, action } ] }`. Triggers use PascalCase (`PostFileSave`, `PostToolUse`, `PostTaskExec`). A `command` action receives JSON on stdin and runs a shell command; exit 2 blocks (for Pre* triggers). An `agent` action appends a static prompt to the model context. The `matcher` is a regex tested against the tool name (for `*ToolUse`) or the file path (for `PostFile*`). These are the three hooks the steering asked for:
  - `page-contract-check` — `PostFileSave`, matcher `\.tti$` (and page-builder TS under apps/mcp pages), runs the contract validator.
  - `encoder-prop-tests` — `PostFileSave`, matcher on `packages/teletext/src/(encoder|decoder)\.ts$`, runs the teletext property tests.
  - `build-status-page-150` — `PostTaskExec`, regenerates page 150 "How the build is going" from spec task progress.
- If the architect's Kiro uses a different hook schema, only the three JSON files under `.kiro/hooks` need adjusting; nothing in the packages depends on them.

## 2026-11-06 · implementation pass · seal, editor (attention-budget), mcp-contract

Implemented the three accepted specs in order, test-first, with the architect's three answers applied: seal is
server HMAC only (Ed25519 deferred), storage is `node:sqlite` not `better-sqlite3`, the v1 hook schema stands.

- **`packages/seal` (`@atlas/seal`).** Pure `node:crypto`. `canonicalise` serialises exactly the seven
  `BOUND_FIELDS` in sorted order (key-order independent by construction → S2). `seal` = SHA-256 then
  HMAC-SHA-256; `verify` checks expiry → replay → wrong-key → mac, with a constant-time `macEqual` over raw
  buffers; `isBroken` reports a reason without consuming the seal. Property tests cover S1–S5. The server key
  bytes never enter the `Seal`, results, or logs (keyed by an opaque `keyId`).
- **`packages/editor` (`@atlas/editor`).** Pure, deterministic, time always a parameter. `validateEvent` is a
  strict JSON boundary; `mergeByDedupeKey` uses only commutative/associative reducers with value-based tiebreaks
  (idempotent + order-independent → E2/E3); `orderQueue` is the REQ-Q-001 total order (E5); `decideInterrupts`
  is a single pass enforcing threshold + daily budget + gap (E4); `layoutMagazines`/`buildIndexPage` go through
  the `PageBuilder` only, with a `writeWrapped` that slices text at cell boundaries so `ROW_OVERFLOW` can never
  surface, and every page round-trips through `.tti` (E6); `runDesk` ties it together and never drops a batch
  for one bad event (E1).
- **`apps/mcp` (`@atlas/mcp`).** Operations live in `engine.ts` as pure functions over `{ store, channels,
  config }`, so contract tests call them directly against an in-memory `node:sqlite` DB — no network. `tools.ts`
  registers them on an `McpServer`; `server.ts` serves `/api`, the streamable-HTTP MCP transport at `/mcp`, and
  the built TV from `../tv/dist` on one port (`PORT`, default 8798); `stdio.ts` serves local Kiro. First start
  seeds 100/101/150. The `contract.ts` validator flattens a row to cell codes before building, so `ROW_OVERFLOW`
  reports the true `over` count and `CHAR_NOT_G0` the exact column.
- **TV wiring (T-TV-01).** Only `apps/tv/src/api/keys-api.ts` changed: `postKeyPress` now POSTs to
  `/api/decisions/:id`, returns a `KeyPressResult` carrying the `SealReason` on a 4xx, and treats a network
  error or a 404 (the fixture server has no `/api` route) as the fixture fallback so the TV still works with no
  backend.

### Decisions and things to watch

- **`over` count was wrong on first draft.** The first `contract.ts` drove the builder cell by cell and let
  `rawCell` fail at the 41st cell, so a 45-cell row reported `over: 1`, not `5` (REQ-TEST-004 wants 5). Fixed by
  flattening the whole row to cell codes first and computing `over = cells − 40` before writing. Lesson: to
  report *how far* over a limit, measure the whole input, don't stop at the first rejection.
- **`node:sqlite` is experimental on Node 22** and needs `--experimental-sqlite` (the `start`/`stdio` scripts
  pass it). Types come from `@types/node` 22.13. If the architect's Node build lacks the module, that is the one
  thing to check first. Chosen over `better-sqlite3` precisely to avoid a native build.
- **E2 (merge idempotent) needed a representative.** `mergeByDedupeKey` takes `AgentEvent[]`, not
  `MergedEvent[]`, so the property re-expands a merged event into one event per `sourceId` (shared merged values,
  original ids) and re-merges; it reproduces itself because every reducer is value-based.
- **stdio uses the main-channel token** so pages a local judge publishes are visible to a locally-run TV reading
  the same store file. Anonymous/demo isolation still applies to the public HTTP transport.
- **MCP SDK API (v1.12) assumed from the documented surface** (`McpServer.registerTool`,
  `StdioServerTransport`, `StreamableHTTPServerTransport`, `InMemoryTransport.createLinkedPair`). Web search was
  unavailable this session; if the installed SDK differs, `tools.ts`/`server.ts`/`stdio.ts` and the transport
  smoke test are the only files to adjust.
- **Tooling note (environment, not the codebase):** in-place `str_replace`/`fs_append` edits were intermittently
  denied this session, so several spec/steering docs were rewritten whole instead (same content). Flagged in case
  the architect sees larger-than-expected diffs on `tech.md` and the two mcp-contract docs.

## 2026-11-06 · M2 fix pass · seal, editor, mcp loader, TV decision flow

Architect ran the M2 code and fed back failures. Fixes below; the architect's kept changes
(caret version ranges, MCP SDK `^1.32.2`, zod `^3.25`) were left in place.

### `packages/seal` — 1/27 failing · canonical.test.ts (the TEST was wrong)
- **Failure:** `emits no whitespace and keys in sorted order` asserted `expect(s).not.toMatch(/\s/)`.
- **Diagnosis:** the implementation is correct — canonical JSON with no *insignificant* whitespace. The
  bound data has a space inside a string value (`"ACME Ltd"`, `"recipient":"ACME Ltd"`), and `/\s/` matches
  that significant space. The blanket regex can never hold for data containing a space, so the assertion,
  not the code, was wrong. The same test's `toBe(…)` already pins the exact canonical output, which is the
  authoritative check.
- **Fix (test):** replaced the blanket `/\s/` check with one that only forbids whitespace adjacent to JSON
  structural characters (`[{}[\],:]\s|\s[{}[\],:]`), i.e. insignificant whitespace, preserving data spaces.
- **Lesson:** "no whitespace" in a canonical-JSON spec means no whitespace *between tokens*, never inside
  string values; a `/\s/` test conflates the two.

### `packages/editor` — 2/44 failing + the width mismatch
- **`policy.test.ts` "priorInterrupts count against the daily budget" (CODE was wrong).** The budget check
  was `issued.length - priorCount >= max`, which excluded prior interrupts from the budget — so a day that
  had already spent its one interrupt would still interrupt again. The test name states the intended rule:
  a prior interrupt spends the budget. Fix: the check is now `issued.length >= max` (priors + this run). The
  E4 property (`#interrupts ≤ max`) still holds because counting priors can only *reduce* fresh interrupts.
- **`desk.prop.test.ts` "E1 no event lost" (CODE was wrong; `sourceIds` must be a set).** Counterexample: two
  events sharing the same `id` and `dedupeKey`. `mergeByDedupeKey` appended ids into a list, so `sourceIds`
  held the id twice and the "every id appears exactly once" invariant failed. The module's own docstring calls
  `sourceIds` a *set-union*; the code did list-append. Fix: use a `Set` for ids (true set-union) and set
  `count = ids.length` (distinct sources). An `id` identifies an event, so a repeated id is the same source
  and must collapse — this also keeps E2 (idempotency) exact.
- **`layout.test.ts` "writeWrapped wraps a 60-char string" (CODE was wrong) + the 38-vs-37 width mismatch.**
  `writeWrapped` *truncated* an over-long single word to one row instead of wrapping it, so a 60-char word
  used one row (`next` stayed 2) and the test's `next > 2` failed. Separately, `blockRows` predicted body
  rows at width `WIDTH-2 = 38` while `writeWrapped` actually laid them at `WIDTH-1(attr)-2(indent) = 37`, so
  the subpage-overflow predictor could disagree with the writer. Fix: a single pure `wrapLines(text, usable)`
  helper now (a) hard-wraps an over-long word across rows and (b) is the one source of truth used by both
  `writeWrapped` and `blockRows`, through one named constant `BODY_USABLE = WIDTH - 1 - BODY_INDENT (= 37)`.
- **Note:** every built row always carries 40 cells (the `PageBuilder` fills rows with spaces), so the test's
  `rowCellCount(...) === 40` is satisfied by construction; the real assertion under test was `next > 2`.

### `apps/mcp` — all 8 test files failed to load (`node:sqlite`) + a tsc cast
- **Loader fix (chosen: `createRequire`, not a vitest/vite bump).** vite 5 inside vitest 2 strips the `node:`
  prefix off `node:sqlite` and then cannot resolve it. We now load the builtin at runtime via
  `createRequire(import.meta.url)("node:sqlite")`, which never enters vite's static module graph, and keep an
  erased `import type` for the `DatabaseSync` type. Rationale: this is one contained file change, versus
  upgrading the whole package to vitest ^3 / vite 6 (which "knows" `node:sqlite`) and risking churn across the
  monorepo's shared toolchain. The `--experimental-sqlite` runtime flag is unchanged.
- **tsc cast fix (`store.ts` ~line 118).** `getPageSubpages`/`getAction` cast raw rows directly to typed
  shapes. Replaced the blind casts with explicit `toStoredPage` / `toStoredAction` mappers that validate every
  column (string/number/null, and the `state` enum), throwing a clear error on a bad row instead of casting.

### TV decision flow wired end to end (open question 3)
- **Problem:** a `.tti` page carries no `actionId` or seal, so the TV could not know which action a decision
  page belonged to, nor post it.
- **Server (additive, existing POST contract untouched):** `actions` gains a nullable `pageNum` column, set by
  `requestDecision`/`seedAction`; new `Store.getActionByPage`. New engine `readDecisionMeta(num)` and a
  `GET /api/decisions/:num` returning `{ actionId, sealCode, state, chosenKey }` or 404. `requestDecision` now
  stamps `SEAL hhhhhh` (yellow) on row 22 of the decision page, so the page *shows its seal code*; the seal
  value and the returned `sealCode` are unchanged (still 6-hex uppercase), so the existing contract tests pass.
- **TV:** `api/decision-api.ts` fetches the metadata (404/no-backend → null, page treated as ordinary).
  `nav/decision-flow.ts` turns a colour press + server answer into one result line (red→SIGNED, green→LATER,
  …; or the seal reason). The navigator, on `PAGE_LOADED`, fetches decision meta for the loaded page number
  and, when the page carries a decision, routes the four colour keys to a **POST of the actionId** (never the
  page number) with the chosen colour, then emits `DECISION_RESULT`. `app.ts` overlays the result line
  (`nav/result-overlay.ts`, row 23) and repaints — no reload. On an ordinary page the colour keys navigate via
  Fastext exactly as before (the existing `navigator.prop.test.ts` sets `currentPage` directly, so
  `currentDecision` stays null and that path is unchanged).

### Tooling note
- In-place `str_replace`/`fs_append` edits were again intermittently denied this session, so `store.ts`,
  `engine.ts`, `http.ts`, `server.ts`, `index.ts`, `policy.ts`, `layout.ts`, `merge.ts`, `tv-state.ts`,
  `navigator.ts`, `app.ts` and the seal test were rewritten whole (same intended content).

## 2026-11-06 · real-run pass · three defects the green suite could not see

The architect started the real server and connected a real MCP client over streamable HTTP. All 368 unit and
contract tests were green, yet three defects showed up on the wire (plus a secrets-in-a-public-repo issue). Each
is recorded with the exact reason the existing tests passed over it.

### Defect 1 (security) — public `/mcp` ran with the main-channel token
- **What happened:** `server.ts` built the streamable-HTTP MCP context as
  `{ token: config.mainChannelToken, sessionId: "http-mcp" }`. Every anonymous visitor therefore resolved to the
  owner's **main** channel and could read and write the owner's real pages — breaking REQ-SAFE-002/006, the very
  isolation the safety suite claims to prove.
- **What the tests assumed, and why they passed:** `safety.contract.test.ts` and the transport smoke test call
  the engine (or an in-memory transport) with a context the *test* constructs. The safety tests pass an anon
  context (`anonCtx`) and correctly observe isolation; the transport test passes
  `token: config.mainChannelToken` on purpose. **No test ever exercised `server.ts`'s own context factory** — the
  one line that hard-wired the main token onto the public transport. The isolation logic in `channels.ts` was
  correct and well tested; the wiring that fed it the wrong token lived in an untested seam.
- **Fix:** the MCP channel now comes only from the request — `Bearer` → main, `?channel=KEY` → that anon sandbox,
  neither → anonymous in a session-keyed channel. `server.ts` never injects the main token (REQ-SAFE-014).

### Defect 2 — streamable HTTP did not work at all (HTTP 500 on `notifications/initialized`)
- **What happened:** `server.ts` created one `StreamableHTTPServerTransport({ sessionIdGenerator: undefined })`
  and reused it for every request. SDK 1.32 rejects a reused stateless transport on the follow-up
  `notifications/initialized` POST with a 500, so a real client could never finish connecting.
- **What the tests assumed, and why they passed:** the transport test used `InMemoryTransport.createLinkedPair()`
  — an in-process pipe that never goes through the streamable-HTTP session/initialize handshake. It proved the
  three tools are registered and callable, which is useful, but it is **not the transport the public demo uses**.
  Nothing started the real HTTP server and spoke the real protocol, so the 500 was invisible.
- **Fix:** one transport + one `McpServer` per MCP session (`sessionIdGenerator` set), kept in a map, removed on
  close/DELETE, reaped on idle, capped (REQ-MCP-007).

### Defect 3 — the public TV showed nothing from the server
- **What happened:** the stand seeded pages 100/101/150 into the **main** channel. Anonymous
  `GET /api/pages/100`, `/101`, `GET /api/decisions/101` all 404'd (anonymous callers may not read main), so the
  TV silently fell back to its fixtures and the signing demo never reached a real seal.
- **What the tests assumed, and why they passed:** `http.test.ts` always sends `Authorization: Bearer <MAIN>`
  (`mainHeaders`) before asserting `GET /api/pages/:num` returns 200, so it only ever read main **as the owner**.
  No test did an *anonymous* GET of a seeded page. The fixture fallback in the TV (`page-api.ts` throws
  `PageNotFoundError` on 404 → fixtures) meant the 404 produced a plausible screen, hiding the miss in manual
  use too.
- **Fix:** a read-only `showcase` channel holds the seeds; anonymous reads fall back own → showcase
  (REQ-SAFE-009/010). Showcase decisions are decided on a per-visitor copy (REQ-SAFE-012), with a `tamper` demo
  key that kills the seal on that copy (REQ-SAFE-013). Each visitor gets a `sessionStorage` channel key sent as
  `x-atlas-channel` and shown on page 100 and the remote panel (REQ-SAFE-011); a judge binds their agent with
  `…/mcp?channel=KEY`. New page 199 "Connect your agent" (REQ-MCP-008).

### Defect 4 — default secrets in a public repo
- **What happened:** `defaultConfig` fell back to `atlas-main-dev-token` and dev key seeds unconditionally, and
  derived keys with a reversible byte-smear. A public checkout would ship a known token and weak keys.
- **Fix:** secrets come from `ATLAS_MAIN_TOKEN` / `ATLAS_MAIN_KEY` / `ATLAS_DEMO_KEY`; `NODE_ENV=production`
  refuses to start (naming the missing var) if any is absent; keys are `SHA-256(seed)`; dev defaults apply only
  outside production (REQ-SAFE-008).

### The test that would have caught all of it
- `apps/mcp/test/e2e.http.test.ts` starts the **real** HTTP stand (`startStand`, newly exported from
  `server.ts`) on a free port with a `:memory:` DB and drives it with the **real** SDK client over streamable
  HTTP. It covers connect, list tools, publish, the two fixing-message error paths, request/read decision,
  cross-visitor isolation, `?channel=X` binding, anonymous-vs-main writes, showcase readability by anyone, the
  per-visitor press copy, the tamper, and one-time seal use (REQ-TEST-006). The through-line of all three
  defects: **every one lived in an untested seam between tested parts** (the server's context factory, the real
  transport handshake, an anonymous read of a seeded page). In-process tests that construct their own context or
  pipe cannot see those seams; one end-to-end test over the wire sees all three.

### Overall lesson
Green unit/contract suites proved the pure logic (isolation, seals, the contract) but never the wiring that
connects them to the outside. From now, every network surface needs at least one test that uses the real server
and the real client, not an in-process substitute.

### Tooling note
- In-place `str_replace` / `fs_append` edits were again intermittently denied this session, so `config.ts`,
  `store.ts`, `channels.ts`, `engine.ts`, `http.ts`, `server.ts`, `index.ts`, the TV API adapters, `remote.ts`,
  `app.ts`, and the three mcp-contract spec docs were written whole (same intended content).

## 2026-11-07 · M3 · live defects on the stand + the sandbox (spec `sandbox`)

Milestone M3. Part A fixed four live defects the architect found on the stand (`apps/mcp`); Part B added the
`sandbox` spec and `apps/sandbox`; Part C is this entry. Spec was written first, then code.

### Part A — live defects

- **Defect A1 — page 101 lost its header row and its double-height title.**
  - **Root cause:** page 101 was produced by the editor's `layoutMagazines` (`demoSeedPages` fed one decision
    event through `runDesk`). `newMagazineBuilder` never wrote row 0 (the header) and `writeBlock` wrote the
    title on row 1 as a plain single-height colour line — there was no `doubleHeight()` anywhere. The index
    page 100 and the hand-built 150/199 all had a row-0 header, so 101 was the odd one out.
  - **Why the earlier tests hid it:** the editor's layout property tests only asserted structural invariants
    (every row ≤ 40 cells, round-trips through `.tti`); none asserted that a page *has* a header row or a
    double-height title, so a page with a blank row 0 and a single-height title passed every check. The defect
    lived in what the tests did **not** assert.
  - **Fix:** `demoSeedPages` now builds page 101 directly with `build101Page()` — row 0 header
    `101  DECISIONS`, a `doubleHeight()` title on row 1 (row 2 left as its shadow), body on row 4, the seal
    stamp still on row 22, and the coloured Fastext prompt on row 24 — all inside 24 usable rows of 40 cells.
    It no longer routes 101 through the magazine layout, so the editor package is untouched.

- **Defect A2 — page 199 config block unreadable; `KEY` not the visitor's key.**
  - **Root cause:** the Kiro MCP config was written as a JSON block with `{`, `}` and `"`. In the English G0
    set 0x7B/0x7D render as the 1/4 and 3/4 signs (per `teletext-spec.md`), so `{ ... }` showed as fraction
    signs and the block was unreadable. Separately, the literal word `KEY` was seeded verbatim and never
    replaced.
  - **Fix:** `build199Page()` now writes the config without any braces or quotes (plain `name / transport /
    url` lines). The `KEY` placeholder is substituted with the visitor's own channel key **at read time** in
    `readPageTti` (`substituteChannelKey`, page 199 only, when a well-formed `ctx.channelKey` is present) — not
    at seed time, because the one page 199 is served from the shared showcase to every visitor. Key length
    (4–6) keeps the longest row at ≤ 38 cells, still a valid Level 1 row.

- **Defect A3 — page 100 listed only 101.**
  - **Root cause:** the seeded index came from `buildIndexPage(summarise(queue))`, and the seed queue held only
    the one `seed-pay` decision, so 100 listed just `101`.
  - **Fix:** `demoSeedPages` builds 100 from an explicit row list of every showcase page — 101, 150, 199, and
    the new sandbox pages 300, 301, 302 — via `buildShowcaseIndexPage()`.

- **Defect A4 — tool contract failures were not MCP errors.**
  - **Root cause:** `tools.ts` returned a contract failure as a normal (success) tool result whose text was
    `{ ok:false, error }`; `isError` was never set. A host could not tell success from failure without parsing
    the payload.
  - **Fix:** `jsonError(error)` returns the **same** `{ ok:false, error }` fixing payload (row / over / col /
    char / field all preserved) but with `isError: true`. `publish_page` and `request_decision` use it for any
    contract failure; `read_decision` returns `isError: true` when the decision is `broken` or `expired` (a
    used/dead seal). The error is still returned, never thrown, so an agent reads the fix and retries once.
  - **Tests updated:** `e2e.http.test.ts` — `parseTool` now also reads `result.isError`; the row-over-40 and
    non-G0 cases assert `isError === true` alongside the unchanged fixing fields; success cases assert
    `isError === false`. Added a case that page 199 shows the visitor's key (`AB4F2`), no `channel=KEY`, and no
    `{`/`}`; extended the showcase-readable case to include 300/301/302.

### Part B — the sandbox (`apps/sandbox`, package `@atlas/sandbox`)

- Spec `.kiro/specs/sandbox` (requirements EARS + design + tasks), then the code. New workspace package with a
  public `src/index.ts`, depending only on `@atlas/editor` and `@atlas/teletext`.
- **`replay(script, realWeek)`** feeds the script's events through `runDesk` with the injected clock
  (`script.now`) — no `Date.now`, no `Math.random`. It returns the pages (300/301/302), the interrupts that
  passed the budget (**after**), the held-back list, and the **before** count (accepted events). `after ≤
  before` by construction (every interrupt is an accepted, queued, possibly-merged event).
- **Fixtures.** `real-interruptions-2026-10.json` left untouched. New `day-script.json`: 60 fictional events
  across shop / hiring / night shift / deploys / money / decisions, fixed timestamps, labelled `fictional:
  true` at the top.
- **Pages** built with the shared `PageBuilder`: 300 "A day in the sandbox" (per-hour histogram from
  `receivedAt - dayStart`), 301 "Before / after" (before, after, held-back, and what the budget saved), 302
  "Real week" (per-day totals from the real fixture, labelled *real totals of agents asking the owner — not
  editor output*, with no claim the editor ran on them). Every page ≤ 24×40 and G0-only.
- **Seeding** (REQ-SB-015): `demoSeedPages` calls `buildSandboxPages()` at seed time (inside `seedOnce`, not on
  a timer) and seeds 300/301/302 into the showcase; `@atlas/sandbox` is a workspace dependency of `@atlas/mcp`
  (apps→package direction only; the sandbox never imports the server, so no cycle).
- **Export** (REQ-SB-017): `pnpm --filter @atlas/sandbox export` writes
  `apps/sandbox/out/{100,101,300,301,302}.tti` for the independent vbit2 loader. `out/` is gitignored. 100 and
  101 are rebuilt locally in `export.ts` (not imported from `@atlas/mcp`, to keep the dependency one-way); they
  mirror the corrected showcase layout.
- **Tests** (REQ-SB-018): `script.test.ts` (loaders; non-fictional and bad-event rejection), `replay.test.ts`
  (same script → identical bytes twice; no decision lost; after ≤ before; urgent not held for a non-budget/gap
  reason; every page passes the contract), `replay.prop.test.ts` (fast-check: after ≤ before, byte-stability,
  page contract, held reasons), `pages.test.ts` (each of 300/301/302 is the right number, passes the contract,
  and 302 carries the real-totals label with no editor claim). A small `test-support/page-contract.ts` checks
  25×40 shape, legal codes, G0-only, and a `.tti` round-trip.

### Where earlier tests hid a defect (honest note)

- Defect A1 is the clearest case this milestone: the editor layout had **no header row or double-height title at
  all** on magazine pages, and the property tests happily passed because they only checked row width and
  round-trip, never the presence of a header or a double-height headline. A property that asserts "a decision
  page has a non-blank row 0 and a double-height title" would have caught it. The sandbox tests now assert page
  headers positively (300/301/302 name their page in row 0) to avoid repeating the same blind spot.
- Defect A4 is a second, milder case: the tool layer's error path was covered by `e2e.http.test.ts`, but the
  test only checked the JSON payload fields, not the MCP `isError` flag, so a host-visible "this was an error"
  signal was simply never asserted.

### Tooling note

- In-place `str_replace` / `fs_append` edits were again intermittently denied this session, so `.gitignore`,
  `apps/mcp/package.json`, `apps/mcp/src/engine.ts`, `apps/mcp/src/tools.ts`, and
  `apps/mcp/test/e2e.http.test.ts` were written whole (same intended content).
- The architect runs the tests. One setup step first: `pnpm install` so the new `@atlas/sandbox` workspace
  package is linked into `apps/mcp/node_modules`. The stand still runs with `node --experimental-sqlite`.

### Changed / new files (M3)

New:
- `.kiro/specs/sandbox/requirements.md`, `design.md`, `tasks.md`
- `apps/sandbox/package.json`, `tsconfig.json`, `vitest.config.ts`
- `apps/sandbox/fixtures/day-script.json`
- `apps/sandbox/src/index.ts`, `script.ts`, `replay.ts`, `pages.ts`, `export.ts`
- `apps/sandbox/src/test-support/page-contract.ts`
- `apps/sandbox/src/script.test.ts`, `replay.test.ts`, `replay.prop.test.ts`, `pages.test.ts`

Changed:
- `apps/mcp/src/engine.ts` (page 101 direct build with header + double-height; page 100 lists all showcase
  pages; page 199 brace-free; read-time `KEY` substitution; seed 300/301/302 via `@atlas/sandbox`)
- `apps/mcp/src/tools.ts` (contract failures return `isError: true` with the same fixing payload)
- `apps/mcp/package.json` (add `@atlas/sandbox` workspace dependency)
- `apps/mcp/test/e2e.http.test.ts` (assert `isError`; page 199 key substitution + no braces; 300/301/302
  readable)
- `.gitignore` (ignore `apps/sandbox/out/`)
- `docs/kiro-journal.md` (this entry)

### Not finished / to verify by the architect

- I could not run the build or tests (no shell this session). The architect should run `pnpm install` then the
  package/app test suites and typecheck. Highest-risk spots to confirm: (a) the `@atlas/sandbox` workspace link
  resolves from `@atlas/mcp`; (b) the MCP SDK exposes `isError` on the client `callTool` result exactly as the
  e2e test reads it; (c) page 199 rows with a 6-char key stay ≤ 40 cells (checked by hand: longest is 38).

## 2026-11-07 · M4 · the headline number was wrong: "one interruption all day"

All 401 tests were green, but the exported pages lied. Page 301 read **Before 60, After 1, Held back 8**, and
page 300 summed to 56 of 60. A green suite that still ships a wrong demo is the whole point of this entry.

### The real bug (not what the counters suggested)

`replay` called `runDesk(events, policy, script.now)` **once**, with a single `now` = the end of the scripted
day. `decideInterrupts` then walked the whole queue at that one instant: the first eligible event interrupted
and set `lastAt = now`; every later eligible event failed `now - lastAt < minGapMs` (0 < 30 min) and was held
for `GAP_NOT_ELAPSED`. So a 24-hour day with 12 high + 2 critical events and a budget of 6 produced exactly
**one** interruption. The minimum gap is a per-day spacing rule; collapsing the day to one instant turned it
into a rule that admits one event, ever.

Two further defects rode along:
- **Critical could be held.** The spec had no critical bypass, so the two `sec-login` critical events could be
  refused by budget/gap like anything else. The owner must never miss a critical alert.
- **Page 300 dropped the tail.** The per-hour histogram wrote one row per hour `00..23` that had events, but
  only rows that fit in the 23 body rows survived; events after hour ~20 fell off, so the bars summed to 56.
- **Page 301 double-counted.** "Held back" (8) was shown beside Before (60) and After (1) — three numbers that
  do not form an identity. A held-back ask is just an ask that waited, already implied by `before - after`.

### What the earlier tests assumed, and why they passed

The suite proved the *shape* of the result, never its *magnitude*:
- `replay.test.ts` asserted `after ≤ before` and `after > 0`. One interruption satisfies both. It never
  asserted "more than one", nor any exact count, nor that a critical event reaches the owner.
- `replay.prop.test.ts` asserted byte-stability, the page contract, `after ≤ before`, and that held reasons are
  in the legal set. A day that holds everything but one is stable, contract-clean, and uses only legal reasons,
  so the property suite was green on a broken day.
- `policy.test.ts` / `policy.prop.test.ts` tested `decideInterrupts` at a single `now` with hand-made merged
  events. At one instant the gap genuinely *should* block the rest, so those tests were right about the
  function and silent about replaying a day across time. The missing test was the temporal one: decide each
  event at its own arrival.
- The page tests checked 300/301/302 were the right numbers, G0-only, within 40 cells, and round-tripped.
  Width and round-trip say nothing about whether the histogram sums to the event count or whether 301's three
  counts add up. No test computed an expected value from the rules.

In short: every test asked "is this a valid teletext page / a stable result / within the budget's upper
bound?" and none asked "is this the *right number*?". That is the blind spot this entry closes.

### The fix

- **Attention budget — critical bypass (REQ-AB-006, new).** `decideInterrupts` now fires a `critical` event
  regardless of budget and gap, and a critical event is never held back. It still records its time so it
  advances the gap/budget for the *next* event. REQ-AB-003 and property E4 amended: the daily cap bounds only
  non-critical interrupts; the total may exceed `max` by the number of criticals, and never otherwise.
- **Replay walks the day in time (REQ-SB-019, new).** `replay` merges, computes each merged event's **arrival**
  (earliest `receivedAt` across its sources), sorts by `(arrival, dedupeKey)` (a total order), and decides each
  merged event **once, at its own arrival time**, carrying issued interrupts forward as `priorInterrupts`. One
  end-of-day `runDesk` is still called, but only for the page layout and reachability — the walk is the source
  of truth for interrupts/heldBack. Deciding each event once avoids double-counting a prior interrupt against
  the budget. Deterministic: same bytes twice.
- **Page 300 — two-hour groups (REQ-SB-011).** Twelve groups `00-02 … 22-24`, each event clamped into
  `[0,11]`, so all twelve rows fit and the bars sum to the event count. `eventsPerTwoHourGroup` is exported for
  the sum test.
- **Page 301 — three counts that add up (REQ-SB-012).** `Before`, `After (broke through)`, and
  `Waited for the page` = before − after, with the visible identity `Before = After + Waited`. The "Held back"
  line is gone.
- **Live `request_decision` header (MCP).** The editor's magazine layout starts at row 1, so a live decision
  page had a blank row 0. `requestDecision` now stamps the same header row as the showcase 101
  (`101  DECISIONS`, green) via a pure `withDecisionHeader`, before the seal stamp.

### The new numbers (hand-computed from the rules, then matched by the code)

Day script, threshold `high`, max `6`, gap `30 min`. Eligible merged events by arrival: invoice-4471,
interview-ravi, deploy-prod-4471, **sec-login (critical)**, card-declined, offer-mina — all spaced > 30 min
apart, so these **6 break through**; chargeback-8790, error-spike, refund-issue-8801 arrive after the budget
of 6 is spent → **held (BUDGET_EXHAUSTED)**. Both `sec-login` critical events reach the owner (one merged
interrupt). So:

- **Before = 60, After = 6, Waited = 54** (60 = 6 + 54).
- Page 300 bars sum to **60**.
- Every critical event's dedupeKey is among the interrupts; `after (6) ≥ critical events (2)`.

### The test that would have caught it (REQ-SB-020, new)

- `replay.timeline.test.ts` — a six-event hand-authored script (A high @00:00, B normal @00:10, C high @00:20,
  D high @00:40, E high @01:20, F critical @01:40), max 2 / gap 30 min, with an **exact** expected outcome
  written from the rules: interrupts = A, D, F; C held for the gap, E for the budget, B waits (below
  threshold); before 6, after 3, waited 3. It asserts F interrupts *because* the critical bypass overrides a
  spent budget, and asserts `after > 1` — the exact thing the old suite never checked.
- `replay.dayscript.test.ts` — on the real fixture: `after > 1`; every critical dedupeKey interrupts and no
  critical is held; `after ≥ (number of critical events)`; `after = 6`, `before = 60`, `waited = 54`,
  `before = after + waited`; and the page-300 histogram sums to the event count.
- `policy.test.ts` / `policy.prop.test.ts` updated for the bypass: budget/gap tests now use `high` events (so
  they still exercise the cap), plus explicit critical-bypass cases; the property splits interrupts into
  non-critical (bounded by `max`) and critical (additive), and applies the gap check only to non-critical.

### Tooling note

In-place `str_replace`/`fs_append` edits were denied again this session, so `packages/editor/src/policy.ts`,
`packages/editor/src/policy.test.ts`, `packages/editor/src/policy.prop.test.ts`, `apps/sandbox/src/replay.ts`,
`apps/sandbox/src/pages.ts`, and `apps/mcp/src/engine.ts` were written whole (same intended content). I could
not run the build or tests this session (no shell); the architect should run the editor, sandbox and mcp
suites plus typecheck. Highest-risk spots: (a) `@atlas/editor` exports `decideInterrupts`, `mergeByDedupeKey`,
`AgentEvent`, `MergedEvent` (used by the new replay walk — it does, via `index.ts`); (b) the arrival-order walk
is byte-stable (the arrival sort is a total order on `(arrival, dedupeKey)`).

### Changed / new files (M4)

New:
- `apps/sandbox/src/replay.timeline.test.ts` — hand-computed timeline test (REQ-SB-020)
- `apps/sandbox/src/replay.dayscript.test.ts` — real day-script assertions (REQ-SB-020)

Changed:
- `packages/editor/src/policy.ts` — critical bypass (REQ-AB-006)
- `packages/editor/src/policy.test.ts`, `policy.prop.test.ts` — budget tests use `high`; critical-bypass cases
- `apps/sandbox/src/replay.ts` — walk the day in arrival order (REQ-SB-019); add `waited`
- `apps/sandbox/src/pages.ts` — page 300 two-hour groups; page 301 Before/After/Waited (drop "Held back")
- `apps/mcp/src/engine.ts` — live `request_decision` pages get the same header row as the showcase 101
- `.kiro/specs/attention-budget/requirements.md` — REQ-AB-002/003/004/E4 amended, REQ-AB-006 added
- `.kiro/specs/sandbox/requirements.md` — REQ-SB-011/012 amended, REQ-SB-019 and REQ-SB-020 added
- `.kiro/specs/sandbox/design.md` — replay walk, page 300/301, ReplayResult `waited`
- `docs/kiro-journal.md` (this entry)

### The new After number

**After = 6** (was 1). Before = 60, Waited = 54, and 60 = 6 + 54. Both critical `sec-login` events reach the
owner.

## 2026-11-13 · spec `tv-ui` · glyph damage in the 1920×1080 recording + film mode

The architect recorded the public TV at 1920×1080 for the submission video. On page 101 the double-height
"Sign payment EUR 12000" read as "ELR 12000", "invoice" read as "irvoice", the zeros looked like diamonds, and
normal-height text was affected too. Spec first (REQ-GLYPH-001…006, REQ-FILM-001…004, REQ-TEST-006/007,
Tasks 16–18), then code and tests.

### What caused the glyph damage
- **The renderer ignored the 6 × 10 cell.** `font.ts`, Task 6 and the steering all say a teletext cell is
  6 × 10 source pixels: 5 glyph columns plus an empty gap column on the right, 9 rows plus an empty row below.
  `canvas-renderer.ts` instead divided the 12 × 20 cell by **5 × 9** (`CELL_W / 5 = 2.4`, `20 / 9 = 2.22`).
  Column 4, the right-hand stroke, therefore ran to x = 12, the cell edge, with no gap. The next character's
  column 0 started at the same x. The right stroke of U fused with the stem of R into one thick bar, so the eye
  read "U R" as "L R". The right stroke of n fused with the left arm of v, so "nv" read as "rv". It is not a
  missing stroke. It is a stroke that belongs to the wrong letter, which is why it showed only next to
  certain neighbours. The 2.4 px pitch also made stroke widths alternate 2, 3, 2, 3, 2, and the CSS 4:3 stretch
  (×2.77) magnified that into visibly uneven letters at 1920×1080.
- **Not the cause:** there is no smoothing or diagonal fill anywhere in the renderer, and the glyph table rows for
  U, n and o are correct. The SAA5050 / Bedstead **0 bitmap really is a diamond-shaped outline**
  (`04 0A 11 11 11 0A 04`). The real chip's character rounding makes it look oval, and we draw unrounded pixels
  on purpose (REQ-GLYPH-002 forbids diagonal fill, and the fidelity test would reject it). What changes now is
  that adjacent zeros in "12000" no longer touch. A lone 0, as in "101", will still look like a narrow diamond.
  If the architect wants SAA5050-style rounding, it is a separate, deliberate feature with its own test, not a fix.
- **A second, smaller defect:** the global `box-sizing: border-box` plus the canvas's 2 px border shrank a
  1000 px tall screen to 996 px, a vertical resample of ×1.992. `#tv-screen` is now `content-box` on desktop.
- **Same root cause as the 2026-11-01 "v renders as w" report.** Back then the bitmaps were locked with tests, but
  the cause was never found in code review. A v followed by a letter with a left stem picks up that stem and looks
  like w.

### The fix
- New pure `renderer/glyph-raster.ts`: `glyphRects(rows, cellW, cellH, part)` maps the 6 × 10 source cell onto
  whole pixels with the **pixel-centre rule**. At the native cell each source pixel is exactly 2 × 2 (2 × 4 at
  double height). Normal and double-height glyphs both go through it, and the two ad-hoc loops are gone.
- A correction to my own first draft: I first wrote the edges with `Math.round`. That disagrees with
  centre sampling on exact .5 boundaries, which real sizes hit: a 29 px cell at boundary 3 is 14.5, and a 47 px row
  at boundary 5 is 23.5. The edges are now `ceil(i·size/n − 0.5)` (round half down). The property test checks
  "on iff the source pixel under the centre is on", so it would have caught this.

### Why the earlier tests passed
- `font.test.ts` only checks the **table** (A, v, w, £, the block). The table was right.
- `canvas-renderer.test.ts` (T-RENDER-02) checks the **background colour** of one cell and counts that a revealed
  cell has "more than one fillRect". `clock.test.ts` checks that yellow strokes exist in cols 32–39. The
  property test T-RENDER-01 checks only bounds. **No test compared drawn pixels with the source bitmap, and none
  looked at the gap column.** Every check was about whether something was drawn, never where.
- The defect needs two letters side by side and a large scale before a human sees it. The smoke screenshots at
  1536×735 are scale 1 and nobody inspected them pixel by pixel.

### The tests that would have caught it
- `glyph-raster.prop.test.ts` (T-GLYPH-01): every code 0x20–0x7F, normal and double height, at scales 1, 2 and 3,
  and at 2.37 (each of the 28/29 × 47/48 cell sizes that scale produces). It asserts (a) every source on pixel
  has an on output pixel, (b) no output pixel is on where its whole source area is off, and (c) exact
  nearest-neighbour. Also a fast-check property over random bitmaps and cell sizes 6…80 × 10…120. The old
  renderer fails (b) on every glyph with a right-hand stroke: its column 4 covered x = 10..11, which is the gap
  column.
- `glyph-1080.test.ts` (T-GLYPH-02): renders a page through `CanvasRenderer` into a pixel buffer, models the
  browser's `pixelated` CSS upscale to the size `mount()` sets for 1920×1080 (1333×1000 normal, 1440×1080 film),
  and checks U, n, 0 and o cell by cell, normal and double height, plus "UR" and "nv" not touching. The CSS step
  is a **model** of nearest-neighbour, not a browser. A real-browser pixel check still belongs in Playwright.

### Film mode
- `?film=1` (only the exact value `1`): the 4:3 screen fills the window height (1440×1080 on 1920×1080), centred,
  with no border, padding or gap. If the window is narrower than 4:3, width is the limit. The remote panel and its
  language buttons are hidden (`hidden` attribute plus a CSS rule), and the cursor is `none` over the screen. The
  keyboard handler is unchanged, so digits and R/G/Y/C work. Without the flag the app behaves as before.
  Tests: `film.test.ts` and `app.film.test.ts` (T-FILM-01, both cases, in jsdom with `getContext` and `fetch` stubbed).
- `App.destroy()` now also clears the 500 ms flash interval, which had leaked.

### Not verified this session
- I had no shell, so **none of the new or existing tests were run, and neither were `tsc` and `biome`**. The architect
  should run `pnpm --filter @atlas/tv test --run` and `pnpm --filter @atlas/tv typecheck`, then rebuild `dist`.
  The deployed bundle still contains the old renderer. A real 1920×1080 browser recording is the final check.
- Web access was unavailable, so the claim that the SAA5050 zero is a diamond outline rests on the bundled table
  and memory. It is not checked against the Bedstead source.

### Tooling note
- In-place `str_replace` / `fs_append` edits were denied again this session, so `canvas-renderer.ts`, `style.css`,
  `app.ts`, `main.ts`, the tv-ui `requirements.md` / `tasks.md` and this journal were rewritten whole. The earlier
  journal entries were reproduced verbatim from a read of the file. A `git diff` on this file should show only the
  new entry; if it shows more, the old text came back altered.

### Changed / new files (2026-11-13)

New:
- `apps/tv/src/renderer/glyph-raster.ts`
- `apps/tv/src/renderer/glyph-raster.prop.test.ts`
- `apps/tv/src/renderer/glyph-1080.test.ts`
- `apps/tv/src/film.ts`, `apps/tv/src/film.test.ts`
- `apps/tv/src/app.film.test.ts`

Changed:
- `.kiro/specs/tv-ui/requirements.md` (REQ-GLYPH-001…006, REQ-FILM-001…004, REQ-TEST-006/007)
- `.kiro/specs/tv-ui/tasks.md` (Tasks 16–18)
- `apps/tv/src/renderer/canvas-renderer.ts` (glyphs via `glyphRects`; `mount(..., { film })`)
- `apps/tv/src/app.ts` (film option, hidden remote, no cursor, `bus` getter, flash timer cleared on destroy)
- `apps/tv/src/main.ts` (reads `?film=1`)
- `apps/tv/src/style.css` (`content-box` canvas; film-mode rules)
- `docs/kiro-journal.md` (this entry)

### Architect fix after Task 18 (13.11.2026)
One test of 141 failed: `edge(0, …)` returned -0 because `Math.ceil(-0.5)` is -0 in JavaScript, and `toBe(0)` uses Object.is. One-line fix in `glyph-raster.ts` (`+ 0`). Kiro's property tests found nothing wrong in the geometry itself; the failure was the sign of zero. After the fix: 141/141, typecheck clean, live bundle index-C9reyPZ1.js, re-recorded at 1920x1080 in film mode: "EUR" and "invoice" read correctly.

## 2026-11-13 · two defects from the 1920 × 1080 submission recording

Written without a shell (read/write tools only): nothing below was run. The architect runs
`pnpm --filter @atlas/mcp test` and `pnpm --filter @atlas/tv test --run`. Spec first (`mcp-contract` §9
REQ-BRK-001…007, `tv-ui` REQ-FILM-001/005/006), then tasks (T-BRK-01, Tasks 19–20), then code and tests.

### Defect 1 — a signed action changed under the viewer looked like a fresh request
- **Symptom:** sign EUR 12000, then the same agent calls `request_decision` for the same `actionId` with 99000.
  The page shows 99000, a new seal code, no SIGNED, pending again. Correct state, but nothing told the viewer
  that a signed action had been changed.
- **Cause:** `requestDecision` ended in `putAction` (`INSERT OR REPLACE`) with `state: "pending"`. The old row,
  including the seal that had been signed, was overwritten and nothing kept it, so neither `read_decision` nor
  the page could mention it. Not a seal bug: the seal did what it should.
- **A second defect behind it:** the one-time used mark (`used_seals`) was never cleared on re-request, so the
  new version looked pending but a press on it returned `SEAL_ALREADY_USED`. "Keep the notice until the new
  version is signed or skipped" could never have happened. Found by reading `pressDecisionKey`/`markSealUsed`
  while tracing the fix; no existing test re-requested after a press.
- **Fix:** `actions.brokenSeal` (nullable, with an `ALTER TABLE` migration for existing DB files). On
  re-request, a different seal over a `decided` action records the previous short code; a pending replaced
  version keeps the existing one; an identical seal changes nothing. A new version clears the used mark.
  `read_decision` returns `{ state: "pending", brokenSeal }`. Row 23 (under the seal row 22) carries
  red (0x01) + flash (0x08) + `SEAL BROKEN - was D1C21A`; a sign or skip clears the field and blanks that row,
  only if it is the broken-seal row.
- **Behaviour change to know about:** an identical re-request of a *decided* action now leaves it decided. Before
  it reset it to pending while the used mark stayed, a state that could never be signed again.
- **Assumption:** row 23 is free on a decision page (the layout fills from row 1; the TV's result line already
  uses row 23). A prompt long enough to reach row 23 would lose that row to the notice.
- **Tests:** `apps/mcp/test/broken-seal.contract.test.ts`: changed amount, changed recipient, identical
  re-request (decided and pending), change of a never-signed action (no notice), second change (keeps the
  original code), sign and skip clear it, replay still `SEAL_ALREADY_USED`, DB migration.

### Defect 2 — film mode cut the top of row 0 at 1920 × 1080
- **Symptom:** the tops of "101 DECISIONS" and the clock touch or are cut by the window edge.
- **What I checked first:** the row maths was already right. At 1920 × 1080 film mode gave a 1440 × 1080 box
  and `filmScreenSize` mapped rows 0…24 inside it exactly. So a test of the maths alone would have passed on
  the broken build. The defect had to be in what the maths does not cover: the box was exactly the window
  height (row 0 glyph tops sit on the cell's first pixel row, so there was zero slack above them); it was placed
  by flex centring in `#app` / `.tv-wrapper` (`max-height: 100%`), which depends on parent heights; and `mount`
  ran once at start, so a window that became shorter later (fullscreen, toolbar, scrollbar) left an oversized
  box clipped equally at top and bottom.
- **Not verified:** which of these hit the recording. I cannot open a browser here. All three are removed, so
  the fix does not depend on the answer, but the architect should re-record to confirm.
- **Fix:** `filmScreenSize` now builds the screen from whole-pixel cells with a 4 px inset
  (`FILM_MIN_INSET`): 1920 × 1080 → 35 × 42 px cells, 1400 × 1050 box at (260, 15); 1366 × 768 → 25 × 30,
  1000 × 750 at (183, 9). The wrapper is `position: fixed` at those integer offsets and a `resize` listener
  re-mounts and repaints (removed in `destroy()`). The screen is 30 px shorter than the window at 1080 on
  purpose; that is the price of a guaranteed gap. The grid has 25 rows (0…24), not 24; all 25 are checked.
- **Tests:** `film.test.ts` (sizes, inset, integer offsets, tiny windows throw), `film-rows.test.ts` (the check
  asked for: at 1920 × 1080 and 1366 × 768 the first and last rows are fully inside the box, each row owns
  exactly `cellH` screen rows, rows 0 and 24 are painted over the full canvas height, the box is inside the
  window, the header text top is ≥ 4 px from the edge), `app.film.test.ts` (fixed placement, re-layout on
  resize), `glyph-1080.test.ts` (new film size 1400 × 1050; glyph checks unchanged).
- **Lesson:** a check written from the same maths as the code cannot find a layout defect. The test that pays
  is the one that states the visible promise (a gap above row 0, a box inside the window after a resize), not
  the formula.

### Tooling note
- `str_replace` / `fs_append` were denied again, as predicted in the 2026-11-06 notes, so `store.ts`,
  `engine.ts`, `tools.ts`, `film.ts`, `app.ts`, `style.css`, the touched tests, the mcp-contract and tv-ui
  spec docs and this journal were rewritten whole, the same content plus the changes above. A `git diff` on this
  file should show only the new entry.

## 2026-12-02 · spec `live-show` · "Atlas Live" (written and implemented in one session, no shell)

Built the live show. A JSONL file from a private anonymiser becomes pages 400–403 and a new first row on page 100.
The spec came first (`.kiro/specs/live-show/{requirements,design,tasks}.md`, ids `REQ-LIVE-xxx`), then every task,
test first. Kiro has no shell here, so **nothing below has been run**. The architect runs `pnpm install` (fast-check was
added to `apps/mcp`), then vitest, tsc and biome.

### What was built (all under `apps/mcp/src/live/` unless noted)
- `contract.ts` `parseLiveLine`: the second privacy layer. Exactly 7 keys, the regexes and enums from the brief, and
  `at` must be a 15-minute multiple that is not in the future. The agent comes back as an integer. `now` is an
  optional second argument, so tests need no clock.
- `phrases.ts`: the only place with on-screen words. `vocabulary()` is the word set the property tests check pages against.
- `feed.ts` `LiveFeed`: `fs.watch` on the file and on its directory, a byte offset, a partial trailing line, CRLF.
  Truncation or a new inode triggers a re-read from 0. One `setTimeout` to the next 15-minute boundary, and
  `LiveFs`/`LiveClock` are injected. A line that grows past 202 characters is no longer buffered and is counted once
  as rejected.
- `budget.ts`, `view.ts`: live events become `AgentEvent`s and go through the editor (`validateEvent`,
  `mergeByDedupeKey`, `orderQueue`, `decideInterrupts`).
- `portrait.ts` and `fixtures/atlas-portrait.txt` (24×33 px, 11 rows), `pages.ts` (400–403, index 100, `enginePageSink`).
- `http.ts`: `GET /api/live` and `GET /api/live/stream` (SSE, `: keep-alive` every 25 s). `server.ts` starts the feed
  after `seedOnce` and closes it first in `close()`, which also ends open SSE streams. `config.ts`: `liveEventsFile`
  from `LIVE_EVENTS_FILE`. `contract.ts` (the MCP one) accepts `holdMosaics`/`releaseMosaics`. Hook
  `.kiro/hooks/live-privacy-check.json`.

### Design choices worth a second look
- **The double-height title is not beside the portrait.** The brief put it to the right of the portrait. In Level 1 a
  double-height row blanks the whole row below it (teletext-spec, Set-After table, and `PageBuilder` refuses writes to
  the shadow row), so a title on a portrait row would erase the next portrait row. The title is on rows 1–2 and the
  portrait on rows 3–13.
- **The portrait picture is 9 cells wide inside the 12 reserved cells.** Each row starts with two attribute cells
  (mosaic colour, hold) that show as blanks. Cell 11 must be blank so the closing alpha attribute (Set-After, which shows
  the held glyph) repeats nothing; otherwise the converter fails with `PORTRAIT_MARGIN`. The fixture is drawn so that
  the cell a colour change replaces falls at the hair/face boundary (cells 3 and 8), where the repeated neighbour reads
  as an edge.
- **Gap across midnight.** `decideInterrupts` only sees one day's prior interrupts, so a non-critical ask within 1 h of
  the previous day's last interrupt would get through. `budget.ts` holds it back before calling the editor.
- **Same-instant ties.** Times are rounded to 15 minutes, so many asks share an `at`. The walk orders by `at`, then
  urgency descending, then id, so the most urgent ask gets the interruption rather than the lowest id.
- **Page 100 copies the six existing rows** into `pages.ts` instead of extending `buildShowcaseIndexPage`, because the
  in-place edit to `engine.ts` was denied. `pages.test.ts` compares the live index with `demoSeedPages()[0]` row by row,
  so any drift fails. When an edit is possible, give `buildShowcaseIndexPage` an optional live label and delete the copy.
  The live feed overwrites the seeded 100 in the showcase at start.

### Could not verify
- Nothing was run: no tests, `tsc` or `biome`. The golden table in `portrait.test.ts` and the row and column numbers in
  `pages.test.ts` were worked out by hand from the fixture and the sextant bit table, and checked twice. If one fails,
  check that arithmetic before changing code.
- How the portrait looks. Colour-change cells repeat their left neighbour in the old colour, so the TV picture differs
  slightly from the fixture. Someone needs to look at it on a real screen.
- `fs.watch` on the host's file system. Network mounts may deliver no events. The real-file tests
  (`stand.live.test.ts`, `http.live.test.ts`) use a local temp dir. If the directory of `LIVE_EVENTS_FILE` does not
  exist at start, the directory watch fails (logged with its error code) and the file is not seen until a restart.
- Events older than 24 h leave the model, so an unanswered ask older than a day disappears from 401. That follows the
  input contract ("keep only events with at ≥ now − 24 h"). The owner should decide whether that is acceptable.
- The privacy hook fired after every save under `apps/mcp/src/live/`, but there was no shell to run it. The command is
  in the hook file.

### Tooling note
- `str_replace`, `fs_append`, `sed` and the `createHook` tool were denied. `config.ts`, `contract.ts`, `http.ts`,
  `server.ts`, `index.ts`, `package.json`, `phrases.ts`, `pages.ts`, `pages.test.ts` and `feed.test.ts` were rewritten
  whole, and the hook was written with `fs_write` in the existing v1 format.

## 2026-12-02 · spec `live-show` · fixes after the architect's run (T-LIVE-13…18)

The architect ran `apps/mcp` (vitest 247/252, 5 failures, tsc clean) and looked at the stand in a browser with a live
feed (42 events). The pages work and look good. Six fixes; nothing below was run (no shell). `str_replace` and
`fs_append` were denied again, so every file listed was written whole.

- **Fix 1, shared screen model (T-LIVE-13).** An alpha colour code (0x01–0x07) did not leave mosaic mode in `computeScreenModel`, so the side text on 400 drew "DIAL 300" as "DIAL ▚▖" and "CRITICAL! LOOK AT 401" lost its "!" and digits, on the TV too. Cause: `applySetAfter` said "Does NOT exit mosaic mode", and the steering line "leaves mosaic mode" was misread as "keeps" when it meant "exits". Now `state.isMosaic = false` there (ETSI EN 300 706 §12.2, hold state kept, the alpha attribute cell itself still shows the held mosaic), steering reworded to "switches to alphanumeric mode (exits mosaic mode)", new `screen-model.alpha-mode.test.ts` (`mosaicRed, holdMosaics, 0x7F, alphaWhite, "300!"` → text `3`,`0`,`0`,`!`). No existing test encoded the old behaviour: `screen-model.test.ts` never put text after an alpha colour in mosaic mode, and `screen-reader.test.ts` "mosaic cells are omitted" passes either way because its "TEXT" is 0x54–0x58, which is blast-through.
- **Fix 2, `phrases.test.ts` (T-LIVE-14).** The upper-case G0 check failed on the lower-case placeholder `{n}` itself; the test now strips `{n}` before matching (and still forbids any other brace).
- **Fix 3, portrait fixture (T-LIVE-15).** The architect redrew `atlas-portrait.txt` (three-quarter view, not touched by me): the golden table in `portrait.test.ts` was recomputed by hand for all 11 rows, and the cyan visor cells are now portrait rows 4 and 5, columns 7 and 8 (column 6 is the colour-change cell that repeats the red mosaic); `pages.test.ts` follows. Same hand-arithmetic risk as before: if a golden row fails, check the arithmetic first.
- **Fix 4, page 100 collision (T-LIVE-16).** The TV writes "Your channel: KEY" on row 19 of page 100 (`CHANNEL_ROW`) and it drew over the portrait. Page 100 now carries a bust crop (first 7 portrait rows, rows 12–18) with the caption beside it, row 19 stays empty, and a test checks row 19 is all 0x20 and rows 19–23 hold no portrait cell. REQ-LIVE-023 changed, REQ-LIVE-031 added.
- **Fix 5, `GET /api/decisions/:num` (T-LIVE-17).** It answered 404 for every page without a decision, so a browser logged a red console error on each page change (6 in a normal visit). It now answers `204 No Content` for any well-formed page number (1–8 plus two hex digits) with no decision, and keeps 404 for a malformed number; the 204 does not depend on the page being stored, because the TV also shows fixture pages. New `test/decisions-get.http.test.ts`, mcp-contract design note updated, REQ-LIVE-032 added. `apps/tv` untouched.
- **Fix 6, privacy tests re-checked (T-LIVE-18).** Read, not changed: `rowText` now returns the digits and "!" on portrait rows, `pageWords` takes letters only, and the forbidden-value check sees a few more cells that no template can produce, so by reading they still hold. They have not been run, and the save hook on `apps/mcp/src/live/` was not run either (no shell).

### Changed / new files (T-LIVE-13…18)
- Changed: `packages/teletext/src/screen-model.ts`, `.kiro/steering/teletext-spec.md`, `apps/mcp/src/live/pages.ts`, `apps/mcp/src/live/pages.test.ts`, `apps/mcp/src/live/phrases.test.ts`, `apps/mcp/src/live/portrait.test.ts`, `apps/mcp/src/http.ts`, `.kiro/specs/live-show/{requirements,design,tasks}.md`, `.kiro/specs/mcp-contract/design.md`, `docs/kiro-journal.md`.
- New: `packages/teletext/src/screen-model.alpha-mode.test.ts`, `apps/mcp/test/decisions-get.http.test.ts`.
- Still stale: `.kiro/specs/teletext-format/design.md` line 337 says alpha colour "leaves mosaic mode" (same misreading); not edited.

## 2026-12-02 · spec `tv-ui` · show mode "Atlas Live" (REQ-SHOW-001…020, Tasks 21–27)

For the architect to merge into `docs/kiro-journal.md` (another session was editing that file, so this entry lives here).
Written without a shell: nothing below was run. Every "expected" is reasoning, not a test result.

### What changed and why
- **Layout.** The TV set (bezel + glass + chin with the ON AIR lamp) is the hero, centred. The remote sits below it at every
  width. `showLayout(vw, vh, remoteH, bezel)` (pure, `src/show-layout.ts`) picks the largest whole-pixel scale of the 480 × 500
  canvas (4:3 display, 667 × 500 at 1×); below 1× it takes the fractional scale that fits width and height. `App.layout()`
  measures the remote (`offsetHeight`) and re-runs on `resize` and on a `ResizeObserver` of the remote.
- **CRT look** is CSS only: bezel, glow, rounded glass, static scanlines (`repeating-linear-gradient`, opacity .35), vignette. The
  canvas has no CSS transform; `image-rendering: pixelated`. Reduced motion removes scanlines and the lamp pulse.
- **Live.** One `GET /api/live` at load sets the lamp and picks the first page (400 on air, else 100; 800 ms limit, request aborted).
  Then one `EventSource` on `/api/live/stream` drives the lamp. A new `version` while page 100 or 400–403 is shown re-fetches that
  page and emits the new `PAGE_REFRESHED` event; only `PAGE_LOADED` plays the channel-change effect, so a refresh never flickers.
- **Remote.** Round Fastext keys without text, digits 1–9 0 (one row; 3 × 4 keypad with 0 centred on phones), icon keys (SVG house,
  `?`, SVG pause bars). Every key has `aria-label` and `title` from i18n (new keys `key.*`, `lang.*`, `live.*`). The language
  switcher is unchanged in behaviour.
- **Playwright** `e2e/show.test.ts`; `playwright.config.ts` reads `ATLAS_BASE_URL` (no web server when set). Fixture `400.tti`.

### Decisions to look at
- **Below 1× I used `min(width scale, height scale)`, not "width only".** On a phone the width wins, so the screen is full width as
  asked. On a short wide window (1536 × 500) width-only would give a 1470 px screen and a scroll; `min` keeps the set on screen.
  Scale never drops below 0.25 unless the width itself is smaller.
- **Rounding bug found by reasoning, before any run.** First draft used `floor(min(wScale, hScale))`. The 4:3 width is rounded
  (1333.33 → 1333), so at `availW = 1333` the width allows 2× but the floor gives 1×; the property test "largest scale that fits"
  would have failed. `showLayout` now adds a short loop that tries `k + 1` with the rounded width, and `show-layout.test.ts` has a
  case for it (1369 px wide allows 2×, 1368 px does not).
- **Stream error darkens the lamp.** The spec was silent; after an error the on-air state is unknown, and a lit lamp would lie.
  `EventSource` reconnects and the next message lights it again.
- **First page is now async** (waits for the probe, max 800 ms). A page dialled during the wait wins. Existing film tests stub
  `fetch` with a 404, so the probe answers "off air" and the old behaviour (page 100) is kept.
- **`vite preview` answers unknown `/api/*` with `index.html` (HTTP 200).** `/api/live` therefore returns HTML there. The probe
  treats a body that is not the contract shape as off air (`bad-body`), so the preview build lands on 100. The stream request gets
  the wrong MIME type, `EventSource` fails once, the lamp stays dark.
- **Old word labels are gone from the remote.** `remote.test.ts` had a test that read "Tartás" as the text of the hold key; it now
  reads the `aria-label` / `title` ("Oldal megtartása"). `smoke.test.ts` looked for `aria-label='red Fastext key'`; it now uses
  `data-key` plus the i18n label ("Red key"). Digit labels stay "Digit n" in EN, so older selectors still work.
- Phone: `#app` is top-aligned at ≤ 480 px so the set is at the top; wider screens centre the stack vertically.

### Could not verify (no shell)
- None of vitest, `tsc --noEmit`, biome, `vite build` or Playwright was run.
- **Remote height at 1536 × 735.** I estimate about 116 px (padding 20 + digit row 30 + gap 8 + Fastext row 34 + gap 8 + channel line
  about 12). With the set (500 + 2 × 18 + 18 chin) and the 12 px gap this is about 694 px of 735, so 1× fits. If the real
  height is more than about 150 px the screen falls to a fractional scale; the e2e check `Math.round(screen.height) % 500 === 0`
  would then fail on purpose.
- That `decodeTti` accepts `400.tti` as written: no ESC control codes (I could not be sure the write tool emits a real ESC byte), no
  empty `OL` lines (only rows 0, 2, 4, 6, 7, 24 are present), Fastext `FL,300,8FF,8FF,8FF,8FF,100`. The page is plain white text.
- jsdom details in `app.show.test.ts`: `vi.spyOn(HTMLElement.prototype, "offsetHeight", "get")`, `vi.mock` of `./renderer/fx.js`, and
  `vi.advanceTimersByTimeAsync` flushing the whole fetch → decode → emit chain in 5 ms steps (I call `flush()` twice where a page
  load must finish). If one of these is flaky, raise the step, not the assertions.
- `getComputedStyle(document.documentElement).scrollbarWidth` in the e2e test needs a Chromium that supports `scrollbar-width` (121+).
- Against a real stand (`ATLAS_BASE_URL`) page 101 may be a decision page; the red-key e2e step therefore accepts either a new
  `/api/pages/…` request or a request to `/api/decisions/…`.

### Tooling note
- `str_replace` and `fs_append` were denied again on existing files (and a shell call was denied), so `requirements.md`, `design.md`,
  `tasks.md`, `style.css`, `tv-state.ts`, `navigator.ts`, `canvas-renderer.ts`, `remote.ts`, `i18n.ts` and their tests, `app.ts`,
  `smoke.test.ts` and `playwright.config.ts` were rewritten whole. Expect large diffs. The old text is kept except where the show-mode
  work needed a change; short notes in `requirements.md` at REQ-SCR-008, REQ-FILM-004, REQ-REMOTE-004 and REQ-I18N-002 mark what show
  mode supersedes.

### Architect's review fixes (2026-12-02, Task 28; not run, no shell)
- Default-page race: the keyboard test now awaits the default-page decision (advance 900 ms, flush) before clearing the log; `App` also drops the default page once the user dials or presses any key (`_userActed`), with four new tests.
- 204 No Content: `fetchDecisionMeta` treats 204 like 404 (no decision, body not read); new `decision-api.test.ts` covers 204, 404, 200 and a network error.
- Favicon: inline SVG data URI in `index.html` (teal `#3ad6c4` rounded square, red dot), so `/favicon.ico` is no longer requested.
- Phone remote: at ≤ 480 px only, smaller padding and gaps, nav and language on one row, all keys ≥ 40 px high; desktop CSS unchanged (`style.css` rewritten whole again; `str_replace` was denied).

## 2026-12-02 · architect review of Atlas Live (live-show + tv-ui show mode)

- **Two Kiro sessions in parallel**, one per spec (apps/mcp + packages vs apps/tv), each with its own journal file so neither rewrote the other's entry; merged here.
- **Real teletext defect found by the live check, not by tests:** digits next to the portrait were drawn as mosaics. Cause in the shared screen model (alpha colour did not exit mosaic mode); the steering line was ambiguous. Kiro fixed the model, the steering and added tests (round 2).
- **Live-stand Playwright found a pre-existing UX defect:** on decision page 101 the on-screen red key was disabled (no red FL link), so only keyboard users could sign. Fixed by the architect (REQ-SHOW-024).
- **Privacy proven on the running stand:** a line with extra `name`/`amount`/`url` keys and a line with `"agent":"Igor"` were rejected (`REJECTED LINES` on 403 counted them); none of IGOR, KOLOSOV, 12000, HTTPS, EVIL appears on pages 100/400–403.
- **Event-driven proven:** appending a line to the file pushed a new SSE `version` and page 400 on an open TV showed the new board line without a reload; a stand started before the file existed went on air when the file appeared.
- **Review round (coordinator, 07:03):** screen too small on 1536 × 735 and portrait unreadable. The architect changed the layout rule to whole-pixel rows (800 × 600 instead of 667 × 500, REQ-SHOW-026), made the desktop remote one strip (REQ-SHOW-025) and redrew the portrait (front view, 14 cells, blue visor, T-LIVE-19).
- Small test fixes by the architect after Kiro's second pass: nested bus-event order in one TV test; `/api/decisions/999` is not a page number (magazine 9), test uses 899; Playwright phone project on Chromium.
- Lesson: a test written against the same screen model as the page builder cannot see that the model itself is wrong — the browser screenshot did.
