# Teletext Level 1 — the facts we rely on

Source of truth: **ETSI EN 300 706 V1.2.1 (2003-04), "Enhanced Teletext specification"** (free from etsi.org).
Rule: every fact used in code is listed here with its section. Marked **VERIFY** = not yet checked against the document; check before relying on it.

## Page geometry
- 40 columns. Row 0 = header (page number, service name, clock). Rows 1–23 = display. Row 24 = Fastext prompt row. (§9.3, VERIFY row 24 usage)
- Page address: magazine 1–8 and two hex page digits. Magazine 8 is coded as 0 **only inside the broadcast packet header** (3-bit field); in `.tti` `PN` and `FL`, and everywhere in our API, magazine 8 is written as `8` (vbit2 rejects `0`). Pages 100–8FF; human-dialled pages use decimal digits.
- Subpages: a page may rotate subpages (e.g. 101 1/3). (VERIFY subcode bits)

## Spacing attributes (Level 1, codes 0x00–0x1F, each occupies one cell and shows as a space unless "hold mosaics")
| Code | Meaning | Code | Meaning |
|---|---|---|---|
| 0x01–0x07 | alpha red, green, yellow, blue, magenta, cyan, white | 0x11–0x17 | mosaic red … white |
| 0x08 | flash | 0x18 | conceal |
| 0x09 | steady | 0x19 | contiguous mosaics |
| 0x0A | end box | 0x1A | separated mosaics |
| 0x0B | start box | 0x1B | ESC (switch G0 set) |
| 0x0C | normal height | 0x1C | black background |
| 0x0D | double height | 0x1D | new background (current foreground becomes background) |
| 0x0E, 0x0F | double width / size (Level 2.5+, **not** Level 1) | 0x1E | hold mosaics |
| 0x00, 0x10 | alpha/mosaic black (Level 2.5+, **not** Level 1) | 0x1F | release mosaics |
- **Set-At / Set-After — verified 31.10.2026** against the zvbi Level 1 renderer (`src/teletext.c`, the reference open-source decoder;
  facts only, no code copied — zvbi is GPL). Per cell: (1) apply Set-At codes, (2) decide the glyph, (3) apply Set-After codes.
  - Set-At: 0x09 steady, 0x0C normal size, 0x18 conceal, 0x19 contiguous, 0x1A separated, 0x1C black background,
    0x1D new background (background := current foreground), 0x1E hold mosaics.
  - Set-After: 0x01–0x07 alpha colour (also clears conceal, switches to alphanumeric mode (exits mosaic mode); the hold-mosaics state is kept; ETSI EN 300 706 §12.2), 0x08 flash, 0x0A end box, 0x0B start box,
    0x0D double height, 0x11–0x17 mosaic colour (clears conceal, enters mosaic mode), 0x1B ESC (toggle G0 set), 0x1F release mosaics.
  - Glyph of an attribute cell: space, or — if hold is on **and** mosaic mode is on — the last held mosaic character. Because alpha colour is Set-After, the alpha colour cell itself is still drawn in mosaic mode (it shows the held mosaic); the cells after it are G0 text.
  - In mosaic mode a code with bit 0x20 set (0x20–0x3F, 0x60–0x7F) is a mosaic and becomes the held mosaic; 0x40–0x5F show G0 capitals ("blast-through").
  - Boxes need the code **twice in a row** (start box = 0x0B 0x0B, end box = 0x0A 0x0A); a single code does nothing.
  - Double height is ignored on row 0 and on rows ≥ 23. When a row has double height, the next row is not displayed:
    double cells become bottom halves, all other cells of the next row become spaces.
- Start of every row resets to: white alpha, steady, normal height, black background, contiguous, release.
- Double height: the row below is not displayed (its content ignored).
- Mosaic (G1) characters: 2×3 sextants. Bits: 0x01 top-left, 0x02 top-right, 0x04 middle-left, 0x08 middle-right, 0x10 bottom-left, 0x40 bottom-right (0x20 always set; 0x7F = full block, 0x60 = bottom-right only). Separated mosaics draw the same sextants with gaps. VERIFY: bit order is from memory and matches Unicode sextant numbering 1–6; confirm against ETSI §15.7 before the renderer test is frozen.

## Characters
- 7-bit, odd parity on air. G0 Latin with national option subsets (English, German, Hungarian, …), §15.2. VERIFY Hungarian subset table.
- English option used by the TV (table `apps/tv/assets/g0-english-bedstead.json`): ASCII except 0x23 £, 0x5B ←, 0x5C ½, 0x5D →, 0x5E ↑, 0x5F #, 0x60 —, 0x7B ¼, 0x7C ‖, 0x7D ¾, 0x7E ÷; 0x7F is a solid block. Glyphs: Bedstead (CC0), the SAA5050 typeface, 5×9 in a 6×10 cell.

## .tti file (MRG Systems format) — verified 31.10.2026 against vbit2 sources
Source: github.com/peterkvt80/vbit2 `filemonitor.cpp` (loader) and `ttxline.cpp` (line decoding). Keys vbit2 knows:
`DS SP DE CT PN SC PS MS OL FL RD RE PF`; one `KEY,value` per line.
- `PN,mppss` — m = magazine 1–8 (first char must be '1'..'8'), pp = page hex 00–FF, ss = subpage **decimal** 00–99. Each `PN` starts a new subpage.
- `SC,hhhh` — subcode, hex. `PS,hhhh` — page status flags, hex (typical `8000`). `RE,h` — region 0–F.
- `CT,n,T|C` — cycle time n seconds (clamped 1–255); `T` = timed mode, `C` = cycles.
- `OL,n,text` — output row n (row 0 header … 24; 25+ are packets, e.g. 28 page function/coding). Decoding per character:
  byte `0x1B` (ESC) + next char → code = `next & 0x3F` — so a control code c (0x00–0x1F) is written as ESC followed by `c + 0x40`
  (alpha red 0x01 → ESC `A`; the teletext ESC attribute 0x1B → ESC `[`). Bytes 0x80–0x9F also map to `& 0x7F`.
  **Any other raw byte < 0x20 ends the line.** At most 40 cells; extra characters are dropped.
- `FL,r,g,y,c,l,i` — six Fastext links, hex page numbers (red, green, yellow, cyan, link 5, index); subpage = any (0x3F7F).
- `DE,` description, `DS,` source, `SP,` path, `MS,` mask — ignored on load.
Property tests must cover: encode → vbit2-style decode returns the same 40-byte row for every row we can produce.
