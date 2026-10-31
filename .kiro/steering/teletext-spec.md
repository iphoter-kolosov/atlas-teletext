# Teletext Level 1 — the facts we rely on

Source of truth: **ETSI EN 300 706 V1.2.1 (2003-04), "Enhanced Teletext specification"** (free from etsi.org).
Rule: every fact used in code is listed here with its section. Marked **VERIFY** = not yet checked against the document; check before relying on it.

## Page geometry
- 40 columns. Row 0 = header (page number, service name, clock). Rows 1–23 = display. Row 24 = Fastext prompt row. (§9.3, VERIFY row 24 usage)
- Page address: magazine 1–8 and two hex page digits; magazine 8 is transmitted as 0. Pages 100–8FF; human-dialled pages use decimal digits.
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
- Set-At vs Set-After behaviour differs per attribute (§12.2). VERIFY the table before implementing the renderer.
- Start of every row resets to: white alpha, steady, normal height, black background, contiguous, release.
- Double height: the row below is not displayed (its content ignored).
- Mosaic (G1) characters: 2×3 sextants; bit mapping per §15.7. VERIFY bit order.

## Characters
- 7-bit, odd parity on air. G0 Latin with national option subsets (English, German, Hungarian, …), §15.2. VERIFY Hungarian subset table.

## .tti file (MRG Systems format, read by vbit2)
Lines `KEY,value`: `DE,` description · `PN,mppss` page number + subpage · `SC,` subcode · `PS,` page status · `CT,` cycle time ·
`OL,n,text` output line n (control codes escaped) · `FL,red,green,yellow,cyan,next,index` Fastext links. VERIFY escaping rules and
`PS` bits against vbit2 sources before export tests are written.
