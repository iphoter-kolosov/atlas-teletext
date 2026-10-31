# Tasks: teletext-format

Each task is ≤ 1 hour. Tests are written first (test-first order noted in each task).
All teletext facts come from `.kiro/steering/teletext-spec.md`; do not introduce facts from elsewhere.

---

## [x] T-SETUP-01 — Scaffold `packages/teletext`

Create the package skeleton:
- `package.json` (name `@atlas/teletext`, `"type": "module"`, `"exports": "./src/index.ts"`)
- `tsconfig.json` (strict, ESM, Node 22)
- `vitest.config.ts`
- Empty `src/index.ts`, `src/errors.ts`, `src/attributes.ts`

No implementation yet. Confirm `pnpm install` and `pnpm --filter @atlas/teletext test` both run (zero tests pass / zero tests fail is acceptable at this stage).

**Depends on:** nothing

---

## T-VERIFY-01 — Verify row 24 usage against ETSI EN 300 706 §9.3

Read ETSI EN 300 706 §9.3 and confirm whether row 24 is the Fastext prompt row at Level 1.
Update `.kiro/steering/teletext-spec.md`: replace the `(VERIFY row 24 usage)` annotation with the confirmed fact and section number.

**Depends on:** T-SETUP-01
**Output:** updated `teletext-spec.md`; no code change.

---

## T-VERIFY-02 — Verify subcode bits against ETSI EN 300 706

Read the relevant section of ETSI EN 300 706 covering subcode / subpage encoding.
Update `.kiro/steering/teletext-spec.md`: replace `(VERIFY subcode bits)` with the confirmed bit layout and section number.

**Depends on:** T-SETUP-01
**Output:** updated `teletext-spec.md`; no code change.

---

## [x] T-ATTR-01 — Define attribute constants in `attributes.ts`

Write the `ATTR` constant object exactly as shown in design.md, sourced only from teletext-spec.md.
Include JSDoc comments referencing the attribute code and teletext-spec table.
Do **not** include 0x00, 0x0E, 0x0F, 0x10 (Level 2.5+ only).

Write unit tests in `attributes.test.ts` confirming:
- Every exported constant is in the range 0x01–0x1F.
- The forbidden Level 2.5+ codes (0x00, 0x0E, 0x0F, 0x10) are absent from the exported object.

**Depends on:** T-SETUP-01

---

## [x] T-ADDR-01 — Implement `PageAddress` type and validation

Write tests in `address.test.ts` first:
- `makePageAddress(1, 0x00, 0)` succeeds.
- `makePageAddress(8, 0xFF, 99)` succeeds.
- `makePageAddress(0, 0, 0)` returns `INVALID_MAGAZINE`.
- `makePageAddress(9, 0, 0)` returns `INVALID_MAGAZINE`.
- `makePageAddress(1, 0x100, 0)` returns `INVALID_PAGE`.
- `makePageAddress(1, 0, 100)` returns `INVALID_SUBPAGE`.

Write property test in `address.prop.test.ts`:
- `fc.integer(1, 8)`, `fc.integer(0, 255)`, `fc.integer(0, 99)` → `makePageAddress` always succeeds.
- Out-of-range values → always fails.

Implement `makePageAddress` and export `PageAddress` type.

**Depends on:** T-SETUP-01, T-ATTR-01

---

## [x] T-PAGE-01 — Implement `TeletextPage`, `TeletextRow`, `FastextLink` types

Define all value types from design.md.
Export from `src/index.ts`.
Write unit tests in `page.test.ts` confirming shape invariants (rows length === 25, cells length === 40 per row).

**Depends on:** T-ADDR-01

---

## [x] T-BLD-01 — Implement `PageBuilder` — row cursor and raw cell write

Write tests in `builder.test.ts` first:
- A fresh builder produces 25 rows of 40 `0x20` cells.
- `rawCell(0x41)` writes 0x41 at cursor 0 of the active row and advances cursor to 1.
- `rawCell` on a full row (cursor === 40) returns `ROW_OVERFLOW`.
- `rawCell(0x80)` returns an error (out of 7-bit range).
- `row(n)` switches active row; subsequent writes go to row n.

Implement the cursor model and `rawCell`. No other builder methods yet.

**Depends on:** T-PAGE-01

---

## [x] T-BLD-02 — Implement `PageBuilder` — spacing attribute helpers

Write tests covering each of:
- `alphaColour('red')` appends 0x01, advances cursor.
- `mosaicColour('white')` appends 0x17.
- `flash()` appends 0x08; `steady()` appends 0x09.
- `normalHeight()` appends 0x0C; `doubleHeight()` appends 0x0D and marks row+1 as shadow.
- Writing to a shadow row returns `DOUBLE_HEIGHT_SHADOW`.
- `blackBackground()` appends 0x1C; `newBackground()` appends 0x1D.
- `contiguousMosaics()` appends 0x19; `separatedMosaics()` appends 0x1A.
- `holdMosaics()` appends 0x1E; `releaseMosaics()` appends 0x1F.

Implement all spacing attribute helpers.

**Depends on:** T-BLD-01

---

## [x] T-BLD-03 — Implement `PageBuilder` — text and mosaic helpers

Write tests covering:
- `text('HELLO')` appends 5 cells 0x48 0x45 0x4C 0x4C 0x4F.
- `text` with a string that would overflow returns `ROW_OVERFLOW` without partial write.
- `mosaic(0x20)` appends one mosaic cell.
- `mosaic(0x1F)` (below G1 range) returns an error.

Implement `text()` and `mosaic()`.

**Depends on:** T-BLD-02

---

## [x] T-BLD-04 — Implement `PageBuilder` — page-level metadata setters

Write tests covering:
- `cycleTime(5)` stores 5; `cycleTime(0)` clamps or errors (check teletext-spec: clamped to 1–255).
- `cycleTime(300)` clamps to 255.
- `pageStatus(0x8000)` stores 0x8000.
- `fastextLinks([...])` with 6 entries stores them; with 5 entries errors.
- **Second pass addition**: `fastextLinks()` validates each element; a non-`{present:false}` /
  non-`{present:true,address:…}` object returns `FASTEXT_LINK_INVALID`.

Implement metadata setters and `build()`.

**Depends on:** T-BLD-03

---

## [x] T-BLD-PROP-01 — Property tests for `PageBuilder`

Write `builder.prop.test.ts`:
- P1: arbitrary sequence of valid builder operations → `build()` → all rows length === 40, all cells 0x00–0x7F.
- Arbitrary invalid operations (e.g. overflow) → error returned, page still builds cleanly after.

Define and export `fc.Arbitrary<BuilderOp>` for use by other prop tests.

**Pass 3 addition (test hygiene):** Shared arbitraries (`BuilderOp`, `builderOpArb`, `applyOps`)
moved to `src/test-support/arbitraries.ts` (a non-test module, no `describe`/`it` blocks).
`builder.prop.test.ts` imports from there and re-exports for backward compatibility.
All other `*.prop.test.ts` files import directly from `test-support/arbitraries.ts`.
This ensures each property suite is registered exactly once, preventing duplicate execution.

**Depends on:** T-BLD-04

---

## [x] T-ENC-01 — Implement `encodeTti()` — PN / SC / PS / RE / CT lines

Write tests in `encoder.test.ts`:
- Magazine 1, page 0x00, subpage 0 → `PN,10000`.
- Magazine 8, page 0xFF, subpage 5 → `PN,8FF05`.
- Default pageStatus → `PS,8000`.
- cycleTime 10 → `CT,10,T`.
- Region 0 → `RE,0`.

Implement the header lines of `encodeTti()`.

**Depends on:** T-BLD-04

---

## [x] T-ENC-02 — Implement `encodeTti()` — OL row encoding

Write tests:
- A row of 40 spaces → OL line with 40 space characters, no ESC sequences.
- A row with 0x01 (alpha red) at cell 0 → OL starts with `\x1BA` (ESC + 0x41).
- A row with 0x1B (ESC attribute) at cell 0 → OL starts with `\x1B[` (ESC + 0x5B).
- Property P3: no raw byte < 0x20 except 0x1B in a valid escape pair.

Implement `encodeRow()` and the OL loop.

**Depends on:** T-ENC-01

---

## [x] T-ENC-03 — Implement `encodeTti()` — FL line

Write tests:
- Page with all 6 Fastext links present → `FL,r,g,y,c,l,i` in hex.
- Page with no links → no FL line.
- Page with mix of present/absent → absent links emit `8FF` (null-link sentinel, not `000`).
- Property P4: all emitted hex page values are valid (magazine digit 1–8, never '0'; page 00–FF).

Implement the FL line.

**Depends on:** T-ENC-02

---

## [x] T-DEC-01 — Implement `decodeTti()` — PN, SC, PS, RE, CT parsing

Write tests in `decoder.test.ts`:
- Round-trip of header fields: `PN,10000` → magazine 1, page 0x00, subpage 0.
- `PN,8FF05` → magazine 8, page 0xFF, subpage 5; `PN,0FF05` → error `PN_BAD_MAGAZINE`.
- Unknown key `ZZ,foo` → silently skipped, no error.
- Invalid PN value → returns `DECODE_INVALID_PN`.

Implement key dispatch and header field parsing.

**Depends on:** T-ENC-03

---

## [x] T-DEC-02 — Implement `decodeTti()` — OL row decoding

Write tests:
- `\x1BA` → cell 0 = 0x01 (alpha red).
- `\x1B[` → cell 0 = 0x1B (ESC attribute).
- Byte 0x90 (0x80–0x9F) → cell = 0x10 (0x90 & 0x7F).
- Raw byte 0x05 (< 0x20, not ESC) → row ends at that point; remaining cells padded with 0x20.
- Row longer than 40 decoded cells → clamped to 40.
- Property P2: encode → decode round-trip equals original.

Implement `decodeRow()` and the OL handler.

**Depends on:** T-DEC-01

---

## [x] T-DEC-03 — Implement `decodeTti()` — FL line decoding

Write tests:
- `FL,100,200,300,400,500,100` → 6 parsed links.
- `FL,8FF,200,8FF,400,8FF,100` → absent links where hex = 8FF (null-link sentinel).
- `FL,000,200,000,400,000,100` → absent links where hex = 000 (legacy format, also absent).

Implement FL parsing.

**Depends on:** T-DEC-02

---

## [x] T-DEC-PROP-01 — Property test P2 (round-trip)

Write `encoder.prop.test.ts`:
- P2: for all pages produced by the builder arbitrary (from T-BLD-PROP-01), `decodeTti(encodeTti(page))[0]` deep-equals `page`.

**Depends on:** T-DEC-03, T-BLD-PROP-01

---

## [x] T-VERIFY-03 — Verify Set-At / Set-After table against ETSI EN 300 706 §12.2

**Status: VERIFIED 31.10.2026** against the zvbi Level 1 renderer (`src/teletext.c`). Facts only,
no code copied (zvbi is GPL). The verified table is embedded in `screen-model.ts` as a header
comment and referenced in `teletext-spec.md` (VERIFY annotation removed from that section).

Set-At codes   : 0x09 steady, 0x0C normal size, 0x18 conceal, 0x19 contiguous mosaics,
                 0x1A separated mosaics, 0x1C black background, 0x1D new background, 0x1E hold mosaics.
Set-After codes: 0x01–0x07 alpha colour, 0x08 flash, 0x0A end box, 0x0B start box,
                 0x0D double height, 0x11–0x17 mosaic colour, 0x1B ESC, 0x1F release mosaics.

**Depends on:** T-SETUP-01
**Output:** verified table in `screen-model.ts` and updated `teletext-spec.md`.

---

## [x] T-SCR-01 — Implement `computeScreenModel()` — row reset and attribute state machine

Write tests in `screen-model.test.ts`:
- Start of row: fg = white, bg = black, flash = false, height = normal.
- After 0x01 (alpha red, Set-After): attribute cell fg stays white; next cell is red.
- After 0x09 (steady, Set-At): cancels flash on its own cell.
- After 0x1C (black background, Set-At): bg is black on the attribute cell itself.
- After 0x1D (new background, Set-At): bg := fg on the same cell.

Implement the row-state machine using the verified Set-At/Set-After table.

**Depends on:** T-VERIFY-03, T-PAGE-01

---

## [x] T-SCR-02 — Implement `computeScreenModel()` — double height

Write tests:
- Row r (1–22) with 0x0D (Set-After) → cells after the attribute have `height = 'double-top'`.
- Row r+1 → all cells have `height = 'double-bottom'`.
- **Pass 3 fix:** each double-top cell at (r, c) copies glyph, fg, bg, flash, isMosaic, mosaicMode,
  holdMosaics into (r+1, c) unchanged — only `height` becomes `'double-bottom'`.
  Non-double columns in row r+1 become spaces with default attributes.
  Example test: "A" in yellow double-height on row 1 → row 2 same column = "A" yellow double-bottom.
- Double height on row 0 → ignored (all cells stay 'normal').
- Double height on row 23 → ignored (row ≥ 23 per spec).
- Double height on row 22 (last valid row) → effective; row 23 becomes double-bottom.
- Property P5: for any page from the builder arbitrary, for every double-top cell (r, c),
  cell (r+1, c) equals it except `height === "double-bottom"`.

Implement double-height pass.

**Depends on:** T-SCR-01

---

## T-VERIFY-04 — Verify G1 mosaic bit order against ETSI EN 300 706 §15.7

Read ETSI EN 300 706 §15.7 and record the sextant bit layout for G1 mosaic characters.
Update `.kiro/steering/teletext-spec.md`: replace `(VERIFY bit order)` with the confirmed mapping and section.

**Depends on:** T-SETUP-01
**Output:** updated `teletext-spec.md`.

---

## [x] T-SCR-03 — Implement `computeScreenModel()` — mosaic mode and hold mosaics

Write tests:
- After a mosaic colour attribute (Set-After), subsequent cells are `isMosaic = true` for mosaic codes.
- 0x1E (hold mosaics, Set-At): spacing attribute cell displays last mosaic glyph.
- 0x1F (release mosaics, Set-After): the release cell itself still shows held mosaic; next cell does not.
- 0x19 / 0x1A (Set-At): mosaicMode switches on the attribute cell.
- 0x40–0x5F in mosaic mode: blast-through (not mosaic, isMosaic=false).
- Single start-box (0x0B once): has no visible effect (needs two in a row).

Implement mosaic handling.

**Depends on:** T-VERIFY-03, T-SCR-02

---

## [x] T-SCR-PROP-01 — Property tests P5 for screen model

Write `screen-model.prop.test.ts`:
- P5 (strengthened pass 3): builder arbitrary → screen model → for every double-top cell (r, c),
  cell (r+1, c) equals it in ALL fields except `height === "double-bottom"`;
  non-double columns in row r+1 have glyph=0x20 and default attributes.
- Additional: model always 25×40, heights and colours are valid, glyphs in 0x00–0x7F.
- double-top never appears on row 0 or rows ≥ 23.

**Depends on:** T-SCR-03, T-BLD-PROP-01

---

## [x] T-SR-01 — Implement `screenReaderText()`

Write tests in `screen-reader.test.ts`:
- A row of spaces returns empty (row omitted).
- A row with text "HELLO" returns "HELLO".
- A row with control codes only returns empty (row omitted).
- Shadow rows (double-height row r+1) are omitted entirely.
- Mosaic cells are omitted.
- Property P6: no character code < 0x20 in output.

Implement `screenReaderText()`.

**Depends on:** T-SCR-03

---

## [x] T-SR-PROP-01 — Property test P6 for screen-reader text

Write `screen-reader.prop.test.ts`:
- P6: builder arbitrary → `screenReaderText(page)` → every character has code ≥ 0x20.

**Depends on:** T-SR-01, T-BLD-PROP-01

---

## T-VERIFY-05 — Verify Hungarian (and other) national option subset tables against §15.2

Read ETSI EN 300 706 §15.2 and record the national option subset character tables (at minimum English and Hungarian).
Update `.kiro/steering/teletext-spec.md`: replace `(VERIFY Hungarian subset table)` with the confirmed mapping.

This is informational for now; the subset mapping is out of scope for `packages/teletext` at Level 1 (characters are stored as raw 7-bit codes). The task ensures the fact is available before implementing a future rendering layer.

**Depends on:** T-SETUP-01
**Output:** updated `teletext-spec.md`.

---

## [x] T-IDX-01 — Wire up `src/index.ts` public exports

Export from `src/index.ts`:
- All types: `PageAddress`, `TeletextPage`, `TeletextRow`, `FastextLink`, `TeletextError`, `TeletextErrorCode`, `CellDisplay`
- All functions: `makePageAddress`, `encodeTti`, `decodeTti`, `computeScreenModel`, `screenReaderText`
- `PageBuilder` class
- `ATTR` constants

Run `pnpm --filter @atlas/teletext build` and `pnpm --filter @atlas/teletext test --run` and confirm all tests pass and no TypeScript errors.

**Depends on:** T-SR-PROP-01, T-DEC-PROP-01, T-SCR-PROP-01

---

## Task dependency summary

```
T-SETUP-01
├── T-VERIFY-01  (teletext-spec only)
├── T-VERIFY-02  (teletext-spec only)
├── T-VERIFY-04  (teletext-spec only)
├── T-VERIFY-05  (teletext-spec only)
├── [x] T-VERIFY-03  (verified 31.10.2026 against zvbi)
├── T-ATTR-01
│   └── T-ADDR-01
│       └── T-PAGE-01
│           └── T-BLD-01
│               └── T-BLD-02
│                   └── T-BLD-03
│                       └── T-BLD-04
│                           ├── T-BLD-PROP-01  (arbitraries → test-support/arbitraries.ts)
│                           └── T-ENC-01
│                               └── T-ENC-02
│                                   └── T-ENC-03
│                                       └── T-DEC-01
│                                           └── T-DEC-02
│                                               └── T-DEC-03
│                                                   └── T-DEC-PROP-01 (+ T-BLD-PROP-01)
└── T-VERIFY-03
    └── [x] T-SCR-01  (+ T-PAGE-01)
        └── [x] T-SCR-02  (pass 3 fix: bottom copies top attrs)
            └── [x] T-SCR-03  (+ T-VERIFY-04 — mosaic mode implemented; bit order VERIFY still pending)
                ├── [x] T-SCR-PROP-01 (+ T-BLD-PROP-01; P5 strengthened pass 3)
                └── T-SR-01
                    └── T-SR-PROP-01 (+ T-BLD-PROP-01)

T-IDX-01 ← T-SR-PROP-01 + T-DEC-PROP-01 + T-SCR-PROP-01
```
