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
