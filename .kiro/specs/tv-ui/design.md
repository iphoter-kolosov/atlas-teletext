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
  fixtures/
    100.tti               index page
    101.tti               decisions waiting page
  index.html
  vite.config.ts
  tsconfig.json
  vitest.config.ts
  e2e/
    smoke.test.ts         Playwright: load → dial 101 → press red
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

DOM structure (built in TypeScript, no framework):

```
<div id="remote" role="group" aria-label="Teletext remote">
  <div class="remote__screen-row">  <!-- phone layout: canvas sits above -->
  <div class="remote__fastext">
    <button data-key="red"    aria-label="Red / …">
    <button data-key="green"  aria-label="Green / …">
    <button data-key="yellow" aria-label="Yellow / …">
    <button data-key="cyan"   aria-label="Cyan / …">
  </div>
  <div class="remote__digits">
    <!-- 3-row grid: 1–3, 4–6, 7–9, -, 0, REVEAL/HOLD -->
  </div>
  <div class="remote__nav">
    <button data-key="index"  aria-label="Index">
    <button data-key="hold"   aria-label="Hold">
    <button data-key="reveal" aria-label="Reveal">
  </div>
  <div class="remote__lang">
    <button data-lang="ru">РУС</button>
    <button data-lang="en">ENG</button>
    <button data-lang="hu">MAG</button>
  </div>
</div>
```

The Fastext buttons are tinted with their respective colours. Disabled links
get `opacity: 0.3; pointer-events: none`.

Responsive layout via CSS custom properties + a single media query at 480 px:
- ≤ 480 px: single column, remote full width below screen.
- > 480 px: flex row, screen left, remote right (or stacked if viewport is tall).

---

### `i18n.ts` — string table

```typescript
type I18nKey =
  | "remote.red" | "remote.green" | "remote.yellow" | "remote.cyan"
  | "remote.index" | "remote.hold" | "remote.reveal"
  | "help.title" | "help.body"
  | "page.searching" | "page.not_found";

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

---

## Playwright configuration

- Browsers: Chromium only (single browser sufficient for smoke).
- Viewport 1: 1536 × 735 (desktop).
- Viewport 2: 390 × 844 (iPhone 14).
- Fixture server: Playwright starts `vite preview` in fixture mode before tests.
- Screenshot artefacts saved to `e2e/screenshots/`.

---

## What is NOT in this spec

- The MCP server (`apps/mcp`) — separate spec `mcp-contract`.
- Sealed decisions (signature verification) — separate spec `seal`.
- Attention budget / editor queue — separate spec `attention-budget`.
- The sandbox replay app — separate spec `sandbox`.
- National option subsets other than English — future task.
