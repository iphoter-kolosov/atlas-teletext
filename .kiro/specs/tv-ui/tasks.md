# TV UI — Tasks

All tasks target `apps/tv`. Estimated ≤ 1 hour each.
All tasks are test-first unless the task is "scaffold" or "e2e only".
Pure logic tasks use vitest + fast-check; DOM/canvas tasks use vitest with a jsdom/canvas stub.

Dependency order matters: complete tasks in the numbered sequence.
A task is "done" when its tests pass and `biome check` reports no errors.

---

## Task 1 — Project scaffold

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

## Task 2 — Dial state machine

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

## Task 3 — Page API adapter and Fastext routing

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

## Task 4 — TV state bus and navigator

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

## Task 5 — Mosaic rasteriser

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

## Task 6 — G0 font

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

## Task 7 — Canvas renderer

Implement and test `src/renderer/canvas-renderer.ts`.

Deliverables:
- `src/renderer/canvas-renderer.ts` — `CanvasRenderer` class:
  - `mount(canvas: HTMLCanvasElement, viewportW: number, viewportH: number)` — sets cell size and scale.
  - `paint(model: CellDisplay[][], reveal: boolean, flashPhase: boolean)` — full page paint.
  - `paintClockCells(cells: CellDisplay[])` — repaints only columns 32–39 of row 0.
  - `computeScale(viewportW: number, viewportH: number): number` — exposed for tests.
- `src/renderer/canvas-renderer.prop.test.ts` — property T-RENDER-01:
  fast-check generates a `TeletextPage`; asserts `paint` accesses only rows 0–24
  and columns 0–39 by wrapping the model in a Proxy that throws on out-of-bounds access.
- `src/renderer/canvas-renderer.test.ts` — pixel probe T-RENDER-02:
  renders the `100.tti` fixture; samples a pixel in row 1 column 5;
  confirms the canvas colour matches the `fg` or `bg` of `computeScreenModel`'s output
  for that cell. Uses `node-canvas` or an `OffscreenCanvas` in the test environment.

---

## Task 8 — Clock and header

Implement `src/renderer/clock.ts` and the header-row rendering logic.

Deliverables:
- `src/renderer/clock.ts` — `startClock(renderer, state)`:
  - Uses `Intl.DateTimeFormat` with `timeZone: "Europe/Budapest"`.
  - Calls `renderer.paintClockCells(...)` every second.
  - While `state.hold` is true, paints "HOLD    " in the clock area.
- `src/renderer/clock.test.ts`:
  - Output string is exactly 8 characters: "HH:MM:SS".
  - "HOLD" string is exactly 8 characters.
  - Clock does not trigger a full page repaint (spy on `paint`; assert it is not called).

---

## Task 9 — Channel-change effect

Implement `src/renderer/fx.ts`.

Deliverables:
- `src/renderer/fx.ts` — `playChannelChange(canvas, onDone, reducedMotion)`:
  - If `reducedMotion` is true: calls `onDone` immediately.
  - Otherwise: two frames of random colour noise, then a 100 ms linear fade from black,
    then `onDone`. Total ≤ 200 ms.
  - Never delays user input (does not block the event loop; canvas is composited above
    or replaced after `onDone`).
- `src/renderer/fx.test.ts`:
  - `reducedMotion = true` → `onDone` called synchronously.
  - `reducedMotion = false` → `onDone` called within 250 ms (fake timers).

---

## Task 10 — Accessible screen mirror

Implement `src/screen-mirror.ts`.

Deliverables:
- `src/screen-mirror.ts` — `createScreenMirror(): { el: HTMLElement; update(page: TeletextPage): void }`.
  Creates the `<div role="region" aria-label="Teletext page" aria-live="polite">` element
  (visually hidden). `update` calls `screenReaderText` and sets `textContent`.
- `src/screen-mirror.test.ts`:
  - `update` with a page containing only row 1 text "HELLO WORLD" sets `el.textContent`
    to a string containing "HELLO WORLD".
  - Double-height shadow rows are absent from the output (delegated to `screenReaderText`).

---

## Task 11 — On-screen remote (DOM + i18n)

Implement `src/remote/remote.ts` and `src/remote/i18n.ts`.

Deliverables:
- `src/remote/i18n.ts` — string table for EN / HU / RU, `t(key, lang)` function.
- `src/remote/remote.ts` — `createRemote(container, bus, lang)`:
  Builds the DOM structure from design.md. Emits `TvEvent`s on button clicks.
  Calls `updateFastext(links)` to enable/disable coloured keys.
  Calls `updateLang(lang)` to relabel buttons.
- `src/remote/i18n.test.ts`:
  - Every `I18nKey` is defined for all three languages.
  - No label string exceeds 12 characters.
- `src/remote/remote.test.ts`:
  - Clicking digit "1" then "0" then "1" emits `DIGIT_ENTERED` three times, then
    `PAGE_REQUESTED` with "101".
  - Fastext button for an absent link is disabled.
  - Language switcher emits `LANG_CHANGED`.
- `src/remote/keyboard.ts` — `attachKeyboard(window, bus)`: maps the keys from
  REQ-REMOTE-002. Unit-tested with synthetic `KeyboardEvent`.

---

## Task 12 — App wiring

Wire all modules together in `src/app.ts` and `src/main.ts`.

Deliverables:
- `src/app.ts` — `App` class: creates state, navigator, renderer, clock, remote, mirror;
  subscribes to state events; calls the appropriate modules.
- `src/main.ts` — instantiates `App`, mounts to `#app`.
- Manual smoke check: `pnpm --filter @atlas/tv dev`, open browser, confirm:
  - Page 100 loads and displays.
  - Dialling "1", "0", "1" loads page 101.
  - Red Fastext key navigates if page 101 has a red link.
  - Clock ticks.

No automated test in this task — the Playwright smoke test (Task 14) covers it.

---

## Task 13 — CSS and layout

Implement `src/style.css` with the responsive layout from design.md.

Deliverables:
- `src/style.css`:
  - Root: `background: #000; color: #fff; font-family: monospace`.
  - Canvas: `image-rendering: pixelated; display: block`.
  - Remote: flex column on ≤ 480 px, flex row on > 480 px.
  - Fastext button colours (CSS custom properties `--key-red`, etc.).
  - `prefers-reduced-motion` media query suppresses transition/animation.
  - No visible scrollbars on either viewport.
- Visual review only; no automated CSS test in this task.

---

## Task 14 — Playwright smoke test

Implement `e2e/smoke.test.ts`.

Deliverables:
- `apps/tv/e2e/smoke.test.ts`:
  - Fixture: starts `vite preview` before tests.
  - Test "desktop smoke" (1536 × 735):
    1. Navigate to `/`.
    2. Assert page 100 header "ATLAS INDEX" is visible on canvas
       (via screen-mirror text, not pixel probe).
    3. Dial "1", "0", "1" via keyboard.
    4. Assert page 101 is loaded (screen-mirror contains expected text).
    5. Press "R" (red Fastext).
    6. Assert navigation occurred (URL or screen-mirror changes).
    7. Screenshot saved to `e2e/screenshots/desktop.png`.
  - Test "mobile smoke" (390 × 844): same steps.
    Screenshot saved to `e2e/screenshots/mobile.png`.
- `apps/tv/playwright.config.ts` with the two viewport projects.
- Acceptance: both tests pass and screenshots are committed.

---

## Task 15 — Property test: Fastext invariant

Complete the T-FASTEXT-01 property test (stub created in Task 3, expanded here).

Deliverables:
- Expand `src/nav/navigator.prop.test.ts`:
  - fast-check generates 200 arbitrary `TeletextPage` values with random `fastextLinks`.
  - For each, simulate pressing keys 0, 1, 2, 3 on the navigator.
  - Assert: if `fastextLinks[k].present === false`, no `PAGE_REQUESTED` event is emitted.
  - Assert: if `fastextLinks[k].present === true`, the emitted `PAGE_REQUESTED` matches
    `formatPageAddress(fastextLinks[k].address)`.
  - Requires the `TeletextPage` arbitrary from `packages/teletext/src/test-support/arbitraries.ts`.

---

## Done criteria for the whole spec

- All vitest tests pass: `pnpm --filter @atlas/tv test --run`.
- Playwright smoke tests pass: `pnpm --filter @atlas/tv exec playwright test`.
- `biome check apps/tv/src` reports zero errors.
- Screenshots at 1536×735 and 390×844 are committed to `e2e/screenshots/`.
- No `any` in TypeScript source.
- `docs/kiro-journal.md` updated with any corrections made during implementation.
