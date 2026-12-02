# TV UI — Requirements

Scope: `apps/tv` — the browser-based television the owner and judges use to read Atlas Teletext pages.

Tech constraints (from steering/tech.md): Vite + TypeScript (strict), no UI framework, `<canvas>` screen with DOM text mirror, vitest + fast-check for tests, biome for lint/format.

Pages come from `packages/teletext` via its public `index.ts` only.

---

## REQ-SCR: Screen rendering

### REQ-SCR-001
WHEN the TV loads a `TeletextPage`
THE SYSTEM SHALL render it on a `<canvas>` element as a 40-column × 25-row grid
using `computeScreenModel` from `@atlas/teletext`.

### REQ-SCR-002
WHEN a cell has `height = "double-top"`
THE SYSTEM SHALL draw the upper half of the character glyph at double vertical size;
WHEN the next row contains `height = "double-bottom"`
THE SYSTEM SHALL draw the lower half of the same glyph.

### REQ-SCR-003
WHEN a cell has `isMosaic = true`
THE SYSTEM SHALL render the G1 sextant pattern using the glyph bits
(bit 0x01 = top-left, 0x02 = top-right, 0x04 = mid-left, 0x08 = mid-right,
0x10 = bottom-left, 0x40 = bottom-right; 0x20 always set per teletext-spec.md §15.7)
with contiguous fill when `mosaicMode = "contiguous"`
and with per-sextant gaps when `mosaicMode = "separated"`.

### REQ-SCR-004
WHEN a cell has `flash = true`
THE SYSTEM SHALL alternately show and hide the cell at a rate of 1 Hz (on 0.5 s, off 0.5 s),
which is the classic teletext flash rate.

### REQ-SCR-005
WHEN a cell has `conceal = true` AND the REVEAL key has NOT been activated
THE SYSTEM SHALL render the cell as background-colour fill (effectively invisible).
WHEN the REVEAL key has been activated
THE SYSTEM SHALL render the concealed cell normally.

### REQ-SCR-006
WHEN a page uses boxed text (start-box / end-box attribute pairs on a row)
THE SYSTEM SHALL render only the boxed cells, leaving non-boxed cells transparent
over the current background.
*Note: boxed pages are typically overlaid on video; in this app the background is black.*

### REQ-SCR-007
THE SYSTEM SHALL keep cell dimensions pixel-exact: all 40 columns are equal width,
all 25 rows are equal height; no sub-pixel fractions per cell.

### REQ-SCR-008
WHEN the viewport changes size
THE SYSTEM SHALL scale the canvas to the largest integer multiple of the native cell size
that fits the available viewport area; if no integer multiple fits (very small viewport)
it SHALL use the largest non-integer scale that fits, with CSS `image-rendering: pixelated`
(no blur).
*(Show mode, REQ-SHOW-002/003, refines this rule for the normal view: the available area is the viewport minus
the remote and the bezel.)*

### REQ-SCR-009
THE SYSTEM SHALL maintain a hidden DOM mirror element that contains the result of
`screenReaderText(page)` from `@atlas/teletext`, kept in sync whenever the displayed
page changes. The element SHALL use `role="region"` and `aria-label="Teletext page"`.

### REQ-SCR-010
THE SYSTEM SHALL NOT read any cell at index row > 24 or column > 39;
a failed bounds check IS a test failure (correctness property T-RENDER-01).

---

## REQ-GLYPH: Glyph fidelity at any size (added 2026-11-13, film recording defect)

### REQ-GLYPH-001
THE SYSTEM SHALL draw every G0 glyph inside the 6 × 10 source cell defined in `font.ts`
(5 glyph columns + 1 empty gap column on the right, 9 glyph rows + 1 empty row below).
The gap column and the gap row SHALL never be drawn in the foreground colour, so the strokes
of neighbouring characters never touch.

### REQ-GLYPH-002
WHEN the source cell is mapped onto a destination box of W × H whole pixels (W ≥ 6, H ≥ 10)
THE SYSTEM SHALL use the pixel-centre rule: destination pixel p shows the source pixel under its
centre, `floor((p + 0.5)·6/W)` (rows: `floor((p + 0.5)·10/H)`). Equivalently source column c covers
`[ceil(c·W/6 − 0.5), ceil((c+1)·W/6 − 0.5))` — round half down, so exact .5 boundaries agree with
the centre rule (`Math.round` does not). Every destination pixel belongs to exactly one source
pixel and every source pixel owns at least one destination pixel. No smoothing, anti-aliasing or
diagonal fill SHALL be applied to G0 glyphs.

### REQ-GLYPH-003
At the native 12 × 20 cell each source pixel SHALL be exactly 2 × 2 canvas pixels
(2 × 4 for double height); no rounding occurs.

### REQ-GLYPH-004 (T-GLYPH-01)
Property: for every printable G0 code 0x20–0x7F, every part (normal, double-top, double-bottom)
and every scale factor in {1, 2, 3, 2.37} (a non-integer scale is tested at each whole-pixel cell
size it produces across the 40 × 25 grid):
(a) each source "on" pixel maps to at least one "on" output pixel;
(b) no output pixel is "on" where its whole source area is "off".

### REQ-GLYPH-005 (T-GLYPH-02)
Fixed check: on a page rendered for a 1920 × 1080 window (normal and film mode), after the
browser's nearest-neighbour CSS scaling (`image-rendering: pixelated`, modelled in the test),
the characters U, n, 0 and o, at normal and double height, SHALL match their source bitmaps
pixel for pixel, including the empty gap column and gap row.

### REQ-GLYPH-006
THE canvas element SHALL use `box-sizing: content-box` on desktop, so a CSS border never shrinks
the drawn area below the size set by `mount` (with `border-box` a 1000 px screen is resampled to 996 px).

---

## REQ-FILM: Film mode for recording (added 2026-11-13)

### REQ-FILM-001 (revised 2026-11-13: the top of row 0 was cut at 1920 × 1080)
WHEN the page URL query contains `film=1`
THE SYSTEM SHALL size the 4:3 screen from whole-pixel cells: every one of the 40 columns is n screen pixels
wide and every one of the 25 rows (0–24, header to Fastext row) is m screen pixels tall, so CSS width = 40·n and
CSS height = 25·m, both integers, and every row boundary falls on a whole screen pixel (REQ-GLYPH-002 mapping).
m SHALL be the largest integer with 25·m ≤ window height − 2·FILM_MIN_INSET (FILM_MIN_INSET = 4 px), so row 0
never touches the top edge and row 24 never touches the bottom edge; n = min(floor(5m/6), floor(width/40)) keeps
the box 4:3, and m is reduced to floor(6n/5) when the width is the limit. The screen SHALL sit at the integer
offset floor((window − size)/2) with no border or padding. Examples: 1920 × 1080 → 1400 × 1050 at (260, 15);
1366 × 768 → 1000 × 750 at (183, 9).
*(Before: CSS height = window height exactly, so row 0 sat on the window edge and any layout slack or a
window that became shorter after load clipped it.)*

### REQ-FILM-002
WHILE film mode is on
THE SYSTEM SHALL hide the on-screen remote panel (including the language buttons) and SHALL hide
the mouse cursor over the screen.

### REQ-FILM-003
WHILE film mode is on
the keyboard bindings of REQ-REMOTE-002 SHALL keep working, in particular digits 0–9 and the
coloured keys R, G, Y, C.

### REQ-FILM-004
WHEN the query does not contain `film=1` (absent, `film=0`, any other value)
THE SYSTEM SHALL behave exactly as before: integer scale per REQ-SCR-008, remote visible,
default cursor.
*(Show mode, 2026-12-02: "as before" now means the show layout of REQ-SHOW-001…006.)*

### REQ-FILM-005
WHILE film mode is on
THE SYSTEM SHALL place the screen with `position: fixed` at the integer offset of REQ-FILM-001 (no dependence on
flex centring or on a parent's height) and SHALL recompute size and offset and repaint on every window `resize`.

### REQ-FILM-006 (T-FILM-02)
For the windows 1920 × 1080 and 1366 × 768 in film mode, after the nearest-neighbour CSS scaling
(`image-rendering: pixelated`, modelled in the test): the screen box lies fully inside the window with at least
FILM_MIN_INSET above and below; the first screen pixel row shows canvas row 0 and the last shows canvas row 24;
each of the 25 rows owns exactly m screen pixel rows; and the canvas paints the backgrounds of row 0 and row 24
over the full canvas height 0…499.

---

## REQ-HDR: Header row (row 0)

### REQ-HDR-001
WHEN no dial digit has been entered
THE SYSTEM SHALL display in row 0 of the canvas: the page number of the currently
displayed page at columns 0–2, the service name "ATLAS" centered in the row,
and a live clock (Europe/Budapest timezone, format HH:MM:SS) at columns 32–39.

### REQ-HDR-002
WHEN the user is dialling (1 or 2 digits entered)
THE SYSTEM SHALL replace the page-number section of the header with the partial number
followed by `-` placeholders (e.g. "1--", "10-"), while the clock continues ticking.

### REQ-HDR-003
WHEN an unknown (not yet loaded) page is being shown
THE SYSTEM SHALL display a rolling page-counter animation in place of the service name
("P100", "P101", … cycling) until the page loads or times out.

### REQ-HDR-004
THE SYSTEM SHALL update the clock display every second without triggering a full
page re-render; only the clock cells in row 0 are repainted each second.

---

## REQ-DIAL: Page dialling

### REQ-DIAL-001
WHEN the user presses digit keys 0–9 (keyboard or on-screen remote)
THE SYSTEM SHALL accumulate up to 3 digits; after the third digit is entered
THE SYSTEM SHALL request the corresponding page and clear the dial buffer.

### REQ-DIAL-002
WHEN a page is requested
THE SYSTEM SHALL issue exactly one HTTP GET to `/api/pages/:num` (where `:num` is the
3-digit page number as a decimal string, e.g. "100").

### REQ-DIAL-003
WHEN the response body is valid `.tti` text (decodable by `decodeTti`)
THE SYSTEM SHALL display the first subpage and begin subpage rotation per `cycleTime`.

### REQ-DIAL-004
WHEN the response status is 404 or `decodeTti` returns an error
THE SYSTEM SHALL display the "searching" animation described in REQ-HDR-003 for up to
10 seconds, then show a built-in "Page not found" page.

### REQ-DIAL-005
WHEN the user presses a digit while the TV is loading a page
THE SYSTEM SHALL accept the digit immediately (loading is never blocking).

### REQ-DIAL-006
Correctness property T-DIAL-01: for every 3-digit sequence dialled (000–999),
exactly one `/api/pages/:num` request is issued, no more, no less.

---

## REQ-FASTEXT: Fastext keys

### REQ-FASTEXT-001
WHEN a page's `fastextLinks[0..3]` (red, green, yellow, cyan) is `{ present: true }`
THE SYSTEM SHALL enable the corresponding coloured Fastext key.
WHEN a link is `{ present: false }` (ABSENT_LINK)
THE SYSTEM SHALL visually disable the key and ignore presses on it.

### REQ-FASTEXT-002
WHEN an enabled Fastext key is pressed
THE SYSTEM SHALL navigate to the target page exactly as if the user had dialled it
(REQ-DIAL-002 applies).

### REQ-FASTEXT-003
Correctness property T-FASTEXT-01: pressing a Fastext key NEVER navigates to a page
whose address is not declared in the current page's `fastextLinks[0..3]`.

### REQ-FASTEXT-004
WHEN the INDEX key is pressed
THE SYSTEM SHALL navigate to page 100.

---

## REQ-HOLD: Hold / subpage rotation

### REQ-HOLD-001
WHEN a page has more than one subpage
THE SYSTEM SHALL rotate through subpages at the interval specified by `cycleTime` (seconds).

### REQ-HOLD-002
WHEN the HOLD key is pressed
THE SYSTEM SHALL freeze subpage rotation on the current subpage.
WHEN HOLD is pressed again
THE SYSTEM SHALL resume rotation.

### REQ-HOLD-003
The header row SHALL display "HOLD" in place of the clock area while HOLD is active.

---

## REQ-REMOTE: On-screen remote and keyboard

### REQ-REMOTE-001
THE SYSTEM SHALL render an on-screen remote control containing:
- digit keys 0–9
- four Fastext keys (red, green, yellow, cyan)
- INDEX key
- REVEAL key
- HOLD key

### REQ-REMOTE-002
THE SYSTEM SHALL support the following keyboard bindings:
| Key       | Action          |
|-----------|-----------------|
| 0–9       | dial digit      |
| R         | red Fastext     |
| G         | green Fastext   |
| Y         | yellow Fastext  |
| C         | cyan Fastext    |
| I         | INDEX (page 100)|
| ? (slash) | REVEAL          |
| H         | HOLD            |

### REQ-REMOTE-003
WHEN on a phone-class viewport (width ≤ 480 px)
THE SYSTEM SHALL display the remote below the screen as the primary interaction surface
with the screen sitting above it; the combined layout SHALL scroll as a single column.

### REQ-REMOTE-004
WHEN on a desktop viewport (width > 480 px)
THE SYSTEM SHALL display the screen and remote side by side or stacked; the remote
SHALL NOT overlap the screen.
*(Superseded 2026-12-02 by REQ-SHOW-001: the remote is below the screen at all widths.)*

### REQ-REMOTE-005
Every on-screen remote button SHALL have an `aria-label` describing its action.

---

## REQ-FX: Channel-change effect

### REQ-FX-001
WHEN the TV navigates to a new page (dial or Fastext)
THE SYSTEM SHALL play a brief signal-noise effect lasting at most 250 ms.

### REQ-FX-002
THE SYSTEM SHALL NOT block user input during the effect.

### REQ-FX-003
WHEN `prefers-reduced-motion: reduce` is set in the user's OS preference
THE SYSTEM SHALL skip the effect entirely and display the new page immediately.

---

## REQ-I18N: Interface language

### REQ-I18N-001
THE SYSTEM SHALL support three interface languages: English (EN), Hungarian (HU),
and Russian (RU).

### REQ-I18N-002
THE SYSTEM SHALL display the current language's labels on all remote buttons
and the help overlay.
*(Show mode, 2026-12-02: remote keys are icons and colours; their labels are the `aria-label` and `title`
(REQ-SHOW-014).)*

### REQ-I18N-003
THE SYSTEM SHALL display language-switcher buttons in fixed order RU · EN · HU;
clicking a button switches to that language immediately.

### REQ-I18N-004
No remote button label or help overlay text SHALL be truncated or overflow its container.

---

## REQ-DECISION: Decision key contract

### REQ-DECISION-001
WHEN a displayed page's row 24 carries Fastext colour labels that match
a structured decision action
THE SYSTEM SHALL highlight those keys as decision keys.
*Note: the decision payload schema is defined in the seal spec; this requirement
reserves the mechanism, implemented as a no-op stub.*

### REQ-DECISION-002
WHEN a decision key is pressed on a decision page
THE SYSTEM SHALL POST the key identity to `POST /api/keys` with body
`{ page: string, key: "red"|"green"|"yellow"|"cyan" }` and await a 200 response
before advancing the page.
WHEN the server responds with any non-200 status
THE SYSTEM SHALL display an error indicator in the header row for 2 seconds
and NOT navigate away.
*This is a no-op stub — the server endpoint returns 200 immediately.*

---

## REQ-FIXTURE: Development fixture

### REQ-FIXTURE-001
THE SYSTEM SHALL serve static `.tti` files from `apps/tv/fixtures/` via Vite's
static asset serving, responding to `GET /api/pages/:num` by mapping `:num` to
`fixtures/<num>.tti`.

### REQ-FIXTURE-002
Fixture files SHALL include at minimum: `100.tti` (index), `101.tti` (decisions waiting).

---

## REQ-TEST: Correctness properties

### REQ-TEST-001 (T-RENDER-01)
Property test: for every `TeletextPage` produced by fast-check, `renderPage`
accesses only cells in rows 0–24, columns 0–39.

### REQ-TEST-002 (T-RENDER-02)
Pixel-probe test: for a known fixture page, the colour of a sampled canvas pixel
SHALL match the `fg` or `bg` of the corresponding `CellDisplay` from `computeScreenModel`.

### REQ-TEST-003 (T-DIAL-01)
For every 3-digit sequence 000–999, the dial state machine emits exactly one
`pageRequested` event and no duplicates.

### REQ-TEST-004 (T-FASTEXT-01)
For every `TeletextPage` and every Fastext key press, the target page number is
always in `fastextLinks[0..3]`; absent links produce no navigation.

### REQ-TEST-005 (T-SMOKE-01)
Playwright smoke test: load the TV, navigate to page 101, press the red key;
screenshot at 1536×735 (desktop) and 390×844 (mobile).

### REQ-TEST-006 (T-GLYPH-01, T-GLYPH-02)
See REQ-GLYPH-004 and REQ-GLYPH-005.

### REQ-TEST-007 (T-FILM-01)
Unit test (jsdom): with `?film=1` the canvas CSS size fills the window height at 4:3 (REQ-FILM-001 sizes), the remote
container is hidden, the screen cursor is `none`, and keyboard digits and r/g/y/c still emit their
events. Without the flag the remote is visible, the size follows REQ-SCR-008, and the cursor is unset.

### REQ-TEST-008 (T-FILM-02)
See REQ-FILM-006: first and last rows fully inside the screen box, and the box fully inside the window, in film mode
at 1920 × 1080 and 1366 × 768; plus a jsdom check of REQ-FILM-005 (fixed position, re-layout on resize).

---

## REQ-SHOW: Show mode — "Atlas Live" (added 2026-12-02)

The TV is the hero of a live show. Server contract (spec `live-show`, `apps/mcp`):
`GET /api/live` → `{ onAir, accepted, rejected, version }` (404 or network error = off air);
`GET /api/live/stream` → Server-Sent Events, each `data:` is the same JSON, pushed on every change.
Pages 400 (host page, "ATLAS LIVE · ON AIR"), 401 decisions waiting, 402 today in numbers, 403 privacy
come from `/api/pages/:num` as before.

Supersession: REQ-SHOW-001…003 replace the "side by side" option of REQ-REMOTE-004 and the width rule of
REQ-SCR-008 for the normal (non-film) view. REQ-SHOW-013…015 replace the word labels of REQ-I18N-002 on the
remote with icons and colours; the label text now lives in `aria-label` and `title`. Film mode is untouched.

### REQ-SHOW-001 (layout)
THE SYSTEM SHALL, in the normal (non-film) view at every viewport width, show the TV set (bezel + screen)
centred horizontally, and the remote as a physical object BELOW the set, centred horizontally and compact.
The top edge of the remote SHALL be below the bottom edge of the set.

### REQ-SHOW-002 (scale, whole pixels)
THE SYSTEM SHALL compute the screen size with the pure function `showLayout(vw, vh, remoteH)` →
`{ scale, cssW, cssH }`.
WHEN at least scale 1 fits
THE SYSTEM SHALL use the largest integer `scale` k ≥ 1 such that `cssH = 500·k` fits in `vh − remoteH − 2·bezel`
and `cssW = round(500·k·4/3)` fits in `vw − 2·bezel` (the canvas is 480 × 500; the display is 4:3 as before;
`remoteH` includes the gap and the chin under the glass).

### REQ-SHOW-003 (phones: fit to width)
WHEN even scale 1 does not fit
THE SYSTEM SHALL use the largest fractional `scale` that fits both the width and the height
(`min(availW / 666.67, availH / 500)`, never below 0.25), with `cssW` never larger than `vw`.
On a 390 × 844 phone the width is the limit: the screen spans the full width at the top and the remote sits below it.

### REQ-SHOW-004 (no scrollbars, no cut text)
THE SYSTEM SHALL NOT produce horizontal scroll (`scrollWidth ≤ clientWidth`) at any width,
SHALL NOT show scrollbars (`scrollbar-width: none`, `::-webkit-scrollbar { display: none }`; the page may still
scroll vertically when the viewport is shorter than the content),
SHALL NOT use `text-overflow: ellipsis` anywhere, and SHALL wrap words instead of cutting them.

### REQ-SHOW-005 (CRT look)
THE SYSTEM SHALL draw around the screen a rounded dark bezel, a subtle scanline overlay
(`repeating-linear-gradient`, low opacity), a soft glow (`box-shadow` / inset shadow) and a gentle barrel
illusion (`border-radius` on the glass plus a radial vignette).
The canvas SHALL stay crisp: `image-rendering: pixelated`, no CSS `transform` on the canvas.

### REQ-SHOW-006 (reduced motion)
WHEN `prefers-reduced-motion: reduce` is set
THE SYSTEM SHALL NOT animate anything in show mode (no flicker, no lamp pulse) and SHALL turn the scanlines off.

### REQ-SHOW-007 (film mode unchanged)
WHEN the query contains `film=1`
THE SYSTEM SHALL show no bezel, no scanlines, no lamp and no remote; sizing and placement stay as REQ-FILM-001…006.

### REQ-SHOW-008 (ON AIR lamp)
THE SYSTEM SHALL show on the bezel a small round lamp with the label `ON AIR`.
WHILE the last known live status has `onAir = true`
THE SYSTEM SHALL light the lamp (red, glowing, slow pulse);
OTHERWISE it SHALL be dark grey.

### REQ-SHOW-009 (lamp from SSE, no polling)
THE SYSTEM SHALL set the lamp from one `GET /api/live` at load and then from the `EventSource` on
`/api/live/stream`; it SHALL NOT poll.
WHEN a stream message carries `onAir` THE SYSTEM SHALL set the lamp to it.
WHEN the stream reports an error THE SYSTEM SHALL turn the lamp off (the state is unknown) until the next message.
A message that is not valid JSON of the contract shape SHALL be ignored and reported through `console.warn`
with a reason.

### REQ-SHOW-010 (lamp accessibility)
THE lamp SHALL have `role="status"` and an `aria-label` from i18n ("On air" / "Off air" in EN, RU, HU) that
follows the lamp state and the interface language.

### REQ-SHOW-011 (live refresh)
WHEN a stream message carries a `version` different from the last seen one
AND the displayed page number is 100 or 400–403
THE SYSTEM SHALL fetch that page again and repaint it WITHOUT the channel-change effect
(no noise, no flicker; the subpage index is kept when it still exists).
WHEN the displayed page is any other page THE SYSTEM SHALL do nothing.
A response that arrives after the user has moved to another page SHALL be dropped.

### REQ-SHOW-012 (default page)
WHEN the TV loads
THE SYSTEM SHALL decide the first page before the first `PAGE_REQUESTED`: 400 when `GET /api/live` says
`onAir = true`, otherwise 100.
WHEN the request takes longer than 800 ms, answers 404 / any non-200 status, returns an invalid body, or fails
THE SYSTEM SHALL load 100.
WHEN the user has already requested a page during that wait THE SYSTEM SHALL NOT overwrite it.

### REQ-SHOW-013 (compact remote)
THE SYSTEM SHALL render the remote as a small rounded dark body containing: digit keys 1–9 and 0
(one row on wide screens; a 3 × 4 keypad with 0 centred when the width is ≤ 480 px);
four round Fastext keys in red, green, yellow and cyan with no text;
and icon keys INDEX (house), REVEAL (`?`) and HOLD (pause bars), drawn as inline SVG or ASCII
(no font-dependent symbols).

### REQ-SHOW-014 (key labels)
EVERY remote key SHALL have an `aria-label` and a `title` taken from i18n in EN, RU and HU.
The digit label is the word for "Digit" followed by the digit (EN: `Digit 1`).

### REQ-SHOW-015 (language switcher)
THE language switcher SHALL stay on the remote, small, with the rule of REQ-I18N-003 unchanged:
the current language is NOT a button; the other two are buttons in the fixed order RU · EN · HU minus the
current one, labelled `RU`, `EN`, `HU`.

### REQ-SHOW-016 (keyboard unchanged)
THE keyboard bindings of REQ-REMOTE-002 (digits, R/G/Y/C, I, ?, H) SHALL work exactly as before.

### REQ-SHOW-017 (viewports)
At 1536 × 735 the whole set and the remote SHALL be visible without scrolling.
At 390 × 844 the screen SHALL span the full width at the top and the remote SHALL be below it, with everything
visible or the page scrolling vertically only.

### REQ-SHOW-018 (fixture)
THE SYSTEM SHALL ship `apps/tv/fixtures/400.tti` (header row, title "ATLAS LIVE", "OFF AIR - SEE 300") so that
a preview build without a server can dial 400.

### REQ-SHOW-019 (tests)
vitest: layout math (whole-pixel scale when ≥ 1 fits, fit-to-width below, never wider than `vw`);
default-page choice with a fake `fetch` and fake timers; the live-refresh rule (only 100 and 400–403, no
channel effect); lamp state from a fake `EventSource`; i18n labels in EN/RU/HU; the language switcher order.
Playwright `e2e/show.test.ts` at 1536 × 735 and 390 × 844: no horizontal scroll, no `text-overflow: ellipsis`,
remote below screen, 101 by keyboard and by clicks, red Fastext key, screenshots
`e2e/screenshots/show-<viewport>-<page>.png`.

### REQ-SHOW-020 (base URL)
THE Playwright config SHALL read `ATLAS_BASE_URL`; WHEN set it starts no web server and uses that URL, and the
show tests additionally assert that the lamp is lit and that page 400 is the default page.
Without it the config keeps the `vite preview` setup with fixtures (off air → 100).

### REQ-SHOW-024 (decision keys on the remote)
WHEN the displayed page carries a pending decision, THE SYSTEM SHALL enable the on-screen red, green and yellow
keys even if the page has no Fastext link for them, so a mouse or touch user can answer the decision exactly like
a keyboard user. Cyan stays tied to its link. (Found by the architect on the live stand 2026-12-02: the red key on
page 101 was disabled because FL had no red link.)

### REQ-SHOW-025 (desktop remote strip)
WHILE the viewport is wider than 480 px, THE SYSTEM SHALL lay the remote out as one compact strip under the set
(colour keys · digits · icon keys · languages, the channel line below in small type), so the screen gets the height.

### REQ-SHOW-026 (whole-pixel rows) — replaces the "integer multiple of 480 × 500" rule of REQ-SHOW-002
THE SYSTEM SHALL size the glass as 25 rows of `cellH` whole CSS pixels, `cellH` the largest whole number for which
25·cellH fits the available height and round(25·cellH·4/3) fits the available width; every teletext row then owns
exactly `cellH` screen rows. Integer multiples of the canvas (cellH 20, 40, …) are a special case. Only below
MIN_CELL_H (6 px) is the scale fractional. At 1536 × 735 the glass is 800 × 600; at 390 × 844 it is 367 × 275.
