# Design: teletext-format (`packages/teletext`)

## Overview

`packages/teletext` is a **pure TypeScript** library with no I/O.
It exports five concerns through a single `index.ts`:

| Export | Responsibility |
|---|---|
| `PageAddress`, `TeletextPage` | Immutable value types — the page model |
| `PageBuilder` | Mutable builder for composing rows safely |
| `encodeTti` / `decodeTti` | Encode a `TeletextPage` to `.tti` text and decode it back |
| `computeScreenModel` | Apply spacing-attribute rules to produce per-cell display state |
| `screenReaderText` | Extract plain text from a `TeletextPage` |

Property tests live in `*.prop.test.ts` files beside the source.
Unit tests live in `*.test.ts` files beside the source.

---

## Module layout

```
packages/teletext/
  src/
    address.ts          PageAddress value type + validation
    page.ts             TeletextPage immutable type; row/cell types
    builder.ts          PageBuilder class
    encoder.ts          encodeTti() — page → .tti string
    decoder.ts          decodeTti() — .tti string → TeletextPage[]
    screen-model.ts     computeScreenModel() — cell display state
    screen-reader.ts    screenReaderText()
    attributes.ts       Attribute code constants + Set-At/Set-After table
    errors.ts           Typed error union (reason codes)
    index.ts            public re-exports
  src/
    address.test.ts
    address.prop.test.ts
    builder.test.ts
    builder.prop.test.ts
    encoder.test.ts
    encoder.prop.test.ts
    decoder.test.ts
    screen-model.test.ts
    screen-model.prop.test.ts
    screen-reader.test.ts
    screen-reader.prop.test.ts
  package.json
  tsconfig.json
  vitest.config.ts
```

---

## Data types

### `PageAddress`

```ts
interface PageAddress {
  readonly magazine: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  readonly page: number;      // 0x00–0xFF
  readonly subpage: number;   // 0–99 decimal
}
```

`magazine` 8 is valid in the model; the encoder converts it to '0' in the PN field.
Validation lives in `makePageAddress(m, p, s): Result<PageAddress, TeletextError>`.

### `TeletextRow`

```ts
type Cell = number;  // 0x00–0x7F

interface TeletextRow {
  readonly cells: readonly Cell[];         // length === 40
  readonly isDoubleHeightShadow: boolean;  // true → content authored by builder
}
```

### `TeletextPage`

```ts
interface TeletextPage {
  readonly address: PageAddress;
  readonly rows: readonly TeletextRow[];   // length === 25, indices 0–24
  readonly fastextLinks: readonly FastextLink[];  // length === 6
  readonly cycleTime: number;              // 1–255 seconds
  readonly pageStatus: number;            // default 0x8000
  readonly subcode: number;               // default 0x0000
  readonly region: number;               // 0–F, default 0
}
```

### `FastextLink`

```ts
type FastextLink =
  | { present: false }
  | { present: true; address: PageAddress };
```

### Error types

```ts
type TeletextErrorCode =
  | 'ROW_OVERFLOW'           // writing past cell 40
  | 'DOUBLE_HEIGHT_SHADOW'   // writing to a shadow row
  | 'INVALID_MAGAZINE'
  | 'INVALID_PAGE'
  | 'INVALID_SUBPAGE'
  | 'INVALID_CYCLE_TIME'
  | 'INVALID_FASTEXT_LINK'
  | 'DECODE_INVALID_PN'
  | 'DECODE_INVALID_OL';

interface TeletextError {
  readonly code: TeletextErrorCode;
  readonly reason: string;
}

type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };
```

No `any`; no silent fallbacks — every error carries a reason code.

---

## `attributes.ts`

Constants for all spacing attribute codes sourced **only** from teletext-spec.md:

```ts
export const ATTR = {
  ALPHA_RED:           0x01,
  ALPHA_GREEN:         0x02,
  ALPHA_YELLOW:        0x03,
  ALPHA_BLUE:          0x04,
  ALPHA_MAGENTA:       0x05,
  ALPHA_CYAN:          0x06,
  ALPHA_WHITE:         0x07,
  FLASH:               0x08,
  STEADY:              0x09,
  END_BOX:             0x0A,
  START_BOX:           0x0B,
  NORMAL_HEIGHT:       0x0C,
  DOUBLE_HEIGHT:       0x0D,
  // 0x0E, 0x0F: Level 2.5+ only, NOT Level 1 — not exported
  MOSAIC_RED:          0x11,
  MOSAIC_GREEN:        0x12,
  MOSAIC_YELLOW:       0x13,
  MOSAIC_BLUE:         0x14,
  MOSAIC_MAGENTA:      0x15,
  MOSAIC_CYAN:         0x16,
  MOSAIC_WHITE:        0x17,
  CONCEAL:             0x18,
  CONTIGUOUS_MOSAICS:  0x19,
  SEPARATED_MOSAICS:   0x1A,
  ESC_SWITCH_G0:       0x1B,
  BLACK_BACKGROUND:    0x1C,
  NEW_BACKGROUND:      0x1D,
  HOLD_MOSAICS:        0x1E,
  RELEASE_MOSAICS:     0x1F,
} as const;
```

0x00 (alpha black) and 0x10 (mosaic black) are Level 2.5+ only per teletext-spec.md and are intentionally absent.
0x0E, 0x0F (double width/size) are Level 2.5+ only and are intentionally absent.

The Set-At / Set-After table will be added once ETSI EN 300 706 §12.2 is verified (see task T-SCR-01).

---

## `builder.ts` — `PageBuilder`

`PageBuilder` is a class with mutable state; `build()` returns an immutable `TeletextPage`.

### Row cursor model

Each row has a cursor (0–40). Operations append to the current cursor position.
When the cursor would exceed 40, the operation returns `{ ok: false, error: ROW_OVERFLOW }`.

### Key methods

```ts
class PageBuilder {
  // Navigation
  row(n: number): this                          // set active row (0–24)
  
  // Spacing attributes (each advances cursor by 1)
  alphaColour(c: AlphaColour): Result<this, TeletextError>
  mosaicColour(c: MosaicColour): Result<this, TeletextError>
  flash(): Result<this, TeletextError>
  steady(): Result<this, TeletextError>
  normalHeight(): Result<this, TeletextError>
  doubleHeight(): Result<this, TeletextError>   // also marks row+1 as shadow
  blackBackground(): Result<this, TeletextError>
  newBackground(): Result<this, TeletextError>
  contiguousMosaics(): Result<this, TeletextError>
  separatedMosaics(): Result<this, TeletextError>
  holdMosaics(): Result<this, TeletextError>
  releaseMosaics(): Result<this, TeletextError>
  
  // Text (each character advances cursor by 1)
  text(s: string): Result<this, TeletextError>  // 7-bit G0 codes 0x20–0x7F
  
  // Mosaic character (advances cursor by 1)
  mosaic(code: number): Result<this, TeletextError>  // 0x20–0x7F in G1
  
  // Raw cell — for low-level use only
  rawCell(code: number): Result<this, TeletextError> // 0x00–0x7F
  
  // Links
  fastextLinks(links: readonly FastextLink[]): this
  
  // Page-level metadata
  cycleTime(seconds: number): this
  pageStatus(flags: number): this
  subcode(sc: number): this
  region(r: number): this
  
  // Finalise
  build(): TeletextPage
}
```

`doubleHeight()` writes 0x0D into the current row and sets `isDoubleHeightShadow = true` on row `activeRow + 1`. Any subsequent write to the shadow row returns `{ ok: false, error: DOUBLE_HEIGHT_SHADOW }`.

Row initialisation on `build()` or on explicit `row(n)` transition: cells filled to 40 with 0x20 (space) if shorter, cursor reset to 0 (or end of existing content).

---

## `encoder.ts` — `encodeTti()`

```ts
function encodeTti(page: TeletextPage): string
```

Algorithm:

1. Write `PN,mppss` — magazine digit 1–8 (magazine 8 written as `8`), pp = page as 2-char uppercase hex, ss = subpage as 2-char zero-padded decimal.
2. Write `SC,` + subcode as 4-char hex.
3. Write `PS,` + pageStatus as 4-char hex.
4. Write `RE,` + region as 1-char hex.
5. Write `CT,` + cycleTime + `,T`.
6. For each row 0–24: write `OL,` + row index + `,` + encodeRow(cells).
7. If any Fastext link is present: write `FL,` + six hex values (000 for absent).

### `encodeRow(cells: readonly Cell[]): string`

For each of the 40 cells:
- If code ∈ 0x00–0x1F: emit ESC (0x1B) then `code + 0x40`.
- Otherwise: emit the byte as-is (0x20–0x7F is safe).

The resulting string contains no raw byte < 0x20 except 0x1B within valid ESC pairs.

---

## `decoder.ts` — `decodeTti()`

```ts
function decodeTti(source: string): Result<TeletextPage[], TeletextError>
```

Algorithm:

1. Split source on `\n` (or `\r\n`).
2. For each line, split on the first `,` to get key and value.
3. Dispatch on key:
   - `PN` → validate and start a new page accumulator.
   - `SC`, `PS`, `RE` → set metadata on current page.
   - `CT` → parse cycle time and mode; clamp to 1–255.
   - `OL` → decode row (see below) and store.
   - `FL` → parse six comma-separated hex values.
   - Any other key → skip silently.
4. Return the list of completed pages.

### `decodeRow(text: string): Cell[]`

Walk characters:
- If char is ESC (0x1B) and a next char exists: push `nextCharCode & 0x3F`, advance by 2.
- Else if charCode ∈ 0x80–0x9F: push `charCode & 0x7F`, advance by 1.
- Else if charCode < 0x20 (and not ESC): stop — end of row.
- Else: push charCode as-is, advance by 1.
- Stop at 40 cells.
- Pad to 40 with 0x20 if shorter.

---

## `screen-model.ts` — `computeScreenModel()`

```ts
interface CellDisplay {
  glyph: number;            // 0x00–0x7F
  fg: Colour;               // 0–6 (R G Y B M C W)
  bg: Colour;
  flash: boolean;
  height: 'normal' | 'double-top' | 'double-bottom';
  mosaicMode: 'contiguous' | 'separated';
  holdMosaics: boolean;
  isMosaic: boolean;        // true → glyph is G1 sextant pattern
}

function computeScreenModel(page: TeletextPage): readonly (readonly CellDisplay[])[]
// returns 25 rows × 40 cells
```

### State machine per row

Row state (reset at start of each row per teletext-spec.md):

```
fg = white, bg = black, flash = false, height = normal,
mosaicMode = contiguous, holdMosaics = false, isMosaic = false
lastMosaic = 0x20
```

**NOTE:** The Set-At / Set-After timing for each attribute code is **VERIFIED ONLY AFTER** task T-SCR-01 completes. The implementation must consult the verified table in `attributes.ts`, not assume timing.

Double-height propagation: after processing all rows, a second pass marks every cell in row r+1 as `height = double-bottom` wherever row r contains any cell with `height = double-top`.

---

## `screen-reader.ts` — `screenReaderText()`

```ts
function screenReaderText(page: TeletextPage): string
```

1. Skip double-height shadow rows entirely.
2. For each non-skipped row, collect cells where: code ≥ 0x20 AND cell is not in mosaic mode.
3. Join collected characters into a row string; discard empty row strings.
4. Join row strings with `\n`.

The result contains only characters with code ≥ 0x20 (property P6).

---

## Property-test strategy

Each property maps to a `fast-check` test in a `*.prop.test.ts` file.

| Property | Arbitraries | Check |
|---|---|---|
| P1 | `fc.array(builderOp)` → build page | all cells in 0x00–0x7F, each row length === 40 |
| P2 | same arbitrary → encode → decode | deep-equal original page |
| P3 | same arbitrary → encode | every OL line: no byte < 0x20 except 0x1B in valid pair |
| P4 | `fc.array(fc.tuple(fc.integer(1,8), fc.integer(0,255)))` | valid page addresses only accepted by Fastext setter |
| P5 | builder ops including doubleHeight() | screen model: row r double-top → row r+1 all double-bottom |
| P6 | same arbitrary → screenReaderText | no char code < 0x20 in result |

Arbitraries for builder operations will be defined in `builder.prop.test.ts` and imported by the other `*.prop.test.ts` files to keep them consistent.

---

## Invariants enforced at compile time

- `TeletextRow.cells` is typed `readonly Cell[]` where `Cell = number`; range checks are runtime.
- `PageAddress.magazine` is typed as a union `1|2|3|4|5|6|7|8`, validated at construction.
- The `ATTR` object is `as const`; downstream code uses `typeof ATTR[keyof typeof ATTR]` for exhaustive switches.
- No `any`; `@typescript-eslint/no-explicit-any` (or biome equivalent) will flag violations.

---

## Out of scope for this package

- Level 2.5+ attributes (0x00, 0x0E, 0x0F, 0x10) — not Level 1.
- National option subset mapping (Hungarian, German, etc.) — VERIFY §15.2 before implementing; tracked as a separate task.
- Packet 28 / page function coding — row index ≥ 25 is accepted and round-trips but not interpreted.
- I/O (file system reads/writes) — callers pass strings in and receive strings out.
