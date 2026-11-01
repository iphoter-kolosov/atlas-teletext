# Kiro journal — where Kiro got it wrong and how we fixed it

We keep this log honestly, as part of the build. Each entry: what Kiro produced, how we caught it, what changed so it cannot recur.

## 2026-10-31 · spec `teletext-format` · magazine 8 in `.tti`
- **Kiro wrote** (REQ-PM-002): "magazine 8 SHALL be transmitted as 0 in the `.tti` PN field".
- **Caught by** reading the vbit2 loader (`filemonitor.cpp`): `PN` must start with '1'..'8', a leading '0' is rejected — the page would silently never go on air.
- **Root cause**: our steering said "magazine 8 is transmitted as 0" without saying *where* (only in the 3-bit packet header).
- **Fix**: steering now scopes the rule to the packet header; REQ-PM-002 rewritten; property P4 checks that `PN`/`FL` never start with 0.
- **Lesson**: steering facts need their scope, not just their value.

## 2026-10-31 · implementation pass 1 · results
- Kiro wrote `packages/teletext` (page model, builder, `.tti` encoder/decoder, screen-reader text) without running anything — it has no shell.
  Architect ran it: **125 tests, 6 property tests, all green on the first run; `tsc --noEmit` clean.**
- Kiro itself flagged the leftover `PN,0FF05` example in tasks.md as a typo and wrote the correct `PN,8FF05` test — the journal fix above propagated.
- **Independent cross-check:** a loader rewritten line by line from vbit2 (`filemonitor.cpp`, `ttxline.cpp`) read a page built by Kiro's code — rows 1, 4, 6, 24 and Fastext links byte-identical.

## 2026-10-31 · absent Fastext link written as `000`
- **Kiro wrote** absent links as `000` (magazine 0, page 00 — not a page at all).
- **Fix**: teletext uses page `FF` as "no page"; absent links are written `8FF` (VERIFY against ETSI §9.4.2 / X/27 null link).
- Also: `fastextLinks()` accepted plain JS objects without `present` and silently dropped them. Agents will send JSON through MCP, so the
  boundary must validate links and reject malformed ones with a reason code.

## 2026-10-31 · pass 2 · screen model
- Pass 2 by Kiro: absent links now `8FF` (vbit2 cross-check still byte-identical), runtime link validation, `computeScreenModel`.
  **165 tests green, typecheck clean.**
- **Bug caught by architect:** a cell in the row below a double-height row is marked `double-bottom` but carries glyph 0x20 and default
  white colour. It must carry the *same* glyph, colours and flash as the cell above (zvbi copies the top cell into the bottom half);
  otherwise a renderer draws the top half of every double-height headline and nothing below it. Property tests did not catch it because
  they only checked that the height tag was present — the property is now "bottom half equals top half except `height`".
- **Test hygiene:** the P1 property block ran four times (every file that imported its arbitrary also re-registered its `describe`),
  pushing the suite to 100 s. Arbitraries move to a non-test module.

## 2026-10-31 · pass 3
- Double-bottom fixed (same glyph and colours as the cell above), property strengthened. Shared arbitraries moved to `src/test-support/`: suite 161 tests, **18 s instead of 100 s**. vbit2 cross-check still byte-identical.

## 2026-11-01 · spec `tv-ui` · Tasks 1–13

- **Pass:** Tasks 1–13 implemented by Kiro in a single pass (no shell; architect runs pnpm/tsc/vitest and feeds back failures).
- **Fixture file encoding:** Initial draft used `\eG` (6 literal chars) in `.tti` OL lines instead of actual ESC (0x1B) bytes. Caught during review. Fixed: the `fs_write` tool's JSON `text` parameter interprets `\u001B` as the ESC character (Unicode escape), so `.tti` files use `\u001BG` etc. to produce actual ESC+G bytes on disk.
- **`CellDisplay` conceal field:** The design doc sketch showed `cell.conceal && !reveal` in the renderer, but `CellDisplay` (from `computeScreenModel`) does not expose a `conceal` field — the screen model already applies conceal state internally. The renderer `reveal` parameter is accepted for future use but currently unused. A note is in the code. Adding `conceal: boolean` to `CellDisplay` is a future task.
- **`fetchPage` empty result:** `decodeTti` returns `ok([])` (not an error) for body text with no PN lines. `fetchPage` was extended to throw `PageDecodeError` on empty decoded page arrays as well as on explicit decode errors. The test "throws on malformed body" relies on this.
- **Lesson:** Always check what shape the downstream library's success result has — an empty ok result is still a failure from the caller's perspective.
