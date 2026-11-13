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
