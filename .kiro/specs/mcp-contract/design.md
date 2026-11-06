# Design: mcp-contract (`apps/mcp`)

## Overview

`apps/mcp` is the only app that writes pages and records decisions. It wraps the three pure packages behind two
network surfaces:

- **MCP** (official `@modelcontextprotocol/sdk`) over **stdio** (a judge's local Kiro) and **streamable HTTP**
  (the public demo) — tools `publish_page`, `request_decision`, `read_decision`.
- **HTTP** for the TV — `GET /api/pages/:num` (serves `.tti`) and `POST /api/decisions/:id` (colour-key press
  with a seal check).

It depends on `@atlas/teletext` (page build/validate/encode), `@atlas/editor` (decision layout + attention
budget), and `@atlas/seal` (bind/verify decisions), each through its public `index.ts`.

```
agent (Kiro)                         TV browser
   │ MCP stdio / streamable HTTP        │ GET /api/pages/:num   POST /api/decisions/:id
   ▼                                    ▼
┌───────────────────────────────────────────────────────┐
│ apps/mcp                                                │
│  tools.ts      publish_page / request_decision / read   │
│  engine.ts     the operations as pure functions         │
│  http.ts       /api/pages/:num, /api/decisions/:id      │
│  contract.ts   schema + teletext validation (errors)    │
│  channels.ts   isolation, size/rate limits, TTL, token  │
│  store.ts      single-file SQLite (node:sqlite)          │
└───────────────────────────────────────────────────────┘
      │              │               │
   @atlas/teletext  @atlas/editor   @atlas/seal
```

---

## File layout

```
apps/mcp/
  src/
    server.ts       boots the one-port stand: /api + /mcp (streamable HTTP) + static TV
    stdio.ts        boots the stdio MCP transport for a local Kiro
    tools.ts        registers the three MCP tools on an McpServer; input schemas
    engine.ts       publish_page / request_decision / read_decision / press / read-page as pure fns
    http.ts         GET /api/pages/:num, POST /api/decisions/:id, static serving (for apps/tv)
    contract.ts     validatePageInput(): schema + teletext checks → structured errors
    channels.ts     channel resolution, isolation, size/rate limits, TTL, main-channel token
    store.ts        SQLite access (node:sqlite DatabaseSync), one file, resettable
    config.ts       limits, TTLs, keys (demo key ≠ main key), token
    errors.ts       structured error type shared by tools + HTTP
    index.ts        public entry (for tests / embedding)
  test/
    store.test.ts                     contract.test.ts
    publish_page.contract.test.ts
    request_decision.contract.test.ts
    read_decision.contract.test.ts
    http.test.ts                      transport.contract.test.ts
    full-path.contract.test.ts        publish → press key → read
    seal-dies.contract.test.ts        amount changed after publishing
    safety.contract.test.ts           isolation / size / rate / TTL / token
  README.md         "connect your Kiro in one minute"
  package.json
  tsconfig.json
  vitest.config.ts
```

---

## Storage decision: SQLite via built-in `node:sqlite`

**Chosen: a single SQLite file via the built-in `node:sqlite` module (`DatabaseSync`, Node 22), NOT
`better-sqlite3`** (architect's instruction, 2026-11-06: better-sqlite3 is a native addon whose build fails on
some hosts). The built-in needs no native build, is synchronous and transactional, stays one file, and is
resettable by deleting it (REQ-STO-001). Run the server with `node --experimental-sqlite` on Node 22; tests use
`:memory:`.

Reasons:
- **Concurrency.** Two transports (stdio + HTTP) and the TV poll concurrently. `node:sqlite` is synchronous and
  transactional, so the used-set update for one-time seal verification is atomic (`INSERT OR IGNORE` into
  `used_seals` keyed by `(channelId, actionId)`) — a JSON file would need a hand-rolled lock and risks a lost
  update (double-spending a seal).
- **Expiry + limits are queries.** TTL reclamation and per-channel counts are simple `DELETE ... WHERE expiry <`
  and `COUNT(*)` — awkward to do safely over a rewritten JSON blob.
- **Resettable** as required: delete the `.sqlite` file (REQ-STO-001). Tests use an in-memory DB (`:memory:`).

Schema (one file):
```
channels(id TEXT PRIMARY KEY, kind TEXT /* 'main' | 'anon' */, createdAt INTEGER)
pages(channelId TEXT, num TEXT, subpage INTEGER, tti TEXT, expiry INTEGER,
      PRIMARY KEY(channelId, num, subpage))
actions(channelId TEXT, actionId TEXT, kind TEXT, amount INTEGER, currency TEXT,
        recipient TEXT, pageVersion INTEGER, expiry INTEGER, mac TEXT, keyId TEXT,
        state TEXT /* pending|decided|expired|broken */, chosenKey TEXT, decidedAt INTEGER,
        PRIMARY KEY(channelId, actionId))
used_seals(channelId TEXT, actionId TEXT, usedAt INTEGER, PRIMARY KEY(channelId, actionId))
```

---

## `contract.ts` — validation and self-correcting errors

`validatePageInput(input: unknown): Result<BuiltPage, ContractError>`

1. **Schema check** (field presence/types, zod) → `SCHEMA_INVALID` with the JSON path of the first bad field.
2. **Build through `@atlas/teletext` `PageBuilder`.** Each row's ops (a G0 string, or `{ attr }`) are flattened
   to cell codes first, so the app knows exactly:
   - `ROW_OVERFLOW` → `{ code: "ROW_OVERFLOW", row, over }` where `over` = (total cells in the row − 40).
   - non-G0 character (code outside 0x20–0x7F) → `{ code: "CHAR_NOT_G0", row, col, char }`.
   - address/magazine/link errors → the teletext reason code **unchanged** (`INVALID_MAGAZINE`,
     `FASTEXT_LINK_INVALID`, …) so agents use one vocabulary (REQ-CON-004).
3. Every error is structured JSON carrying row / over / col / char / field — enough to fix and retry once
   (REQ-CON-005). No prose-only errors.

The same validator backs both `publish_page` and the HTTP path, so the TV and agents see identical rules.

---

## `engine.ts` + `tools.ts` — the three MCP tools

The operations live in `engine.ts` as pure functions over a shared `{ store, channels, config }` context, so
contract tests call them directly against an in-memory store (fast, no network). `tools.ts` registers them on an
`McpServer`; errors are returned in the tool result as structured content, not thrown, so an agent reads the fix
and retries.

### `publish_page`
Input: `{ num, rows, subpage?, fastextLinks?, cycleTime? }`.
Flow: resolve channel (token → main, else anon) → rate check → `validatePageInput` → size/count check → store
page (with TTL for anon) → return `{ num, subpages }`.

### `request_decision`
Input: the `SealableAction` fields (`actionId, kind, amount, currency, recipient, pageVersion, expiry`) plus
`prompt` and `options` (≤ 4 coloured labels) and channel token.
Flow: validate as an editor decision event → `seal(action, serverKey(channel), keyId)` → `@atlas/editor` lays
the decision onto its 1xx page (options on row 24, Fastext links set) → store action (`state=pending`) + page →
return `{ num, sealCode }`.

### `read_decision`
Input: `{ actionId }`.
Flow: load action in the caller's channel → compute live state:
- not found → `{ state: "unknown" }`.
- decided → `{ state: "decided", key, decidedAt }`.
- `isBroken(...)` = `SEAL_EXPIRED` → `{ state: "expired" }`; other non-null → `{ state: "broken", reason }`.
- else → `{ state: "pending" }`.
Never a bare boolean (REQ-MCP-005).

---

## `http.ts` — TV API + static

### `GET /api/pages/:num`
Resolve channel (TV uses main locally via the Bearer token; demo visitors get an anon channel via a session id)
→ sweep expired → read stored subpages → concatenate their `.tti` → return `text/plain`. `404` when absent, so
the TV's existing `PageNotFoundError` path fires and it falls back to fixtures (REQ-HTTP-003). Byte-compatible
with `apps/tv/src/api/page-api.ts`.

### `POST /api/decisions/:id`
Body `{ key }`. Flow: load the stored action → rebuild it → `verify(action, seal, serverKey, keyId, now,
usedSet)`:
- ok → `markSealUsed` (atomic) + `recordDecision`, return `200` with the decision state.
- fail → `409` `SEAL_ALREADY_USED` / `410` `SEAL_EXPIRED` / `400` else, with `{ reason }`; record nothing.

### static
Any non-`/api`, non-`/mcp` GET is served from `../tv/dist` (the built TV), with a path-traversal guard and an
index.html fallback. This lets one process run the whole public stand.

The TV's `keys-api.ts` stub becomes a real POST to this endpoint (REQ-HTTP-004); only that one TV file changes.

---

## `channels.ts` — demo safety

- **Resolution:** a request with a valid **main-channel token** uses the main channel; anything else is bound to
  an **anonymous channel** keyed by session id. A main-channel write without the token therefore resolves to an
  anon channel instead — no main write leaks (REQ-SAFE-006).
- **Isolation:** every store query is scoped by `channelId`; there is no cross-channel read path (REQ-SAFE-002).
- **Limits:** per-channel max pages, max page byte size, max subpages, and a token-bucket rate limit per window.
  Over-limit → `{ code: "LIMIT_EXCEEDED", limit }`, never a crash (REQ-SAFE-003).
- **TTL:** anon pages carry `expiry = now + TTL`; a sweep (on read) deletes expired rows (REQ-SAFE-004).
- **G0 only:** demo-channel text is validated to the TV's English G0 set (REQ-SAFE-005 via REQ-CON-003).
- **Keys:** `config.ts` holds a demo seal key distinct from the main key; demo channels never use the main key,
  and there are no outbound network calls anywhere in the app (REQ-SAFE-007).

---

## Transports (`server.ts`, `stdio.ts`)

One set of tool implementations (`buildMcpServer`), registered on:
- a `StdioServerTransport` for local Kiro (`stdio.ts`, `stdio` script), and
- the SDK's `StreamableHTTPServerTransport` mounted at `/mcp` on the same HTTP server that serves `/api/...` and
  the static TV (`server.ts`, `start` script).

`start` listens on one port (env `PORT`, default **8798**) and seeds the demo store on first start (pages 100,
101, 150 — see below). The README gives the exact `kiro` MCP config snippet so a judge connects and calls
`publish_page` within a minute (REQ-MCP-006).

---

## First-start seeding

On first start, if the main channel holds no pages, the stand seeds:
- **100** (index) and **101** (a demo "Sign payment EUR 12000" decision) built through `@atlas/editor`, and
- **150** (build status) built directly through the `PageBuilder`,

and stores the sealed demo action so a key press on 101 verifies against a real seal. The stand never starts
empty.

---

## Test strategy

Contract tests run the engine functions/handlers directly against an in-memory SQLite store (no network needed):
- Per-tool happy path + each declared error path (REQ-TEST-001, REQ-TEST-004).
- Full path publish→press→read (REQ-TEST-002).
- Seal dies: publish a decision, mutate the stored action's amount, `read_decision` → `broken`, and a key press
  → `SEAL_FIELD_CHANGED`, nothing recorded (REQ-TEST-003).
- Safety: channel isolation, size limit, rate limit, TTL expiry, main-channel write refused without token
  (REQ-TEST-005).
- Transport smoke: an in-memory client lists the three tools and calls `publish_page` once (T-TRANSPORT-01).
- HTTP: `GET /api/pages/:num` decodes in `@atlas/teletext`; `POST /api/decisions/:id` returns the right status.

---

## Out of scope

- Authentication beyond the single main-channel token (no user accounts).
- The owner's **Ed25519** layer (seal spec note) — the server uses **HMAC seals only**; Ed25519 is a later
  spec that will wrap a seal.
- Replaying the sandbox "company of agents" day — that is the separate `sandbox` spec; this app only provides the
  tools and store it drives.
