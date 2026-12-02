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
    server.ts       boots the one-port stand: /api + /mcp (streamable HTTP) + static TV; exports startStand()
    stdio.ts        boots the stdio MCP transport for a local Kiro
    tools.ts        registers the three MCP tools on an McpServer; input schemas
    engine.ts       publish_page / request_decision / read_decision / press / read-page as pure fns
    http.ts         GET /api/pages/:num, POST /api/decisions/:id, static serving (for apps/tv)
    contract.ts     validatePageInput(): schema + teletext checks → structured errors
    channels.ts     channel resolution, isolation, size/rate limits, TTL, main-channel token, showcase
    store.ts        SQLite access (node:sqlite DatabaseSync), one file, resettable
    config.ts       limits, TTLs, keys (demo key ≠ main key), token, secret enforcement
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
    e2e.http.test.ts                  real server + real SDK client over streamable HTTP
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
channels(id TEXT PRIMARY KEY, kind TEXT /* 'main' | 'anon' | 'showcase' */, createdAt INTEGER)
pages(channelId TEXT, num TEXT, subpage INTEGER, tti TEXT, expiry INTEGER,
      PRIMARY KEY(channelId, num, subpage))
actions(channelId TEXT, actionId TEXT, kind TEXT, amount INTEGER, currency TEXT,
        recipient TEXT, pageVersion INTEGER, expiry INTEGER, mac TEXT, keyId TEXT,
        state TEXT /* pending|decided|expired|broken */, chosenKey TEXT, decidedAt INTEGER, pageNum TEXT,
        PRIMARY KEY(channelId, actionId))
used_seals(channelId TEXT, actionId TEXT, usedAt INTEGER, PRIMARY KEY(channelId, actionId))
```

The `showcase` channel kind is new (REQ-SAFE-009). The existing columns carry the seed pages and the seed
decision; no migration is needed because the store is reset by deleting the file.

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
Input: the `SealableAction` fields plus `prompt` and `options` (≤ 4 coloured labels).
Flow: validate as an editor decision event → `seal(action, serverKey(channel), keyId)` → `@atlas/editor` lays
the decision onto its 1xx page → store action (`state=pending`) + page → return `{ num, sealCode }`.

### `read_decision`
Input: `{ actionId }`. Flow: load the action in the caller's channel (anon falls back to showcase) → compute
live state: unknown / decided / expired (`SEAL_EXPIRED`) / broken / pending. Never a bare boolean (REQ-MCP-005).

---

## `http.ts` — TV API + static

Channel binding on every request: a `Bearer` token → the owner's main channel; the `x-atlas-channel` header →
an anonymous sandbox channel by its visitor key; else the session cookie, then the showcase on read.

### `GET /api/pages/:num`
Resolve channel → sweep expired → read own channel's subpages; for an anonymous visitor, if empty, read the
showcase channel (REQ-SAFE-010) → concatenate `.tti` → `text/plain`. `404` when absent, so the TV's
`PageNotFoundError` path fires and it falls back to fixtures (REQ-HTTP-003).

### `GET /api/decisions/:num`
The TV asks this on every page change to learn whether the displayed page carries a decision. Lookup is the
visitor's own channel first, then the showcase for an anonymous visitor (`readDecisionMeta`).
- decision found → `200` `{ actionId, sealCode, state, chosenKey }`.
- `:num` is a page number (magazine `1`–`8`, two hex digits) but no decision is attached → **`204 No Content`**,
  empty body. This is the normal answer for most pages. It used to be `404`, and a browser logs every `404` of a
  `fetch` as a red console error, so a normal visit logged one per page change (REQ-LIVE-032). The answer does
  not depend on whether the page itself exists: the TV also shows fixture pages the server has never stored.
- `:num` is not a page number (`abc`, `1000`, `seed-pay`, a bad percent escape) → `404`, a malformed request.

The TV treats `204` as "no decision" and any `404` as a malformed request or a server without this route.

### `POST /api/decisions/:id`
Body `{ key }`. For a showcase decision the action is copied into the visitor's own channel on first touch
(REQ-SAFE-012), then `verify(...)` runs against the visitor's channel:
- ok → `markSealUsed` (atomic) + `recordDecision`, `200`.
- fail → `409` `SEAL_ALREADY_USED` / `410` `SEAL_EXPIRED` / `400` else, `{ reason }`; record nothing.
- `key === "tamper"` (REQ-SAFE-013) → change the amount on the visitor's copy, re-verify, return `400`
  `SEAL_FIELD_CHANGED`; records nothing and leaves other visitors' copies untouched.

### static
Any non-`/api`, non-`/mcp` GET is served from `../tv/dist`, with a path-traversal guard and an index.html
fallback, so one process runs the whole public stand.

---

## `channels.ts` — demo safety

- **Resolution:** a valid main-channel token → main; else an **anonymous channel** keyed by the visitor's
  channel key (`x-atlas-channel` / MCP `?channel=`), falling back to the session id. A main write without the
  token resolves to anon instead — no main write leaks (REQ-SAFE-006/014).
- **Showcase (REQ-SAFE-009):** one read-only channel `show` holds the seed pages. Anyone may read it; there is
  no API path that writes to it. Anonymous reads fall back to it (REQ-SAFE-010).
- **Isolation:** every store query is scoped by `channelId`; no cross-channel read path (REQ-SAFE-002).
- **Channel keys (REQ-SAFE-011):** 4–6 chars from the unambiguous alphabet `23456789ABCDEFGHJKMNPQRSTUVWXYZ`
  (no 0/O, 1/I/L). A key names one anonymous sandbox; it is **not a secret of value** — pages in that sandbox
  expire by TTL and are rate/size limited, and the key authorises nothing on the main channel. The TV issues one
  per visitor in `sessionStorage` and shows it ("Your channel: 4F2A") on page 100 and the remote panel.
- **Limits:** per-channel max pages/bytes/subpages + a token-bucket rate limit → `LIMIT_EXCEEDED`, never a crash
  (REQ-SAFE-003).
- **TTL:** anon pages carry `expiry = now + TTL`; a sweep (on read) deletes expired rows (REQ-SAFE-004).
- **Keys:** `config.ts` holds a demo seal key distinct from the main key; demo and showcase channels use the demo
  key, never the main key; there are no outbound calls anywhere (REQ-SAFE-007).

---

## `config.ts` — secrets (REQ-SAFE-008)

The main-channel token and the two seal-key seeds come from the environment: `ATLAS_MAIN_TOKEN`,
`ATLAS_MAIN_KEY`, `ATLAS_DEMO_KEY`. When `NODE_ENV=production`, `defaultConfig` throws `MissingSecretError`
naming any that are absent, so a public checkout cannot boot a real stand on a known token or key. Keys are
derived with `SHA-256(seed)` (a fixed 32 bytes) — replacing the earlier reversible byte-smear. Dev defaults
exist only outside production (tests and local runs).

---

## Transports (`server.ts`, `stdio.ts`)

One set of tool implementations (`buildMcpServer`), registered on:
- a `StdioServerTransport` for local Kiro (`stdio.ts`), bound to the main channel (a trusted local connection),
  and
- the SDK's `StreamableHTTPServerTransport` mounted at `/mcp` on the same HTTP server that serves `/api/...` and
  the static TV (`server.ts`).

### Per-session streamable HTTP (REQ-MCP-007)
The SDK's `StreamableHTTPServerTransport` is **not** a singleton. `server.ts` creates **one transport + one
`McpServer` per MCP session**:
- `sessionIdGenerator` is set (to `randomUUID`), so the SDK assigns a session id on `initialize` and the
  follow-up `notifications/initialized` POST carries `mcp-session-id`.
- Sessions are kept in a `Map<sessionId, {transport, server, lastSeen}>`, registered via
  `onsessioninitialized`, and removed on `onclose` / `onsessionclosed` (DELETE).
- An idle reaper closes sessions older than `mcpSessionIdleMs`; a new `initialize` over the cap
  (`maxMcpSessions`) is refused with a `503` error, never a crash.

The former single reused stateless transport made SDK 1.32 answer **HTTP 500** on the `notifications/initialized`
POST, so a real client could not connect — this is the defect the per-session design replaces.

### Channel binding comes only from the request (REQ-SAFE-014)
A new session reads its binding from the `initialize` request: a `Bearer` token → main; `?channel=KEY` → that
anonymous sandbox; neither → anonymous in a session-keyed channel. `server.ts` never injects the main-channel
token. The session's context closure carries `{ token, channelKey }` and a fresh `now()` per tool call.

`server.ts` exports `startStand(options)` returning `{ url, engine, close }` so the e2e test starts a real HTTP
server on a free port with a temp DB and tears it down; `main()` runs only when the module is executed directly.

---

## First-start seeding

On first start, if the showcase channel holds no pages, the stand seeds (into `show`, REQ-SAFE-009):
- **100** (index) and **101** (a demo "Sign payment EUR 12000" decision) built through `@atlas/editor`,
- **150** (build status) built directly through the `PageBuilder`, and
- **199** ("Connect your agent", REQ-MCP-008) — the public MCP URL + the Kiro config lines, every row < 40 cells,

and stores the sealed demo action (sealed with the **demo** key, so a visitor's copy verifies) so a key press on
101 verifies against a real seal. The stand never starts empty for an anonymous visitor.

---

## Test strategy

Contract tests run the engine functions/handlers directly against an in-memory SQLite store (no network needed),
as before. Added for the real-run defects:
- **`e2e.http.test.ts` (REQ-TEST-006):** `startStand` on a free port with a `:memory:` DB, driven by the real
  SDK client over streamable HTTP. Covers connect, list tools, `publish_page`, the two fixing-message error
  paths, `request_decision`/`read_decision`, cross-visitor isolation, `?channel=X` binding, anonymous-vs-main
  write, showcase readability, per-visitor press isolation, the tamper (changed amount kills the seal), and
  one-time seal use.
- **`decisions-get.http.test.ts`:** `GET /api/decisions/:num` answers `200` with a decision, `204` without one,
  `404` for a malformed number.

---

## Out of scope

- Authentication beyond the single main-channel token (no user accounts).
- The owner's **Ed25519** layer (seal spec note) — the server uses **HMAC seals only**; Ed25519 is a later
  spec that will wrap a seal.
- Replaying the sandbox "company of agents" day — that is the separate `sandbox` spec.
