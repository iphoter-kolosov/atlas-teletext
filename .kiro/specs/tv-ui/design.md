# TV UI — Design

## Overview

`apps/tv` is a Vite + TypeScript browser app. It owns three concerns:

1. **Rendering** — canvas paint of a `TeletextPage` via `computeScreenModel`.
2. **Navigation state** — dial buffer, Fastext routing, subpage rotation, HOLD.
3. **Remote UI** — on-screen buttons, keyboard, i18n, language switcher.

No UI framework. No runtime dependencies beyond `@atlas/teletext` (pure, no I/O).

---

## File layout

```
apps/tv/
  src/
    main.ts               entry point; mounts App
    app.ts                top-level controller: wires renderer, navigator, remote
    renderer/
      canvas-renderer.ts  draws CellDisplay[][] onto <canvas>
      mosaic.ts           G1 sextant rasteriser
      font.ts             G0 glyph bitmap loader (built-in teletext font)
      clock.ts            header-row clock updater
      fx.ts               channel-change noise effect
    nav/
      dial.ts             3-digit dial state machine
      navigator.ts        page loading, subpage rotation, HOLD
      page-cache.ts       in-memory page cache
    remote/
      remote.ts           on-screen remote controller (DOM)
      keyboard.ts         keyboard binding handler
      i18n.ts             EN/HU/RU string table + switcher
    api/
      page-api.ts         GET /api/pages/:num → decodeTti
      keys-api.ts         POST /api/keys (stub)
    state/
      tv-state.ts         typed state + event bus (no framework)
    screen-mirror.ts      hidden DOM accessible text mirror
    show-layout.ts        show mode: pure screen-size maths            (REQ-SHOW-002/003)
    live/
      live.ts             /api/live parsing, probe, default page, refresh rule
      feed.ts             SSE feed (EventSource adapter) → lamp + refresh
      lamp.ts             ON AIR lamp DOM
  fixtures/
    100.tti               index page
    101.tti               decisions waiting page
    400.tti               "ATLAS LIVE · OFF AIR" page (show mode)
  index.html
  vite.config.ts
  tsconfig.json
  vitest.config.ts
  e2e/
    smoke.test.ts         Playwright: load → dial 101 → press red
    show.test.ts          Playwright: show mode layout, remote, lamp
```

---

## Module responsibilities

### `tv-state.ts` — typed state + event bus

All mutable state lives here. Components read it and subscribe to events;
they never share mutable references.

```typescript
type TvState = {
  // Current displayed page and subpage index
  currentPage: TeletextPage | null;
  currentSubpageIndex: number;
  subpages: TeletextPage[];   // all subpages for the current page number

  // Dial buffer: 0, 1, or 2 partial digits
  dialBuffer: string;         // "" | "d" | "dd"

  // Loading state
  loading: boolean;
  loadingPageNum: string | null;

  // HOLD
  hold: boolean;

  // REVEAL (conceal override)
  reveal: boolean;

  // Flash phase (toggled by clock at 1 Hz)
  flashPhase: boolean;

  // Interface language
  lang: "en" | "hu" | "ru";

  // Decision key POST result ("ok" | "error" | null)
  decisionResult: "ok" | "error" | null;
};

type TvEvent =
  | { type: "PAGE_LOADED"; pages: TeletextPage[] }
  | { type: "PAGE_NOT_FOUND"; num: string }
  | { type: "DIGIT_ENTERED"; digit: string }
  | { type: "PAGE_REQUESTED"; num: string }
  | { type: "FASTEXT_PRESSED"; key: 0 | 1 | 2 | 3 }
  | { type: "INDEX_PRESSED" }
  | { type: "HOLD_PRESSED" }
  | { type: "REVEAL_PRESSED" }
  | { type: "SUBPAGE_TICK" }
  | { type: "FLASH_TICK" }
  | { type: "LANG_CHANGED"; lang: "en" | "hu" | "ru" }
  | { type: "DECISION_KEY"; page: string; key: "red"|"green"|"yellow"|"cyan" }
  | { type: "DECISION_RESULT"; result: "ok" | "error" };
```

The bus is a minimal typed emitter — no framework, ~30 lines.

---

### `dial.ts` — 3-digit dial state machine

Pure function, no side effects, easy to property-test.

```typescript
type DialState = { buffer: string }; // "" | "d" | "dd"
type DialOutput =
  | { type: "buffered"; buffer: string }
  | { type: "complete"; pageNum: string };

function dialDigit(state: DialState, digit: string): DialOutput;
function dialReset(): DialState;
```

Rules:
- `digit` must be "0"–"9"; anything else is ignored.
- `buffer` grows from "" → "d" → "dd" → complete.
- On complete, the returned `pageNum` is a 3-character decimal string (e.g. "101").
- The state machine never produces a `complete` event from fewer than 3 digits.

This satisfies T-DIAL-01 (exactly one `PAGE_REQUESTED` per 3-digit sequence).

---

### `navigator.ts` — page loading and subpage rotation

```typescript
class Navigator {
  // Load page num. Cancels any in-flight request.
  loadPage(num: string): void;

  // HOLD toggle.
  toggleHold(): void;

  // Advance to next subpage (called by rotation timer).
  advanceSubpage(): void;
}
```

Loading flow:
1. Emit `PAGE_REQUESTED` event → `dial.ts` resets buffer.
2. Call `page-api.ts` for `/api/pages/:num`.
3. On success: `decodeTti` → group subpages → emit `PAGE_LOADED`.
4. On 404 / decode error: start 10-second "searching" timer → if still failing
   after timeout, emit `PAGE_NOT_FOUND`.
5. Subpage rotation: `setInterval` at `cycleTime * 1000 ms`, emit `SUBPAGE_TICK`.
6. Only one HTTP request in flight at a time; starting a new load cancels the previous.

---

### `canvas-renderer.ts` — drawing

#### Cell dimensions

The native (unscaled) cell size is **12 × 20 pixels** (character cell, §9 reference grid).
Full canvas native size: 480 × 500 px.

At mount time `computeScale()` finds the largest integer factor k ≥ 1 such that
`k * 480 ≤ viewportWidth` AND `k * 500 ≤ viewportHeight`.
If no integer ≥ 1 fits, use `min(viewportWidth/480, viewportHeight/500)`.
The canvas element's CSS dimensions are set to the scaled size with `image-rendering: pixelated`.
(Show mode passes its own size to `mount`, see "Show mode" below.)

#### Paint algorithm

```
paintPage(model: readonly (readonly CellDisplay[])[], reveal: boolean, flashPhase: boolean):
  for r = 0..24:
    for c = 0..39:
      cell = model[r][c]
      if cell.flash && !flashPhase: drawCell(r, c, bg, bg, cell)  // invisible during off phase
      else if cell.conceal && !reveal: drawCell(r, c, bg, bg, cell)  // conceal hides fg
      else: drawCell(r, c, cell.fg, cell.bg, cell)
```

`drawCell(r, c, fg, bg, cell)`:
1. Fill the cell rectangle with `bg` colour.
2. If `cell.isMosaic`: call `mosaic.ts` to paint the sextant pattern with `fg`.
3. Else if `cell.glyph >= 0x20`: look up glyph bitmap from `font.ts`, draw in `fg`.
4. Height handling: `double-top` → clip to upper half and scale × 2 vertically.
   `double-bottom` → clip to lower half and scale × 2 vertically.
   Both halves must cover exactly 2 native cell heights.

The renderer never reads outside `model[0..24][0..39]` (T-RENDER-01).

#### Clock painting

`clock.ts` paints only columns 32–39 of row 0 at 1-second intervals. It does not
call `computeScreenModel` again; it writes directly to the canvas rectangle.
This satisfies REQ-HDR-004.

#### Channel-change effect (`fx.ts`)

Duration: 200 ms. Technique: two `requestAnimationFrame` frames of random
colour-noise fill over the canvas, then a fade from black. Respects
`prefers-reduced-motion` by checking `window.matchMedia` and skipping the effect.

---

### `mosaic.ts` — G1 sextant rasteriser

The 2×3 sextant occupies a full cell. Each of 6 sub-regions is either filled
with foreground or background:

```
Bit 0x01  Bit 0x02
Bit 0x04  Bit 0x08
Bit 0x10  Bit 0x40
```

For contiguous mosaics: fill each active sub-region's full rectangle.
For separated mosaics: inset each sub-region by 1 px on all sides.

The glyph code passed in has bit 0x20 always set (per teletext-spec.md); strip it
to get the 6-bit pattern.

---

### `font.ts` — G0 character bitmap

Glyphs come from the architect-provided table `apps/tv/assets/g0-english-bedstead.json` (Bedstead, CC0): 5×9 bitmaps in a 6×10 cell.
per row, MSB = leftmost pixel). Map glyph codes 0x20–0x7F to bitmaps.

The font is stored as a TypeScript `const` array (no external file load at runtime).
English G0 subset only for MVP; national subsets are a separate task.

---

### `remote.ts` — on-screen remote

DOM structure (built in TypeScript, no framework). Redesigned for show mode (REQ-SHOW-013…015):
icons and colours instead of words; the words live in `aria-label` and `title`.

```
<div id="remote" role="group" aria-label="Teletext remote">
  <div class="remote__fastext">      <!-- four round keys, no text -->
    <button data-key="red"    class="fastext-key fastext-key--red"    aria-label title>
    <button data-key="green"  …>
    <button data-key="yellow" …>
    <button data-key="cyan"   …>
  </div>
  <div class="remote__digits">       <!-- 4 rows of 3 cells; CSS turns it into one row of 10 on wide screens -->
    <div class="remote__digit-row"> 1 2 3 </div>
    <div class="remote__digit-row"> 4 5 6 </div>
    <div class="remote__digit-row"> 7 8 9 </div>
    <div class="remote__digit-row"> spacer 0 spacer </div>
  </div>
  <div class="remote__nav">          <!-- icon keys: SVG house, "?" , SVG pause bars -->
    <button data-key="index"  …> <button data-key="reveal" …> <button data-key="hold" …>
  </div>
  <div class="remote__lang">         <!-- RU · EN · HU minus current -->
    <button data-lang="ru">RU</button> <button data-lang="en">EN</button> <button data-lang="hu">HU</button>
  </div>
  <div class="remote__channel">Your channel: 4F2A</div>
</div>
```

Disabled Fastext links get `opacity: 0.3; pointer-events: none` and `disabled`.
`updateLang(lang)` rewrites every `aria-label` and `title` and the language-button visibility.

---

### `i18n.ts` — string table

```typescript
type I18nKey =
  | "remote.red" | "remote.green" | "remote.yellow" | "remote.cyan"
  | "remote.index" | "remote.hold" | "remote.reveal"
  | "help.title" | "help.body"
  | "page.searching" | "page.not_found";
  // show mode adds: "key.red" … "key.cyan", "key.index", "key.reveal", "key.hold",
  //                 "key.digit", "lang.ru" | "lang.en" | "lang.hu", "live.on", "live.off"

const strings: Record<"en" | "hu" | "ru", Record<I18nKey, string>>;
function t(key: I18nKey, lang: "en" | "hu" | "ru"): string;
```

All strings are kept short to avoid truncation (REQ-I18N-004).
A vitest unit test checks that no string exceeds its allocated button width
(12 chars max for button labels).

---

### `screen-mirror.ts` — accessible DOM mirror

```typescript
function updateMirror(el: HTMLElement, page: TeletextPage): void;
```

Calls `screenReaderText(page)` and sets `el.textContent`. The element has
`role="region"`, `aria-label="Teletext page"`, `aria-live="polite"`,
and is visually hidden via `position: absolute; left: -9999px`.

---

### `page-api.ts` — HTTP adapter

```typescript
async function fetchPage(num: string): Promise<TeletextPage[]>;
// Throws PageNotFoundError on 404
// Throws PageDecodeError on decode failure
```

The Vite dev server is configured to proxy `/api/pages/:num` to a local handler
that reads `fixtures/<num>.tti`. In production the proxy target is the MCP server.

```typescript
// vite.config.ts proxy entry (sketch)
server: {
  proxy: {
    "/api/pages": {
      target: "http://localhost:3000",
      rewrite: (path) => path
    }
  }
}
```

For the fixture phase, a Vite plugin intercepts `GET /api/pages/:num` and
returns the file from `apps/tv/fixtures/`. This avoids needing a running server
for dev and tests.

---

### `keys-api.ts` — decision key stub

```typescript
async function postKeyPress(page: string, key: "red"|"green"|"yellow"|"cyan"): Promise<void>;
// For now: always resolves. No real HTTP call. Returns immediately.
```

When the decision-page spec is implemented, this stub is replaced with the
real `POST /api/keys` call.

---

## Data flow

```
User input (keyboard/mouse/touch)
        │
        ▼
  remote.ts / keyboard.ts
        │  emits TvEvent
        ▼
  tv-state.ts (event bus)
        │  state mutations + re-emits
        ▼
  navigator.ts ──fetch──▶ page-api.ts ──▶ /api/pages/:num
        │  PAGE_LOADED
        ▼
  tv-state.ts (subpages, currentPage updated)
        │
   ┌────┴────┐
   ▼         ▼
renderer  screen-mirror.ts
(canvas)  (DOM text)
```

The clock (`clock.ts`) runs its own `setInterval` and paints directly to the
canvas without going through the state bus — it is read-only relative to state.

---

## Colour palette

Standard teletext colours mapped to 24-bit RGB:

| Colour   | Hex      |
|----------|----------|
| black    | #000000  |
| red      | #FF0000  |
| green    | #00FF00  |
| yellow   | #FFFF00  |
| blue     | #0000FF  |
| magenta  | #FF00FF  |
| cyan     | #00FFFF  |
| white    | #FFFFFF  |

These are the standard broadcast teletext colours. No brightness variants at Level 1.

---

## Correctness properties and how they are tested

| Property    | Test type       | File                              |
|-------------|-----------------|-----------------------------------|
| T-RENDER-01 | property (fc)   | `src/renderer/canvas-renderer.prop.test.ts` |
| T-RENDER-02 | pixel probe     | `src/renderer/canvas-renderer.test.ts` |
| T-DIAL-01   | property (fc)   | `src/nav/dial.prop.test.ts`       |
| T-FASTEXT-01| property (fc)   | `src/nav/navigator.prop.test.ts`  |
| T-SMOKE-01  | Playwright e2e  | `e2e/smoke.test.ts`               |
| T-SHOW-01   | property (fc)   | `src/show-layout.prop.test.ts`    |
| T-SHOW-02   | unit (fake fetch/timers) | `src/live/live.test.ts`  |
| T-SHOW-03   | unit (fake EventSource)  | `src/live/feed.test.ts`  |
| T-SHOW-04   | jsdom app test  | `src/app.show.test.ts`            |
| T-SHOW-05   | Playwright e2e  | `e2e/show.test.ts`                |

---

## Playwright configuration

- Browsers: Chromium only (single browser sufficient for smoke).
- Viewport 1: 1536 × 735 (desktop).
- Viewport 2: 390 × 844 (iPhone 14).
- Fixture server: Playwright starts `vite preview` in fixture mode before tests,
  unless `ATLAS_BASE_URL` is set (then no web server, that URL is used; see Show mode).
- Screenshot artefacts saved to `e2e/screenshots/`.

---

## Show mode — "Atlas Live" (REQ-SHOW-001…020)

The TV becomes the hero of a live show. Normal view only; film mode keeps its own layout.

### DOM

```
#app
  #tv-wrapper.tv-wrapper                 column, centred; --bezel and --chin set from JS
    #tv-set.tv-set                       dark rounded bezel, glow
      #screen-wrapper.screen-wrapper     the "glass": border-radius + overflow hidden
        canvas#tv-screen                 crisp, pixelated, size from showLayout (no transform)
        div.sr-mirror                    hidden accessible text
        canvas#tv-fx                     channel-change noise overlay
        div.crt-scanlines                repeating-linear-gradient, low opacity, static
        div.crt-vignette                 radial-gradient + inset shadow
      div.tv-chin                        strip under the glass
        div#on-air-lamp[role=status]     dot + "ON AIR"
    #remote-container                    compact remote, BELOW the set, centred
```

In film mode the same tree is built, but `.tv-set` loses padding, shadow and radius, the overlays and the chin are
`display: none`, the remote container is `hidden` (unchanged from REQ-FILM-002).

### `show-layout.ts` — pure screen maths

```typescript
const SHOW_BEZEL = 18;        // desktop bezel on each side, px
const SHOW_BEZEL_PHONE = 8;   // width ≤ 480
const SHOW_CHIN = 18;         // strip under the glass (lamp), px
const SHOW_GAP = 12;          // set → remote, px

function showBezel(vw: number): number;
function showLayout(vw: number, vh: number, remoteH: number, bezel = SHOW_BEZEL):
  { scale: number; cssW: number; cssH: number };
```

`remoteH` is everything below the glass except the bezel: remote height + `SHOW_GAP` + `SHOW_CHIN`.

```
availW = max(1, floor(vw) − 2·bezel)       availH = vh − remoteH − 2·bezel
wScale = availW / (500·4/3)                hScale = availH / 500
k = floor(min(wScale, hScale))
k ≥ 1  → scale = k;  cssH = 500·k;  cssW = round(cssH·4/3)
k < 1  → scale = max(0.25, min(wScale, hScale));
         cssW = min(availW, round(scale·666.67));  cssH = round(scale·500)
```

Why `min` and not "width only" below 1×: on a phone the width is the smaller scale, so the result is the full width,
as required. On a wide but short window the height is the limit and the whole set still fits instead of forcing a
huge screen and a scroll. `round(cssH·4/3) ≤ availW` always holds when k ≤ wScale and `availW` is an integer, so the
width never exceeds `vw`. Invalid input (`vw < 1`, non-finite) throws `RangeError`.

`App.layout()` measures `remoteContainer.offsetHeight`, calls `showLayout`, passes the size to
`CanvasRenderer.mount(canvas, vw, vh, { size })` (new option, overrides the integer-scale rule), sets `--bezel` and
`--chin`, and repeats on `resize` and on a `ResizeObserver` of the remote (when the browser has one).

### CRT look (CSS only)

- Bezel: `.tv-set` — `background: #15171a`, `border-radius: 28px`, padding `var(--bezel)`, outer
  `box-shadow` glow (`0 0 40px rgba(90,140,255,.12)`) and an inner highlight.
- Glass: `.screen-wrapper` — `border-radius: 22px / 26px`, `overflow: hidden`, inset shadow.
- Scanlines: `.crt-scanlines` — `repeating-linear-gradient(to bottom, rgba(0,0,0,.22) 0 1px, transparent 1px 3px)`,
  `opacity: .35`, `pointer-events: none`. Static, so there is nothing to flicker; removed under
  `prefers-reduced-motion: reduce`.
- Vignette: `radial-gradient(ellipse at center, transparent 62%, rgba(0,0,0,.45) 100%)`.
- The canvas gets no `transform`, no `filter`; only `image-rendering: pixelated` (REQ-GLYPH-006 stays: `content-box`,
  no border).
- Scrollbars hidden everywhere (`scrollbar-width: none`, `::-webkit-scrollbar { display: none }`); page scrolls
  vertically only if the viewport is shorter than the content. No `text-overflow`; text uses `overflow-wrap: anywhere`.

### Live status (`live/live.ts`)

```typescript
interface LiveStatus { onAir: boolean; accepted: number; rejected: number; version: number }
type LiveProbe =
  | { kind: "live"; status: LiveStatus }
  | { kind: "off"; reason: "http-404" | "http-error" | "network" | "bad-body" | "timeout" };

function parseLiveStatus(raw: unknown): LiveStatus | null;       // strict shape check, no coercion
function probeLive(fetchFn: typeof fetch, timeoutMs = 800): Promise<LiveProbe>;
function defaultPageFor(probe: LiveProbe): "400" | "100";        // onAir → 400, anything else → 100
function isLivePage(num: string | null): boolean;                // 100, 400, 401, 402, 403
function shouldRefresh(currentNum: string | null, lastVersion: number | null, next: number): boolean;
```

"Treat as off air" is explicit: the reason code is kept in the probe, never swallowed. `probeLive` aborts the
request at the timeout (fake-timer testable) and returns `timeout`.

### Feed (`live/feed.ts`) and lamp (`live/lamp.ts`)

```typescript
interface LiveSource { onMessage(cb: (data: string) => void): void; onError(cb: () => void): void; close(): void }
type SourceFactory = (url: string) => LiveSource;       // default wraps the browser EventSource

class LiveFeed {
  constructor(deps: { open: SourceFactory; lamp: { set(onAir: boolean): void };
                      currentPageNum(): string | null; refresh(num: string): void;
                      initialVersion: number | null; warn(msg: string): void });
  start(): void;   // opens /api/live/stream once; no polling
  stop(): void;
}
```

On a message: parse → `lamp.set(onAir)`; if `shouldRefresh(...)` → `refresh(num)`; remember `version`.
On error: `lamp.set(false)`. `EventSource` reconnects by itself, so the next message lights the lamp again.

`Lamp` builds `div#on-air-lamp[role=status]` (dot + text `ON AIR`), `set(onAir)` toggles the class
`on-air-lamp--on` and `data-on`, `setLang(lang)` rewrites `aria-label` from `live.on` / `live.off`.
The pulse is a CSS animation, switched off by the reduced-motion rule.

### Refresh without the channel effect

`App.refreshPage(num)` calls `fetchPage(num)` and emits a new event `PAGE_REFRESHED { pages, num }`.
`Navigator` handles it: it drops the event when `num` is not the current page number, otherwise replaces
`subpages` and `currentPage` (index clamped) and leaves rotation timers, hold, dial buffer and decision state alone.
`App` repaints on `PAGE_REFRESHED` directly; only `PAGE_LOADED` triggers `playChannelChange`.
A failed refresh keeps the old page on screen and writes one `console.warn` with the reason (no silent drop).

### First page

`App.start()` calls `probeLive` first, sets the lamp from it, then emits `PAGE_REQUESTED` with
`defaultPageFor(probe)`, but only if nothing has been requested in the meantime
(`loadingPageNum === null && currentPageNum === null`). The worst-case delay is the 800 ms timeout.
The stream is opened right after, in both modes; a browser without `EventSource` skips it with one warning.

### Remote look

- Wide (> 480 px): `#remote` is a CSS grid, max-width 520 px, centred: digits in one row on top
  (`.remote__digit-row { display: contents }`, spacers hidden), below them Fastext, icon keys and language buttons
  in one row, the channel label last. Height ≈ 110 px, so 1536 × 735 holds a 1× screen plus remote.
- Narrow (≤ 480 px): one column: Fastext row, 3 × 4 keypad with 0 centred, icon keys, language buttons.
- Fastext keys are 34 px circles; disabled keys keep the colour at 30 % opacity.
- Icons: INDEX = inline SVG house, HOLD = inline SVG two bars, REVEAL = ASCII `?`.

### Playwright (`e2e/show.test.ts`, `playwright.config.ts`)

`ATLAS_BASE_URL` set → `use.baseURL = it`, no `webServer`. Unset → `vite preview` on 4173 as before.
The show test runs in both projects (desktop 1536 × 735, mobile 390 × 844) and, when `ATLAS_BASE_URL` is set,
also expects `#on-air-lamp[data-on="true"]` and page 400 as the default page.

---

## What is NOT in this spec

- The MCP server (`apps/mcp`) — separate spec `mcp-contract`; the live feed endpoints — separate spec `live-show`.
- Sealed decisions (signature verification) — separate spec `seal`.
- Attention budget / editor queue — separate spec `attention-budget`.
- The sandbox replay app — separate spec `sandbox`.
- National option subsets other than English — future task.
