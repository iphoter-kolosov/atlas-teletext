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
│  http.ts       /api/pages/:num, /api/decisions/:id      │
│  contract.ts   schema + teletext validation (errors)    │
│  channels.ts   isolation, size/rate limits, TTL, token  │
│  store.ts      single-file SQLite (better-sqlite3)       │
└───────────────────────────────────────────────────────┘
      │              │               │
   @atlas/teletext  @atlas/editor   @atlas/seal
```

---

## File layout

```
apps/mcp/
  src/
    server.ts       boots stdio + streamable HTTP MCP transports; mounts HTTP API
    tools.ts        the three MCP tools; input schemas; output shapes
    http.ts         GET /api/pages/:num, POST /api/decisions/:id (for apps/tv)
    contract.ts     validatePageInput(): schema + teletext checks → structured errors
    channels.ts     channel resolution, isolation, size/rate limits, TTL, main-channel token
    store.ts        SQLite access (better-sqlite3), one file, resettable
    config.ts       limits, TTLs, keys (demo key ≠ main key), token
    errors.ts       structured error type shared by tools + HTTP
    index.ts        public entry (for tests / embedding)
  test/
    publish_page.contract.test.ts
    request_decision.contract.test.ts
    read_decision.contract.test.ts
    full-path.contract.test.ts        publish → press key → read
    seal-dies.contract.test.ts        amount changed after publishing
    errors.contract.test.ts           row over / non-G0 / bad magazine detail
    safety.contract.test.ts           isolation / size / rate / TTL / token
  README.md         "connect your Kiro in one minute"
  package.json
  tsconfig.json
  vitest.config.ts
```

---

## Storage decision: SQLite (`better-sqlite3`)

**Chosen: a single SQLite file via `better-sqlite3`** (already named in `tech.md`), not a JSON file.

Reasons:
- **Concurrency.** Two transports (stdio + HTTP) and the TV poll concurrently. `better-sqlite3` is synchronous
  and transactional, so the used-set update for one-time seal verification is atomic — a JSON file would need a
  hand-rolled lock and risks a lost update (double-spending a seal).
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

`validatePageInput(input: unknown, channel): Result<BuiltPage, ContractError>`

1. **Schema check** (field presence/types) → `SCHEMA_INVALID` with the JSON path of the first bad field.
2. **Build through `@atlas/teletext` `PageBuilder`.** Each row's text/attributes are applied; a builder error is
   translated to a structured error:
   - `ROW_OVERFLOW` → `{ code: "ROW_OVERFLOW", row, over }` where `over` = (cells attempted − 40). (The builder
     is driven cell by cell so the app knows exactly how many cells overflowed.)
   - non-G0 character (code outside the TV's English G0 set) → `{ code: "CHAR_NOT_G0", row, col, char }`.
   - address/magazine/link errors → the teletext reason code **unchanged** (`INVALID_MAGAZINE`, …) so agents
     use one vocabulary (REQ-CON-004).
3. Every error is structured JSON carrying row / over / col / char / field — enough to fix and retry once
   (REQ-CON-005). No prose-only errors.

The same validator backs both `publish_page` and the HTTP path, so the TV and agents see identical rules.

---

## `tools.ts` — the three MCP tools

Each tool declares an input schema (zod or the SDK's schema type) and a typed output. Errors are returned in the
tool result as structured content, not thrown, so an agent reads the fix and retries.

### `publish_page`
Input: `{ channelToken?, num, rows, fastextLinks?, cycleTime? }`.
Flow: resolve channel (token → main, else anon) → `validatePageInput` → store pages (with TTL for anon) →
return `{ num, subpages, sealCode? }`.

### `request_decision`
Input: the `SealableAction` fields (`actionId, kind, amount, currency, recipient, pageVersion, expiry`) plus
`options` (≤ 4 coloured labels) and `channelToken?`.
Flow: `seal(action, serverKey(channel), keyId)` → `@atlas/editor` lays the decision onto its 1xx page (options on
row 24, Fastext links set) → store action (`state=pending`) + page → return `{ num, sealCode }`.

### `read_decision`
Input: `{ actionId, channelToken? }`.
Flow: load action in the caller's channel → compute live state:
- not found → `{ state: "unknown" }`.
- `isBroken(...)` non-null (a field/version changed vs the stored action) → `{ state: "broken", reason }`.
- `now > expiry` → `{ state: "expired" }`.
- decided → `{ state: "decided", key, decidedAt }`.
- else → `{ state: "pending" }`.
Never a bare boolean (REQ-MCP-005).

---

## `http.ts` — TV API

### `GET /api/pages/:num`
Resolve channel (TV uses main channel locally; demo visitors get their anon channel via a cookie/sessionId) →
read stored subpages → concatenate their `.tti` → return `text/plain`. `404` when absent, so the TV's existing
`PageNotFoundError` path fires and it falls back to fixtures (REQ-HTTP-003). The response is byte-compatible with
what `apps/tv/src/api/page-api.ts` already decodes.

### `POST /api/decisions/:id`
Body `{ key }`. Flow: load the stored action → rebuild it → `verify(action, seal, serverKey, keyId, now,
usedSet)`:
- ok → record `state=decided, chosenKey=key, decidedAt=now`, persist the returned used-set, return `200` with
  the decision state.
- fail → return `409`/`410`/`400` with `{ reason }` (`SEAL_ALREADY_USED` → 409, `SEAL_EXPIRED` → 410, else 400);
  record nothing.

The TV's `keys-api.ts` stub becomes a real POST to this endpoint (REQ-HTTP-004); only that one TV file changes.

---

## `channels.ts` — demo safety

- **Resolution:** a request with a valid **main-channel token** uses the main channel; anything else is bound to
  an **anonymous channel** keyed by session id (HTTP) or connection id (streamable HTTP). stdio (a local judge)
  defaults to a dedicated local channel.
- **Isolation:** every store query is scoped by `channelId`; there is no cross-channel read path (REQ-SAFE-002).
- **Limits:** per-channel max pages, max page byte size, max subpages, and a token-bucket rate limit per minute.
  Over-limit → `{ code: "LIMIT_EXCEEDED", limit }`, never a crash (REQ-SAFE-003).
- **TTL:** anon pages carry `expiry = now + TTL`; a sweep (on read and on a timer) deletes expired rows
  (REQ-SAFE-004).
- **G0 only:** demo-channel text is validated to the TV's English G0 set (REQ-SAFE-005 via REQ-CON-003).
- **Keys:** `config.ts` holds a demo seal key distinct from the main key; demo channels never use the main key,
  and there are no outbound network calls anywhere in the app (REQ-SAFE-007).

---

## Transports (`server.ts`)

One set of tool implementations, registered on:
- a `StdioServerTransport` for local Kiro, and
- the SDK's streamable-HTTP transport mounted on the same HTTP server that serves `/api/...`.

The README gives the exact `kiro` MCP config snippet (command + args to launch the stdio server from the repo),
so a judge connects and calls `publish_page` within a minute (REQ-MCP-006).

---

## Test strategy

Contract tests run the tools/handlers directly against an in-memory SQLite store (no network needed), which
keeps them fast and deterministic:
- Per-tool happy path + each declared error path (REQ-TEST-001, REQ-TEST-004).
- Full path publish→press→read (REQ-TEST-002).
- Seal dies: publish a decision, mutate the stored action's amount, `read_decision` → `broken`, and a key press
  → `SEAL_FIELD_CHANGED`, nothing recorded (REQ-TEST-003).
- Safety: channel isolation, size limit, rate limit, TTL expiry, main-channel write refused without token
  (REQ-TEST-005).

---

## Out of scope

- Authentication beyond the single main-channel token (no user accounts).
- The owner's Ed25519 layer (seal spec note) — the server uses HMAC seals only.
- Replaying the sandbox "company of agents" day — that is the separate `sandbox` spec; this app only provides the
  tools and store it drives.
