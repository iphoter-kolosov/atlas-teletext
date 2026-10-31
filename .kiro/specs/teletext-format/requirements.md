# Requirements: teletext-format

Package: `packages/teletext` — pure TypeScript, no I/O.
Source of truth for all teletext facts: `.kiro/steering/teletext-spec.md` (which cites ETSI EN 300 706 V1.2.1).

---

## 1. Page model

### REQ-PM-001
WHEN a page address is created, the system SHALL accept a magazine number in the range 1–8 (inclusive), a page number in the range 0x00–0xFF (inclusive), and a subpage number in the decimal range 00–99 (inclusive).

### REQ-PM-002
WHEN a page address encodes magazine 8, the system SHALL write the magazine digit as `8` in `.tti` `PN` and `FL` fields (vbit2 rejects a leading `0`); the 0-for-8 coding applies only to the broadcast packet header, which this package does not emit.

### REQ-PM-003
WHEN a page is constructed, the system SHALL store exactly 25 rows, indexed 0–24. Row 0 is the header row; rows 1–23 are display rows; row 24 is the Fastext prompt row. (§9.3; VERIFY row 24 usage against ETSI EN 300 706 §9.3.)

### REQ-PM-004
WHEN a row is stored, the system SHALL contain exactly 40 cells, each holding a 7-bit code in the range 0x00–0x7F.

### REQ-PM-005
WHEN Fastext links are stored on a page, the system SHALL store exactly 6 link slots in order: red, green, yellow, cyan, link-5, index. Each link SHALL be either a valid page address (magazine 1–8, page 0x00–0xFF, subpage wildcard 0x3F7F) or an explicit "absent" sentinel.

### REQ-PM-006
WHEN a page address is expressed in human-readable form, the system SHALL format it as a 3-digit decimal string matching the historical teletext convention (e.g. magazine 1, page 0x00 = "100"; magazine 8, page 0xFF = "8FF"). (VERIFY decimal-digit display convention against ETSI EN 300 706 §9.3.)

---

## 2. Builder API

### REQ-BLD-001
WHEN the builder appends a spacing attribute to a row, the system SHALL consume exactly one cell for that attribute, placing its code (0x00–0x1F) in that cell position.

### REQ-BLD-002
WHEN the builder appends printable text to a row, the system SHALL store each character as its 7-bit G0 code (0x20–0x7F) in successive cells.

### REQ-BLD-003
WHEN an operation would cause a row to exceed 40 cells, the system SHALL reject the operation and return an error with a machine-readable reason code rather than silently truncating.

### REQ-BLD-004
WHEN the builder sets a foreground colour, the system SHALL insert the corresponding alpha colour attribute (0x01–0x07) in the row at the current cursor position.

### REQ-BLD-005
WHEN the builder sets a background colour using "new background", the system SHALL insert attribute 0x1D (new background) at the current cursor position, consistent with teletext-spec §12 (Set-At: new background takes effect on the same cell — verified 31.10.2026).

### REQ-BLD-006
WHEN the builder sets "black background", the system SHALL insert attribute 0x1C at the current cursor position.

### REQ-BLD-007
WHEN the builder enables flash, the system SHALL insert attribute 0x08 (flash) at the current cursor position.

### REQ-BLD-008
WHEN the builder enables double height on a row r, the system SHALL mark row r+1 as a "double-height shadow" row, and any content the builder attempts to write to row r+1 SHALL be rejected with an error.

### REQ-BLD-009
WHEN the builder appends mosaic characters to a row, the system SHALL accept only codes in the G1 mosaic range (0x20–0x7F when in mosaic mode) after a mosaic colour attribute (0x11–0x17) has been set.

### REQ-BLD-010
WHEN the builder switches contiguous/separated mosaics, the system SHALL insert attribute 0x19 (contiguous) or 0x1A (separated) respectively.

### REQ-BLD-011
WHEN the builder holds or releases mosaics, the system SHALL insert attribute 0x1E (hold mosaics) or 0x1F (release mosaics) respectively.

### REQ-BLD-012
WHEN a row begins, the builder SHALL initialise the row state to: white alpha, steady, normal height, black background, contiguous mosaics, release mosaics — matching the teletext-spec row-reset rule.

### REQ-BLD-013
WHEN `fastextLinks()` is called, the system SHALL validate every element in the array at runtime. An element that is not exactly `{present: false}` or `{present: true, address: <valid PageAddress>}` SHALL be rejected with reason code `FASTEXT_LINK_INVALID`. This validation is required because agents submit links as JSON through MCP and the boundary must reject malformed payloads.

---

## 3. .tti encoder

### REQ-ENC-001
WHEN a page is encoded to `.tti`, the system SHALL write one `PN,mppss` line per subpage where `m` is the magazine digit (magazine 8 written as '8'), `pp` is the page in uppercase hex, and `ss` is the subpage in two decimal digits.

### REQ-ENC-002
WHEN a page is encoded, the system SHALL write `SC,hhhh` (subcode, 4 hex digits), `PS,hhhh` (page status, default `8000`), and `RE,h` (region, default `0`) after each `PN` line.

### REQ-ENC-003
WHEN a page is encoded, the system SHALL write a `CT,n,T` line (cycle time, timed mode) where n is clamped to the range 1–255.

### REQ-ENC-004
WHEN a row is encoded to an `OL,n,text` line, the system SHALL encode each control code c (0x00–0x1F) as the two-byte sequence ESC (0x1B) followed by the byte `c + 0x40`, so that vbit2 decodes it as `next & 0x3F`.

### REQ-ENC-005
WHEN a row is encoded, the system SHALL NOT emit any raw byte with value < 0x20 other than the ESC byte (0x1B) used in the escape sequence defined above.

### REQ-ENC-006
WHEN a row is encoded, the system SHALL emit exactly 40 cells worth of encoded bytes (after ESC-expansion of control codes), dropping any cells beyond 40.

### REQ-ENC-007
WHEN Fastext links are present, the system SHALL write one `FL,r,g,y,c,l,i` line containing the six page numbers in hex, with absent links represented as `8FF` (the teletext null-link sentinel: magazine 8, page FF). VERIFY against ETSI §9.4.2 / X/27 null-link encoding. The legacy value `000` SHALL NOT be written for absent links; only `8FF`.

### REQ-ENC-008
WHEN a page contains rows with row index 25 or above (packet 28 or similar), the system SHALL write those as `OL,n,text` lines with n ≥ 25, consistent with the teletext-spec note that "25+ are packets".

---

## 4. .tti decoder

### REQ-DEC-001
WHEN the decoder reads a `PN,mppss` line, the system SHALL start a new subpage with magazine = first digit (rejecting '0' with reason code `PN_BAD_MAGAZINE`), page = two hex digits, subpage = two decimal digits.

### REQ-DEC-002
WHEN the decoder reads an `OL,n,text` line, the system SHALL decode each ESC + byte pair as `byte & 0x3F`, bytes 0x80–0x9F as `byte & 0x7F`, and SHALL stop at the first raw byte < 0x20 that is not part of an ESC sequence.

### REQ-DEC-003
WHEN the decoder reads an `OL` line, the system SHALL accept at most 40 cells and discard any further characters.

### REQ-DEC-004
WHEN the decoder reads a `FL` line, the system SHALL parse the six comma-separated hex page numbers into the page's Fastext link slots. The value `8FF` SHALL be decoded as an absent link. The legacy value `000` SHALL also be decoded as absent (for compatibility with files written by older encoders).

### REQ-DEC-005
WHEN the decoder encounters an unrecognised key, the system SHALL silently skip that line (matching vbit2 behaviour for `DS`, `SP`, `DE`, `MS`).

### REQ-DEC-006
WHEN decoding is complete, the system SHALL return a result that round-trips: every page the builder can produce, `decode(encode(page))` SHALL equal the original page (property P2).

---

## 5. Screen model (renderer-independent)

### REQ-SCR-001
WHEN the screen model is computed for a page row, the system SHALL apply the row-reset defaults at the start of each row: white alpha foreground, steady, normal height, black background, contiguous mosaics, release mosaics.

### REQ-SCR-002
WHEN the screen model processes a spacing attribute, the system SHALL apply Set-At or Set-After timing as verified 31.10.2026 against the zvbi Level 1 renderer.

Set-At codes (take effect on the current cell):
  0x09 steady, 0x0C normal height, 0x18 conceal, 0x19 contiguous mosaics,
  0x1A separated mosaics, 0x1C black background, 0x1D new background, 0x1E hold mosaics.

Set-After codes (take effect from the next cell):
  0x01–0x07 alpha colour, 0x08 flash, 0x0A end box, 0x0B start box, 0x0D double height,
  0x11–0x17 mosaic colour, 0x1B ESC, 0x1F release mosaics.

### REQ-SCR-003
WHEN the screen model computes the resolved state for each cell, the system SHALL produce: glyph (7-bit code or mosaic pattern), foreground colour (one of 7 colours), background colour (one of 7 colours), flash flag (boolean), height mode (normal | double-top | double-bottom), mosaic mode (contiguous | separated), hold-mosaics flag (boolean).

### REQ-SCR-004
WHEN a row r is marked double-height, the system SHALL render row r cells (after the attribute) with `height = double-top` and replace all cells of row r+1 with `height = double-bottom` and `glyph = 0x20`. Double-height is ignored on row 0 and on rows ≥ 23.

### REQ-SCR-005
WHEN a cell holds a spacing attribute code (0x00–0x1F), it SHALL display as a space in the screen model (unless hold-mosaics is active in mosaic mode, in which case the last-held mosaic character is displayed instead).

### REQ-SCR-006
WHEN hold-mosaics is active (0x1E set, Set-At), the system SHALL display the last valid mosaic character in the cell occupied by a spacing attribute, until 0x1F (release mosaics, Set-After) fires on the cell after 0x1F.

### REQ-SCR-007
WHEN a row is in mosaic mode (a mosaic colour attribute 0x11–0x17 has been seen, Set-After), the system SHALL interpret character codes in the mosaic ranges (0x20–0x3F, 0x60–0x7F — i.e. codes with bit 0x20 set) as G1 mosaic sextant patterns. Codes 0x40–0x5F are blast-through G0 capitals and SHALL NOT be marked as mosaic. (VERIFY G1 bit order against ETSI EN 300 706 §15.7.)

### REQ-SCR-008
WHEN a box attribute (start-box 0x0B, end-box 0x0A) is encountered, the system SHALL require two consecutive occurrences to change the box state. A single occurrence SHALL have no effect (Set-After, two-in-a-row rule per teletext-spec.md).

---

## 6. Screen-reader text

### REQ-SR-001
WHEN screen-reader text is generated for a page, the system SHALL iterate rows 0–24 in order and, for each row, output the printable non-control characters in cell order.

### REQ-SR-002
WHEN a cell holds a spacing attribute (0x00–0x1F), the system SHALL omit it from the screen-reader text.

### REQ-SR-003
WHEN a cell is in mosaic mode, the system SHALL omit it from the screen-reader text (mosaics are graphical; they carry no textual meaning).

### REQ-SR-004
WHEN a row r+1 is the double-height shadow of row r, the system SHALL omit row r+1 from the screen-reader text entirely.

### REQ-SR-005
WHEN the screen-reader text for a row is empty (all cells were control codes or mosaics), the system SHALL omit that row from the output rather than emitting a blank line.

---

## 7. Correctness properties

### REQ-PROP-P1
FOR ALL pages produced by the builder: every row SHALL have exactly 40 cells and every cell code SHALL be in the range 0x00–0x7F.

### REQ-PROP-P2
FOR ALL pages produced by the builder: `decode(encode(page))` SHALL equal `page` (the full round-trip).

### REQ-PROP-P3
FOR ALL `OL` lines produced by the encoder: no raw byte with value < 0x20 other than 0x1B (ESC) SHALL appear.

### REQ-PROP-P4
FOR ALL Fastext links stored on a page: each non-absent link SHALL be a valid page address in the range 100–8FF (magazine 1–8, page 0x00–0xFF).

### REQ-PROP-P5
FOR ALL rows in the screen model: if row r has any cell with `height = double-top`, then every cell in row r+1 SHALL have `height = double-bottom` and `glyph = 0x20`.

### REQ-PROP-P6
FOR ALL screen-reader text output: no character with code < 0x20 SHALL appear in the resulting string.
