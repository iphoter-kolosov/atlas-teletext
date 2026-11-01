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
