# Tasks: mcp-contract

App: `apps/mcp`. Depends on `@atlas/teletext`, `@atlas/editor` (attention-budget), `@atlas/seal` through their
public `index.ts`. Each task ≤ 1 hour, test-first. All start unchecked — the architect reviews this spec, and
the `editor` and `seal` packages, before any implementation here.

---

## [x] T-SETUP-01 — Scaffold `apps/mcp`

- `package.json` (name `@atlas/mcp`, `"type":"module"`), deps: `@modelcontextprotocol/sdk`,
  `@atlas/teletext`/`@atlas/editor`/`@atlas/seal` (`workspace:*`); devDeps vitest + a schema lib (zod).
  Storage uses the built-in `node:sqlite` (`DatabaseSync`), NOT better-sqlite3 (native build fails on some
  hosts) — architect's instruction.
- `tsconfig.json` (strict, ESM, Node 22), `vitest.config.ts`.
- Empty `src/index.ts`, `src/errors.ts`, `src/config.ts`.
- Confirm `pnpm --filter @atlas/mcp test` runs.

**Depends on:** editor + seal packages exist (their specs implemented first).

---

## [x] T-STO-01 — SQLite store

Write `store` tests first (in-memory `:memory:` db):
- Create channel; insert/read a page scoped by channel; a different channel cannot read it.
- Insert an action; record a decision; the used-set insert is atomic (second insert of the same action fails).
- Expiry sweep deletes pages past their expiry.

Implement `store.ts` with the schema from design.md (using `node:sqlite`).

**Depends on:** T-SETUP-01

---

## [x] T-CON-01 — `validatePageInput` schema stage

Write tests first:
- Missing/typed-wrong field → `SCHEMA_INVALID` with the field path.

Implement the schema (zod) stage of `contract.ts`.

**Depends on:** T-SETUP-01

---

## [x] T-CON-02 — `validatePageInput` teletext stage (self-correcting errors)

Write tests first (REQ-TEST-004):
- A 45-cell row → `{ code:"ROW_OVERFLOW", row, over: 5 }`.
- A non-G0 character → `{ code:"CHAR_NOT_G0", row, col, char }`.
- Bad magazine/page/link → the teletext reason code unchanged.

Implement the `PageBuilder`-driven stage; the row is flattened to cells first so `over` and `col` are exact.

**Depends on:** T-CON-01, teletext `PageBuilder`.

---

## [x] T-CH-01 — Channels: resolution, isolation, limits, TTL, token

Write tests first (REQ-TEST-005):
- Anon channels are isolated (no cross-read).
- Size limit and rate limit each reject with `LIMIT_EXCEEDED`, no crash.
- Page TTL expiry.
- Main-channel write without token refused (resolves to anon); with token accepted.

Implement `channels.ts` + the demo/main key split in `config.ts`.

**Depends on:** T-STO-01

---

## [x] T-TOOL-01 — `publish_page`

Write `publish_page.contract.test.ts` first:
- Valid page → stored, returns `{ num, subpages }`.
- Each error path (schema, row over, non-G0, bad magazine) returns its structured code.

Implement `publish_page` (engine + `tools.ts`).

**Depends on:** T-CON-02, T-CH-01

---

## [x] T-TOOL-02 — `request_decision`

Write `request_decision.contract.test.ts` first:
- Valid action → sealed (via `@atlas/seal`), laid out on its 1xx page (via `@atlas/editor`), stored
  `state=pending`, returns `{ num, sealCode }`.
- Options > 4 or duplicate colour keys → error.

Implement `request_decision`.

**Depends on:** T-TOOL-01, seal + editor packages.

---

## [x] T-TOOL-03 — `read_decision`

Write `read_decision.contract.test.ts` first:
- unknown / pending / decided / expired / broken states each return their named state, never a boolean.

Implement `read_decision` (uses `isBroken` from `@atlas/seal`).

**Depends on:** T-TOOL-02

---

## [x] T-HTTP-01 — `GET /api/pages/:num`

Write tests first:
- Stored page → `.tti` text byte-compatible with `apps/tv` decoding; `404` when absent.

Implement the handler in `http.ts`.

**Depends on:** T-STO-01

---

## [x] T-HTTP-02 — `POST /api/decisions/:id`

Write tests first:
- Valid unused seal → `200`, state `decided`, used-set persisted.
- Already-used → `409 SEAL_ALREADY_USED`; expired → `410 SEAL_EXPIRED`; changed field → `400
  SEAL_FIELD_CHANGED`; nothing recorded on failure.

Implement the handler.

**Depends on:** T-TOOL-02, seal package.

---

## [x] T-TRANSPORT-01 — stdio + streamable HTTP server

- Register the three tools on a `StdioServerTransport` and on the SDK streamable-HTTP transport mounted beside
  the `/api/...` routes in `server.ts`. `start` serves the API + MCP + built TV on one port (env `PORT`,
  default 8798); `stdio` serves local Kiro.
- README "connect your Kiro in one minute": exact MCP config snippet + a `publish_page` example (REQ-MCP-006).

Smoke test: connect an in-memory client, list tools, call `publish_page` once.

**Depends on:** T-TOOL-03, T-HTTP-02

---

## [x] T-FULL-01 — Full-path and seal-dies contract tests

- `full-path.contract.test.ts` (REQ-TEST-002): publish a decision → press red → `read_decision`
  reports `decided`, key `red`.
- `seal-dies.contract.test.ts` (REQ-TEST-003): publish a decision, mutate the stored action's amount,
  `read_decision` → `broken`; a key press → `SEAL_FIELD_CHANGED`, nothing recorded.

**Depends on:** T-TRANSPORT-01

---

## [x] T-TV-01 — Wire the TV decision key to the real endpoint

Change only `apps/tv/src/api/keys-api.ts`: `postKeyPress` POSTs to `/api/decisions/:id` and awaits `200`; on
non-200 it surfaces the `SealReason`. The TV still falls back to fixtures when the server is absent (a network
error or a 404 from the fixture server) (REQ-HTTP-003).

**Depends on:** T-HTTP-02

---

## Real-run hardening (added 2026-11-06)

## [x] T-HARD-01 — Secrets: no defaults in production (REQ-SAFE-008)

- `config.ts`: read `ATLAS_MAIN_TOKEN` / `ATLAS_MAIN_KEY` / `ATLAS_DEMO_KEY` from env; in
  `NODE_ENV=production`, throw `MissingSecretError` naming the missing var(s). Derive keys with SHA-256 of the
  seed. Keep dev defaults only outside production.

**Depends on:** T-SETUP-01

---

## [x] T-HARD-02 — Showcase channel + anonymous fallback (REQ-SAFE-009/010)

- `store.ts`: add `showcase` channel kind.
- `channels.ts`: a read-only `show` channel; `showcase()`, `anonChannelId()`, channel-key validation.
- `engine.ts`: seed into the showcase; `readPageTti` / `readDecision` / `readDecisionMeta` fall back own → show.

**Depends on:** T-CH-01

---

## [x] T-HARD-03 — Channel keys on the TV (REQ-SAFE-011)

- `apps/tv/src/api/channel.ts`: random 4–6 char key (unambiguous alphabet) in `sessionStorage`,
  `channelHeaders()` adds `x-atlas-channel`.
- `page-api.ts` / `decision-api.ts` / `keys-api.ts`: send the header.
- Remote panel shows "Your channel: KEY"; page 100 overlays the key (`nav/channel-overlay.ts`).

**Depends on:** T-HARD-02

---

## [x] T-HARD-04 — Per-session streamable HTTP + request-only binding (REQ-MCP-007/SAFE-014)

- `server.ts`: one transport + one server per MCP session; `sessionIdGenerator` set; session map; close/DELETE
  cleanup; idle reaper; session cap. Binding (`token`, `channelKey`) read only from the request; the
  main-channel token is never injected. Export `startStand()`.

**Depends on:** T-TRANSPORT-01, T-HARD-02

---

## [x] T-HARD-05 — Showcase decision copy + tamper demo (REQ-SAFE-012/013)

- `engine.ts`: `pressDecisionKey` copies a showcase decision into the visitor's channel on first touch and
  decides there; `key === "tamper"` mutates the copy's amount and re-verifies → `SEAL_FIELD_CHANGED`.
- Page 199 "Connect your agent" (REQ-MCP-008).

**Depends on:** T-HARD-02

---

## [x] T-HARD-06 — End-to-end HTTP test (REQ-TEST-006)

- `test/e2e.http.test.ts`: `startStand` on a free port + temp DB, real SDK client over streamable HTTP. Cover
  every bullet in REQ-TEST-006.

**Depends on:** T-HARD-04, T-HARD-05

---

## A broken seal must be visible (added 2026-11-13)

## [x] T-BRK-01 — Record and show the previous seal (REQ-BRK-001…007, REQ-TEST-007)

Write `test/broken-seal.contract.test.ts` first (cases in REQ-TEST-007), then:
- `store.ts`: nullable `brokenSeal` column + migration for existing files; `StoredAction.brokenSeal`;
  `clearSealUsed`; `recordDecision` clears `brokenSeal`.
- `engine.ts`: `requestDecision` compares the new seal with the stored one, records / carries `brokenSeal`,
  stamps row 23 (`stampBrokenSeal`), keeps an identical re-request idempotent; `readDecision` returns
  `brokenSeal` on `pending`; `pressDecisionKey` removes the row from the stored page after a decision.
- `tools.ts`: `read_decision` description mentions `brokenSeal`.

Not run: this session has no shell; the architect runs `pnpm --filter @atlas/mcp test`.

**Depends on:** T-TOOL-03, T-HTTP-02

---

## Dependency summary

```
T-SETUP-01
├── T-STO-01
│   ├── T-CH-01
│   └── T-HTTP-01
└── T-CON-01
    └── T-CON-02
        └── T-TOOL-01 (+ T-CH-01)
            └── T-TOOL-02 (+ seal + editor)
                ├── T-TOOL-03
                │   └── T-BRK-01 (+ T-HTTP-02)
                └── T-HTTP-02 (+ seal)
                    └── T-TRANSPORT-01 (+ T-TOOL-03)
                        └── T-FULL-01
T-TV-01 ← T-HTTP-02

T-HARD-01 ← T-SETUP-01
T-HARD-02 ← T-CH-01
T-HARD-03 ← T-HARD-02
T-HARD-04 ← T-TRANSPORT-01, T-HARD-02
T-HARD-05 ← T-HARD-02
T-HARD-06 ← T-HARD-04, T-HARD-05
```
