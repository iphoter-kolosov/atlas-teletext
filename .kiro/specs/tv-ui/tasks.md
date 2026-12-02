# TV UI — Tasks

All tasks target `apps/tv`. Estimated ≤ 1 hour each.
All tasks are test-first unless the task is "scaffold" or "e2e only".
Pure logic tasks use vitest + fast-check; DOM/canvas tasks use vitest with a jsdom/canvas stub.

Dependency order matters: complete tasks in the numbered sequence.
A task is "done" when its tests pass and `biome check` reports no errors.

---

## ✅ Task 1 — Project scaffold

Set up `apps/tv` as a Vite + TypeScript (strict) app inside the pnpm workspace.

Deliverables:
- `apps/tv/package.json` with dev-deps: `vite`, `typescript`, `vitest`, `@playwright/test`, `biome` (shared from root), `@atlas/teletext` (workspace dep).
- `apps/tv/tsconfig.json` extending `../../tsconfig.base.json`.
- `apps/tv/vite.config.ts` — Vite plugin that intercepts `GET /api/pages/:num` and reads from `fixtures/<num>.tti`; 404 if file absent.
- `apps/tv/vitest.config.ts`.
- `apps/tv/index.html` with a single `<div id="app">`.
- `apps/tv/src/main.ts` — empty entry that logs "Atlas TV".
- `apps/tv/fixtures/100.tti` — a minimal valid index page (magazine 1, page 00, white header "ATLAS INDEX", rows 1–5 with placeholder text, no Fastext links).
- `apps/tv/fixtures/101.tti` — decisions waiting page (white header "DECISIONS WAITING", rows 1–5, red link = 200, green = 300).

No tests in this task. Acceptance: `pnpm --filter @atlas/tv dev` starts without error.

---

## ✅ Task 2 — Dial state machine

Implement and test `src/nav/dial.ts`.

Deliverables:
- `src/nav/dial.ts` — pure `dialDigit(state, digit)` → `DialOutput` and `dialReset()`.
- `src/nav/dial.test.ts` — unit tests:
  - empty → 1 digit → 2 digits → 3 digits emits `complete`.
  - non-digit input is ignored.
  - reset clears buffer.
- `src/nav/dial.prop.test.ts` — property T-DIAL-01:
  fast-check generates arbitrary sequences of digits; asserts that exactly one `complete` event fires every 3 digits and zero `complete` events fire for fewer than 3 digits since last reset.

---

## ✅ Task 3 — Page API adapter and Fastext routing

Implement and test `src/api/page-api.ts`, `src/api/keys-api.ts`, and the Fastext constraint.

Deliverables:
- `src/api/page-api.ts` — `fetchPage(num)` using `fetch` + `decodeTti`.
  Throws typed errors `PageNotFoundError` and `PageDecodeError` (no silent fallbacks).
- `src/api/keys-api.ts` — stub `postKeyPress(page, key)` that always resolves.
- `src/api/page-api.test.ts` — unit tests with MSW (mock service worker) or a `fetch` stub:
  - 200 response with valid fixture `.tti` → returns `TeletextPage[]`.
  - 404 response → throws `PageNotFoundError`.
  - Malformed body → throws `PageDecodeError`.
- `src/nav/navigator.prop.test.ts` — property T-FASTEXT-01:
  fast-check generates a `TeletextPage` and a key index 0–3;
  asserts that the resulting target page address is always in `fastextLinks[key]`
  when the link is present, and that no navigation event fires when the link is absent.

---

## ✅ Task 4 — TV state bus and navigator

Implement `src/state/tv-state.ts` and `src/nav/navigator.ts`.

Deliverables:
- `src/state/tv-state.ts` — typed `TvState` record, `TvEvent` union, minimal event bus
  (subscribe / emit, no external deps).
- `src/nav/navigator.ts` — `Navigator` class wiring dial, page-api, subpage rotation,
  HOLD, REVEAL into the state bus.
- `src/state/tv-state.test.ts` — unit tests:
  - Emitting `DIGIT_ENTERED` three times dispatches `PAGE_REQUESTED` once.
  - `HOLD_PRESSED` freezes subpage rotation.
  - `REVEAL_PRESSED` toggles reveal state.
  - Loading an absent page triggers `PAGE_NOT_FOUND` after timeout (fake timers).

---

## ✅ Task 5 — Mosaic rasteriser

Implement and test `src/renderer/mosaic.ts`.

Deliverables:
- `src/renderer/mosaic.ts` — `paintMosaic(ctx, x, y, w, h, glyphCode, fg, bg, separated)`.
  Uses `ctx.fillRect` calls only; no pixel-level ops.
- `src/renderer/mosaic.test.ts` — unit tests with an `OffscreenCanvas` (node-canvas or
  jsdom-canvas stub):
  - Glyph 0x7F (all 6 bits set, contiguous) fills all 6 sub-regions with `fg`.
  - Glyph 0x20 (no bits except the always-set 0x20) fills all sub-regions with `bg`.
  - Separated mode leaves a 1 px gap on each edge of each sub-region.
  - Bit positions match the teletext-spec.md table (0x01=top-left, 0x40=bottom-right).

---

## ✅ Task 6 — G0 font

Implement `src/renderer/font.ts` from the bundled table `apps/tv/assets/g0-english-bedstead.json` (architect-provided, extracted from
Bedstead, CC0 — do NOT invent bitmaps). Each glyph: 9 rows × 5 px, bit 4 = leftmost pixel. Teletext cell = 6×10 source pixels
(5 px glyph + 1 px gap on the right, 9 rows + 1 empty row below); double height scales the 10 rows to 20.

Deliverables:
- `src/renderer/font.ts` — `getGlyph(code: number): readonly number[]` (9 rows) for 0x20–0x7F; import the JSON (Vite JSON import).
  Unknown code → error, not a silent block.
- `src/renderer/font.test.ts`: space is all zeros; 0x41 ("A") equals [4,10,17,17,31,17,17,0,0]; 0x7F is the full block;
  0x23 is "£" (English national option), every code 0x20–0x7F has exactly 9 rows.
- Attribution comment (Bedstead, CC0, SAA5050) at the top of the file and in the README.

---

## ✅ Task 7 — Canvas renderer

Implement and test `src/renderer/canvas-renderer.ts`.

Deliverables:
- `src/renderer/canvas-renderer.ts` — `CanvasRenderer` class:
  - `mount(canvas: HTMLCanvasElement, viewportW: number, viewportH: number)` — sets cell size and scale.
  - `paint(model: CellDisplay[][], reveal: boolean, flashPhase: boolean)` — full page paint.
  - `paintClockCells(cells: CellDisplay[])` — repaints only columns 32–39 of row 0.
  - `computeScale(viewportW: number, viewportH: number): number` — exposed for tests.
- `src/renderer/canvas-renderer.prop.test.ts` — property T-RENDER-01.
- `src/renderer/canvas-renderer.test.ts` — pixel probe T-RENDER-02.

---

## ✅ Task 8 — Clock and header

Implement `src/renderer/clock.ts` and the header-row rendering logic.

Deliverables:
- `src/renderer/clock.ts` — `startClock(renderer, state)`:
  - Uses `Intl.DateTimeFormat` with `timeZone: "Europe/Budapest"`.
  - Calls `renderer.paintClockCells(...)` every second.
  - While `state.hold` is true, paints "HOLD    " in the clock area.
- `src/renderer/clock.test.ts` (all passing).

---

## ✅ Task 9 — Channel-change effect

Implement `src/renderer/fx.ts`.

Deliverables:
- `src/renderer/fx.ts` — `playChannelChange(canvas, onDone, reducedMotion)`.
- `src/renderer/fx.test.ts` (all passing).

---

## ✅ Task 10 — Accessible screen mirror

Implement `src/screen-mirror.ts`.

Deliverables:
- `src/screen-mirror.ts` — `createScreenMirror()`.
- `src/screen-mirror.test.ts` (all passing).

---

## ✅ Task 11 — On-screen remote (DOM + i18n)

Implement `src/remote/remote.ts` and `src/remote/i18n.ts`.

Deliverables:
- `src/remote/i18n.ts` — string table for EN / HU / RU, `t(key, lang)` function.
- `src/remote/remote.ts` — `createRemote(container, bus, lang)`.
- `src/remote/i18n.test.ts` (all passing).
- `src/remote/remote.test.ts` (all passing).
- `src/remote/keyboard.ts` — `attachKeyboard(window, bus)`, unit-tested.

---

## ✅ Task 12 — App wiring

Wire all modules together in `src/app.ts` and `src/main.ts`.

Deliverables:
- `src/app.ts` — `App` class: creates state, navigator, renderer, clock, remote, mirror.
- `src/main.ts` — instantiates `App`, mounts to `#app`.

No automated test in this task — the Playwright smoke test (Task 14) covers it.

---

## ✅ Task 13 — CSS and layout

Implement `src/style.css` with the responsive layout from design.md.

Deliverables:
- `src/style.css` (complete).

Visual review only; no automated CSS test in this task.

---

## Task 14 — Playwright smoke test

Implement `e2e/smoke.test.ts`.

Deliverables:
- `apps/tv/e2e/smoke.test.ts`
- `apps/tv/playwright.config.ts`
- Acceptance: both tests pass and screenshots are committed.

---

## Task 15 — Property test: Fastext invariant

Complete the T-FASTEXT-01 property test (stub created in Task 3, expanded here).

Deliverables:
- Expand `src/nav/navigator.prop.test.ts` with 200-run property test.

---

## Task 16 — Glyph rasteriser on the 6 × 10 source cell (REQ-GLYPH-001…003, 006)

Defect from the 1920×1080 recording: "EUR" read as "ELR", "invoice" as "irvoice". The renderer spread the 5 glyph
columns over the whole 12 px cell (2.4 px each) and the 9 rows over 20 px, dropping the gap column and gap row.
Column 4 of one letter touched column 0 of the next, so a right stroke fused with the following letter's stem.

Deliverables:
- `src/renderer/glyph-raster.ts` — pure `glyphRects(rows, cellW, cellH, part)` returning whole-pixel rectangles
  over the 6 × 10 source cell with rounded edges; `part` = `"whole" | "top" | "bottom"`. Rejects non-integer or
  too-small cells with a `RangeError` (no silent fallback).
- `src/renderer/canvas-renderer.ts` — normal and double-height glyphs both go through `glyphRects`; the two
  old ad-hoc loops are removed.
- `src/style.css` — `#tv-screen { box-sizing: content-box }` (REQ-GLYPH-006).

---

## Task 17 — Glyph fidelity tests (REQ-GLYPH-004, REQ-GLYPH-005)

Deliverables:
- `src/renderer/glyph-raster.prop.test.ts` — T-GLYPH-01: every code 0x20–0x7F × parts × scales {1, 2, 3, 2.37};
  2.37 is tested at every whole-pixel cell width/height it produces across the 40 × 25 grid; plus a fast-check
  property over arbitrary bitmaps and arbitrary cell sizes 6…80 × 10…120.
- `src/renderer/glyph-1080.test.ts` — T-GLYPH-02: render a page through `CanvasRenderer` into a pixel buffer,
  model the browser's nearest-neighbour CSS scale to the size `mount` sets for 1920 × 1080 (normal and film mode),
  and check U, n, 0, o (normal and double height) cell by cell against their source bitmaps.

---

## Task 18 — Film mode (REQ-FILM-001…004, REQ-TEST-007)

Deliverables:
- `src/film.ts` — `isFilmMode(search)` (true only for `film=1`) and `filmScreenSize(vw, vh)` (4:3, full height,
  width-limited fallback). *Superseded by Task 19 for the sizing rule.*
- `src/renderer/canvas-renderer.ts` — `mount(canvas, vw, vh, { film })`: film mode uses `filmScreenSize` for the CSS size.
- `src/app.ts` — `new App(container, { film })`: in film mode the remote container is `hidden`, the screen
  wrapper and canvas get `cursor: none`, the wrapper gets class `tv-wrapper--film`; keyboard wiring unchanged.
  Read-only `bus` getter for tests.
- `src/main.ts` — passes `isFilmMode(location.search)`.
- `src/style.css` — `.tv-wrapper--film` removes padding, gap and the canvas border.
- `src/film.test.ts` — unit tests for `isFilmMode` / `filmScreenSize`.
- `src/app.film.test.ts` — T-FILM-01, both with and without the flag.

---

## Task 19 — Film mode: whole-pixel rows, safe inset, fixed placement (REQ-FILM-001, 005)

Defect from the 1920×1080 recording: the top of row 0 ("101 DECISIONS", the clock) touched or was cut by the
window edge. Cause: the screen was exactly as tall as the window (1080 px, row 0 on the edge) and was placed by
flex centring inside `#app`/`.tv-wrapper` with `max-height: 100%`; `mount` ran once, so a window that became
shorter after load (fullscreen, toolbar, scrollbar) clipped equal slices off the top and bottom, and the box math
alone could not prevent it.

Deliverables:
- `src/film.ts` — `FILM_MIN_INSET = 4`; `filmScreenSize(vw, vh)` returns `{ cssW, cssH, cellW, cellH, offsetX,
  offsetY }` per REQ-FILM-001 (cssW = 40·cellW, cssH = 25·cellH, integer offsets); throws `RangeError` when the
  window is too small for one pixel per cell (no silent fallback).
- `src/app.ts` — in film mode the wrapper is `position: fixed` at the offsets with the size; a `resize` listener
  re-mounts, re-sizes the FX canvas, re-places the wrapper and repaints; removed in `destroy()`.
- `src/style.css` — `.tv-wrapper--film { position: fixed; max-width: none; max-height: none; }`.
- Update the 1080 expectations (1400 × 1050) in `glyph-1080.test.ts`, `film.test.ts`, `app.film.test.ts`.

---

## Task 20 — Film mode row check (REQ-FILM-006, REQ-TEST-008)

Deliverables:
- `src/film-rows.test.ts` — T-FILM-02: at 1920 × 1080 and 1366 × 768, model the nearest-neighbour scale and check
  the box is inside the window with ≥ `FILM_MIN_INSET` above and below, the first screen pixel row shows canvas
  row 0, the last shows canvas row 24, each of the 25 rows owns exactly `cellH` screen pixel rows; and
  `CanvasRenderer` paints the backgrounds of rows 0 and 24 over canvas y 0…499.
- `src/app.film.test.ts` — fixed position and offsets at both windows, and re-layout after a `resize`.

Not run: this session has no shell; the architect runs `pnpm --filter @atlas/tv test --run`.

---

# Show mode — "Atlas Live" (REQ-SHOW-001…020)

Added 2026-12-02. Every task is test-first: the test file is written before the module it covers.
Not run: this session has no shell; the architect runs `pnpm --filter @atlas/tv test --run`, `tsc`, `biome`,
`vite build` and Playwright.

## ✅ Task 21 — Show layout maths (REQ-SHOW-002, 003; T-SHOW-01)

Deliverables:
- `src/show-layout.test.ts`, `src/show-layout.prop.test.ts` (written first): whole-pixel scale when ≥ 1 fits and
  it is the largest that fits; fit-to-width below 1× (390 × 844 → full width inside the 8 px bezel); never wider
  than `vw`; shrinks for short windows; `RangeError` on invalid input; monotonic in `vh`.
- `src/show-layout.ts` — `showLayout(vw, vh, remoteH, bezel)`, `showBezel(vw)`, constants `SHOW_BEZEL`,
  `SHOW_BEZEL_PHONE`, `SHOW_CHIN`, `SHOW_GAP`, `SHOW_MIN_SCALE`.
- `src/renderer/canvas-renderer.ts` — `mount(..., { size })` option: a ready-made `{ scale, cssW, cssH }` wins over
  the integer-scale rule.

## ✅ Task 22 — Live status, default page, refresh rule (REQ-SHOW-011, 012; T-SHOW-02)

Deliverables:
- `src/live/live.test.ts` (first): `parseLiveStatus` strictness; `parseLiveMessage`; `defaultPageFor`; `probeLive` /
  `chooseDefaultPage` with a fake `fetch` and fake timers (on air → 400; off air, 404, 500, network error, bad body,
  slower than 800 ms, never answering → 100; the request is aborted; no timer left behind); `isLivePage`
  (100, 400–403 only); `shouldRefresh`.
- `src/live/live.ts` — the functions above; off air is a result with a reason code, not a swallowed error.

## ✅ Task 23 — SSE feed and ON AIR lamp (REQ-SHOW-008…011; T-SHOW-03)

Deliverables:
- `src/live/feed.test.ts` (first): a fake `EventSource` source; lamp lit / dark from `onAir`; stream error darkens the
  lamp; unusable messages are ignored with a warning; the stream opens once; refresh asked only for a new `version`
  on 100 / 400–403; lamp `role="status"` and `aria-label` in EN, RU, HU.
- `src/live/lamp.ts` — `Lamp`: `div#on-air-lamp[role=status]`, `set`, `setLang`.
- `src/live/feed.ts` — `LiveFeed`, `LiveSource`, `browserSource` (adapter over `EventSource`).
- `src/state/tv-state.ts` — new event `PAGE_REFRESHED`; `src/nav/navigator.ts` handles it (drops a late answer,
  keeps the subpage index, does not touch rotation, HOLD or decision state).

## ✅ Task 24 — Compact remote with icons, i18n labels (REQ-SHOW-013…015; REQ-SHOW-010 labels)

Deliverables:
- `src/remote/i18n.test.ts`, `src/remote/remote.test.ts` (updated first): new keys in EN/RU/HU; Fastext keys
  without text; digits 1–9, 0; 0 centred in the keypad; SVG / `?` icons; every key has `aria-label` and `title`
  that follow the language; language buttons stay RU · EN · HU minus the current one.
- `src/remote/i18n.ts` — keys `key.*`, `lang.*`, `live.*`.
- `src/remote/remote.ts` — redesigned DOM, `updateLang` rewrites all labels.

## ✅ Task 25 — Show layout in the app, CSS, CRT look (REQ-SHOW-001, 004…007, 016, 017; T-SHOW-04)

Deliverables:
- `src/app.show.test.ts`, `src/style.show.test.ts` (first): DOM order (remote after the set), sizes at 1536 × 735 and
  390 × 844, re-layout on resize, film mode unchanged; default page on air / off air / 404 / timeout / user already
  dialled; lamp from the probe and from the stream, no polling, language, `destroy()`; live refresh with no
  channel-change effect and nothing on other pages; keyboard and language switcher; stylesheet guards (no ellipsis,
  scrollbars hidden, scanlines, vignette, reduced motion, canvas has no transform).
- `src/app.ts` — set + chin + lamp + overlays, `showLayout` on start / resize / remote `ResizeObserver`, first page
  decided by `probeLive` (800 ms), `LiveFeed`, `PAGE_REFRESHED` repaint without `playChannelChange`.
- `src/style.css` — show layout, bezel, glass, scanlines, vignette, lamp, compact remote, phone layout.

## ✅ Task 26 — Fixture 400, Playwright show tests, base URL (REQ-SHOW-017…020; T-SHOW-05)

Deliverables:
- `fixtures/400.tti` — header row, "ATLAS LIVE", "OFF AIR - SEE 300".
- `e2e/show.test.ts` — at 1536 × 735 and 390 × 844: no horizontal scroll, no `text-overflow: ellipsis`, scrollbars
  hidden, remote below the screen, both centred, 101 by keyboard and by clicks (one request each), red Fastext key,
  dial 400, icon-only keys with labels, film mode unchanged, reduced motion; with `ATLAS_BASE_URL` also lamp lit and
  400 as the default page. Screenshots `e2e/screenshots/show-<viewport>-<page>.png`.
- `playwright.config.ts` — `ATLAS_BASE_URL` → no `webServer`, that URL as `baseURL`.
- `e2e/smoke.test.ts` — selectors follow the new key labels.

## ✅ Task 27 — Journal entry (REQ-SHOW)

Deliverables:
- `.kiro/specs/tv-ui/journal-show.md` — dated entry for the architect to merge into `docs/kiro-journal.md`.

## ✅ Task 28 — Show mode: fixes after the architect's browser check (2026-12-02)

The architect ran vitest (253/254), tsc (clean), vite build (OK) and checked 1536 × 735 and 390 × 844 in a real browser
against a stand with a live feed. Not run here (no shell); the architect re-runs `pnpm --filter @atlas/tv test --run`,
`tsc` and `biome`.

### ✅ Task 28.1 — Default-page race (REQ-SHOW-012)
- `src/app.show.test.ts`: the keyboard test first advances past the probe (900 ms) and flushes promises, checks the
  default page was requested, clears the event log, then presses keys. The assertion is unchanged.
- `src/app.ts`: `_userActed` is set by any dial / key event (`DIGIT_ENTERED`, `PAGE_REQUESTED`, `FASTEXT_PRESSED`,
  `INDEX_PRESSED`, `HOLD_PRESSED`, `REVEAL_PRESSED`); if set, the default-page choice is dropped.
- New tests: half-dialled number, HOLD key, click on a remote key, and a control without input.

### ✅ Task 28.2 — `204 No Content` means no decision
- `src/api/decision-api.ts`: 204 is treated like 404 (null, body not read).
- `src/api/decision-api.test.ts` (new): 204, 404, 204 does not read the body, 200 with a decision, network error.

### ✅ Task 28.3 — Favicon
- `index.html`: inline SVG data URI, teal `#3ad6c4` rounded square with a red dot (the ON AIR lamp).

### ✅ Task 28.4 — Phone remote height (≤ 480 px only)
- `src/style.css`: padding 12 → 8, gaps 8 → 6, keypad gap 6 → 4; navigation and language share one row; every key at
  least 40 px high (digits 56 × 40, Fastext 40 × 40, nav 44 × 40, language min 44 × 40). Desktop rules unchanged.

### ✅ Task 29 — Architect review fixes (2026-12-02, done by the architect after two Kiro passes)
- 29.1 `app.show.test.ts` key-order test: the bus emits nested events synchronously, so the key events are compared
  in order without `PAGE_REQUESTED`, and the page requests are checked separately (first 101, last 100).
- 29.2 REQ-SHOW-024: `remote.updateFastext(page, decisionPending)`; `app.ts` passes it on every repaint and on
  `DECISION_META`. Test in `remote.test.ts`. Found by Playwright against the live stand (red key disabled on 101).
- 29.3 REQ-SHOW-025: desktop remote is one strip (style.css `#remote` grid "fastext digits nav lang").
- 29.4 REQ-SHOW-026: `showLayout` uses whole-pixel rows; unit, property, app and e2e tests updated
  (1536 × 735 → 800 × 600, was 667 × 500).
- 29.5 `playwright.config.ts`: the phone project runs on Chromium (Pixel 7 profile, 390 × 844); WebKit is not
  installed on the build host.

---

## Done criteria for the whole spec

- All vitest tests pass: `pnpm --filter @atlas/tv test --run`.
- Playwright smoke and show tests pass: `pnpm --filter @atlas/tv exec playwright test`.
- `biome check apps/tv/src` reports zero errors.
- Screenshots at 1536×735 and 390×844 are committed to `e2e/screenshots/`.
- No `any` in TypeScript source.
- `docs/kiro-journal.md` updated with any corrections made during implementation.
