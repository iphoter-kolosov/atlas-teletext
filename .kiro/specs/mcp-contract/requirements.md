# Requirements: mcp-contract

App: `apps/mcp` — the MCP server and TV-facing HTTP API. It is the boundary where agents publish pages and
where the TV reads them and records decisions.

Stack (from `.kiro/steering/tech.md`): the official MCP TypeScript SDK (npm `@modelcontextprotocol/sdk`),
served over **stdio** (so a judge's own Kiro can connect) and over **streamable HTTP** (for the public demo).
Pages are validated against a schema **and** against the Level 1 format via `@atlas/teletext`. Decisions are
bound with `@atlas/seal`. Events are shaped and laid out by `@atlas/editor` (attention-budget). Storage is a
single local file — no external services.

This app depends on the pure packages through their public `index.ts` only (per `structure.md`).

---

## 1. MCP tools

### REQ-MCP-001
THE SYSTEM SHALL expose an MCP server with the tools `publish_page`, `request_decision`, and `read_decision`,
each with a declared input schema and a declared output shape.

### REQ-MCP-002
THE SYSTEM SHALL serve the MCP tools over **stdio** for a locally-connected Kiro, and over **streamable HTTP**
for the public demo, from the same tool implementations (one definition, two transports).

### REQ-MCP-003
WHEN `publish_page` is called, THE SYSTEM SHALL accept a page description (page number, rows as text/attribute
instructions or a pre-built page payload, optional Fastext links, optional decision binding), validate it
(section 3), and on success store it and return the stored page number, subpage count, and the short seal code
if a decision was bound.

### REQ-MCP-004
WHEN `request_decision` is called, THE SYSTEM SHALL accept a decision action (the `SealableAction` fields from
the seal spec plus the coloured option labels), seal it with the server key, lay it out onto its 1xx page via
`@atlas/editor`, store it, and return the page number and short seal code.

### REQ-MCP-005
WHEN `read_decision` is called with an `actionId`, THE SYSTEM SHALL return the current decision state: pending,
decided (with the chosen colour key and the time), expired, or seal-broken — never a bare boolean.

### REQ-MCP-006
A judge SHALL be able to connect their own Kiro to the stdio server and call `publish_page` within one minute
using only the README and the declared schema (acceptance: the README "connect in one minute" steps work from a
clean checkout).

---

## 2. HTTP API for the TV

### REQ-HTTP-001
THE SYSTEM SHALL serve `GET /api/pages/:num` returning the stored page as `.tti` text (the same contract
`apps/tv/src/api/page-api.ts` already consumes), or `404` when the page is not stored.

### REQ-HTTP-002
THE SYSTEM SHALL serve `POST /api/decisions/:id` for a colour-key press, with body
`{ key: "red"|"green"|"yellow"|"cyan" }`. THE SYSTEM SHALL re-run the seal check against the stored action; on a
valid, unexpired, unused seal it SHALL record the decision and return `200` with the decision state; on a broken
or expired or already-used seal it SHALL return a `4xx` with the `SealReason`.

### REQ-HTTP-003
THE SYSTEM SHALL keep `apps/tv` working **without** the server: when the server is absent, the TV falls back to
its fixtures (the existing Vite fixture plug-in). Running the server does not change the TV's fixture behaviour
for pages that are not yet published.

### REQ-HTTP-004
THE SYSTEM SHALL map the TV's existing `POST /api/keys` decision-key stub to `POST /api/decisions/:id` so the TV
can move from stub to real seal check by changing only `apps/tv/src/api/keys-api.ts`.

---

## 3. Page contract and self-correcting errors

### REQ-CON-001
WHEN a page is submitted, THE SYSTEM SHALL validate the input against a schema (field presence and types) before
any teletext construction, rejecting with a machine-readable code and the offending field path.

### REQ-CON-002
WHEN a page is constructed, THE SYSTEM SHALL build it through `@atlas/teletext`'s `PageBuilder`; IF a row would
exceed 40 cells, THE SYSTEM SHALL reject the page with an error naming the **row index** and **how many cells
over** it is (e.g. `ROW_OVERFLOW row=7 over=5`).

### REQ-CON-003
WHEN a page contains a character outside the Level 1 G0 set used by the TV, THE SYSTEM SHALL reject the page
naming the **row index**, the **column**, and the **offending character** so the agent can replace it.

### REQ-CON-004
WHEN a page address, magazine, or Fastext link is invalid, THE SYSTEM SHALL return the specific teletext reason
code (`INVALID_MAGAZINE`, `INVALID_PAGE`, `FASTEXT_LINK_INVALID`, …) from `@atlas/teletext`, unchanged, so the
agent sees the same vocabulary the library uses.

### REQ-CON-005
Every validation error SHALL contain enough detail for an agent to fix the page and succeed on **one** retry:
which row, how many cells over, which character, which field. Errors are structured JSON, not prose.

---

## 4. Public-demo safety (sandbox)

### REQ-SAFE-001
THE SYSTEM SHALL treat the public HTTP/streamable-HTTP surface as a **sandbox**: it moves no real money, calls
no real external system, and contains no real customer data. Decisions are recorded in the local store only.

### REQ-SAFE-002
WHEN an anonymous visitor connects over the public transport, THE SYSTEM SHALL give them their **own isolated
channel** (namespace); pages and decisions in one visitor's channel SHALL NOT be visible in another's, nor in
the owner's main channel.

### REQ-SAFE-003
THE SYSTEM SHALL enforce per-channel **size limits** (max pages, max page size, max subpages) and **rate limits**
(requests per minute per channel); over-limit requests are rejected with a clear code, never by crashing.

### REQ-SAFE-004
THE SYSTEM SHALL **expire** published pages in anonymous channels after a configured TTL and reclaim their
storage.

### REQ-SAFE-005
THE SYSTEM SHALL accept only **G0 characters** in demo-channel page text; any other character is rejected per
REQ-CON-003.

### REQ-SAFE-006
WHEN a write targets the **main channel** (the owner's real pages), THE SYSTEM SHALL require a valid token;
requests without the token may read nothing of the main channel and may only write to an anonymous channel.

### REQ-SAFE-007
THE SYSTEM SHALL ensure nothing from a demo channel can reach any real system: there are no outbound calls, and
the seal server key for demo channels is distinct from any production key.

---

## 5. Storage

### REQ-STO-001
THE SYSTEM SHALL use a single local file for storage (SQLite or JSON — chosen and justified in design.md), with
no external service. The store SHALL be resettable by deleting the file.

### REQ-STO-002
THE SYSTEM SHALL persist: published pages (per channel, with TTL), decision actions and their sealed state, and
the per-action used-set for one-time seal verification.

---

## 6. Tests

### REQ-TEST-001
Contract tests SHALL cover each tool (`publish_page`, `request_decision`, `read_decision`): a valid call
succeeds with the declared output; each declared error path returns its specific code and detail.

### REQ-TEST-002
A contract test SHALL cover the full path: **publish a decision page → press a colour key → read the decision**
and observe the decision recorded.

### REQ-TEST-003
A contract test SHALL cover: **publish a decision, change the action's amount, re-verify → the seal dies** and
`read_decision` reports seal-broken; a key press on the stale seal returns the `SealReason` and records nothing.

### REQ-TEST-004
Contract tests SHALL cover the error-detail requirements: a 45-cell row returns `ROW_OVERFLOW row=n over=5`; a
non-G0 character returns row/column/character; a bad magazine returns the teletext reason code.

### REQ-TEST-005
Safety tests SHALL cover: anonymous channel isolation, a size-limit rejection, a rate-limit rejection, page
expiry, and that a main-channel write without a token is refused.

---

## 7. Real-run hardening (added 2026-11-06 after the architect connected a real client)

The unit and contract suite was green, but starting the real server and connecting a real SDK client over
streamable HTTP surfaced four defects the in-process tests could not see. These requirements close them.

### REQ-SAFE-008 — No default secrets in a real run
THE SYSTEM SHALL read the main-channel token and the two seal-key seeds from the environment
(`ATLAS_MAIN_TOKEN`, `ATLAS_MAIN_KEY`, `ATLAS_DEMO_KEY`). WHEN `NODE_ENV=production`, THE SYSTEM SHALL refuse to
start — with a clear error naming the missing variable(s) — if any of the three is absent. Seal keys SHALL be
derived with SHA-256 of the secret (not a reversible byte smear). Dev defaults exist ONLY for tests and local
runs. (The repository will be public; a known token or key must never ship.)

### REQ-SAFE-009 — Read-only showcase channel
THE SYSTEM SHALL hold the seed pages (100, 101, 150, 199) in a single read-only `showcase` channel. Anyone MAY
read the showcase; nobody MAY write to it through the API. This replaces seeding into the owner's main channel,
which anonymous callers may not read (REQ-SAFE-006), so a public visitor with no token sees the stand's content.

### REQ-SAFE-010 — Anonymous page lookup order
WHEN an anonymous visitor reads a page or a decision, THE SYSTEM SHALL look in the visitor's own channel first,
then fall back to the `showcase` channel. The owner's main channel is never part of an anonymous read path.

### REQ-SAFE-011 — Per-visitor channel key
Each TV visitor SHALL be issued a channel key: random, 4 to 6 characters from an unambiguous alphabet (no
0/O, 1/I/L), kept in `sessionStorage`, sent on every API call as the header `x-atlas-channel`, and shown to the
visitor as "Your channel: 4F2A" on page 100 and in the remote panel. A judge connecting their agent to
`…/mcp?channel=4F2A` binds that MCP session to the same anonymous channel, so pages the agent publishes appear
on the TV the judge is watching. Channel keys are NOT secrets of value: they grant access only to that one
anonymous sandbox, whose pages expire by TTL and are subject to the size/rate limits; they authorise nothing on
the main channel.

### REQ-SAFE-012 — Showcase decisions are decided on a private copy
WHEN a visitor presses a colour key on a showcase decision, THE SYSTEM SHALL NOT change shared showcase state.
The first press SHALL copy the action and its seal into the visitor's own channel and decide there, so visitors
never see each other's result and a second visitor still sees the showcase decision undecided.

### REQ-SAFE-013 — Tamper demo on the copy
THE SYSTEM SHALL provide a demo press (key `tamper`) that changes the amount on the visitor's own copy of a
decision and re-verifies, so the old seal dies with `SEAL_FIELD_CHANGED` and the visitor sees the seal break.
The tamper acts only on the visitor's copy; other visitors are unaffected.

### REQ-MCP-007 — One transport + one server per MCP session
THE SYSTEM SHALL create one `StreamableHTTPServerTransport` and one `McpServer` per MCP session (not one reused
stateless transport, which SDK 1.32 rejects with HTTP 500 on the `notifications/initialized` POST).
`sessionIdGenerator` SHALL be set; sessions SHALL be kept in a map keyed by the generated session id, removed on
close/DELETE, reaped after an idle timeout, and capped at a configured maximum (over the cap → a clear error,
never a crash).

### REQ-MCP-008 — "Connect your agent" page (199)
THE SYSTEM SHALL publish a page 199 "Connect your agent" that shows the public MCP address and the config lines
a judge pastes into their own Kiro, as a real Level 1 page with every row under 40 cells.

### REQ-SAFE-014 — The MCP channel comes only from the request
THE SYSTEM SHALL derive the MCP call's channel ONLY from the request: a `Bearer` token selects the owner's main
channel; a `?channel=KEY` query binds to that anonymous sandbox; with neither, the caller is anonymous in their
own channel. THE SYSTEM SHALL NEVER inject the main-channel token for anonymous callers (the former `/mcp`
default, which let every visitor write the owner's channel — breaking REQ-SAFE-002/006).

---

## 8. End-to-end test

### REQ-TEST-006
An end-to-end test (`test/e2e.http.test.ts`) SHALL start the real HTTP server on a free port with a temp
database and drive it with the real SDK client over streamable HTTP. It SHALL cover: connect; list tools;
`publish_page`; a row over 40 cells and a non-G0 character each return the fixing message; `request_decision`;
`read_decision`; another visitor cannot read or press a private decision; a page published with `?channel=X` is
readable with header `x-atlas-channel: X` and not with another key; an anonymous write to main is refused; with
the Bearer token a main write works; showcase pages are readable by anyone; a press on a showcase decision is
isolated per visitor; a changed amount kills the seal; a seal is used once.

---

## 9. A broken seal must be visible (added 2026-11-13, found recording the submission video)

Defect: an agent re-called `request_decision` for a signed `actionId` with a changed amount. The page showed the
new amount, a new seal code, no SIGNED, and the decision was pending again. Correct, but the viewer could not tell
that a signed action had been changed under them. "Changed" means the new seal differs from the stored one, i.e.
any bound field (actionId, kind, amount, currency, recipient, pageVersion, expiry) differs.

### REQ-BRK-001 — Remember the previous seal
WHEN `request_decision` is called for an `actionId` that already has a stored action, AND the new seal differs
from the stored seal, AND the stored action was `decided`,
THE SYSTEM SHALL record the previous short seal code (6 hex, as returned by `request_decision` / shown on the
page) in the decision state as `brokenSeal`, reset the action to `pending`, and clear its one-time-use mark so
the new version can be decided.

### REQ-BRK-002 — Carry it until the new version is decided
WHEN the stored action is `pending` and already has a `brokenSeal`, AND `request_decision` is called again with
yet another changed version, THE SYSTEM SHALL keep the original `brokenSeal` (the last seal the human actually
signed). A pending, never-signed version that is replaced records nothing new.

### REQ-BRK-003 — `read_decision`
WHILE a `brokenSeal` is recorded and the action is `pending`,
`read_decision` SHALL return `{ state: "pending", brokenSeal: "<old code>" }`. Without one it returns
`{ state: "pending" }` exactly as before. Other states are unchanged.

### REQ-BRK-004 — The decision page shows it
WHILE a `brokenSeal` is recorded, THE decision page SHALL carry on row 23 (the row under the seal row 22) the
text `SEAL BROKEN - was <old code>`, in red, flashing: cell 0 = alpha red (0x01), cell 1 = flash (0x08),
text from cell 2. Both are Set-After spacing attributes (teletext-spec.md), so the text from cell 2 on is red
and flashing.

### REQ-BRK-005 — Cleared by sign or skip
WHEN the new version is decided with any colour key (sign or skip), THE SYSTEM SHALL clear `brokenSeal` and
rewrite the stored page without the `SEAL BROKEN` row. Only a row that is the broken-seal row is cleared;
any other content on row 23 is left alone.

### REQ-BRK-006 — Identical re-request is not a change
WHEN `request_decision` is called with fields identical to the stored action (same seal),
THE SYSTEM SHALL NOT record a `brokenSeal`, SHALL leave a decided action decided, and SHALL leave any existing
`brokenSeal` as it is (the page is re-stored with the row if one is recorded).

### REQ-BRK-007 — Storage
THE SYSTEM SHALL persist `brokenSeal` in the `actions` table (nullable). An existing database file without the
column SHALL be migrated on open (`ALTER TABLE … ADD COLUMN`), never silently ignored.

### REQ-TEST-007 (T-BRK)
Contract tests SHALL cover: sign → change amount → `read_decision` gives `brokenSeal` equal to the old seal and
the stored page row 23 contains `SEAL BROKEN - was <old>` with red + flash; the same for a changed recipient;
an identical re-request gives no `brokenSeal` and keeps a decided action decided; a second change before
signing keeps the original `brokenSeal`; signing or skipping the new version clears the state and the row;
a changed version can be decided after the old one was signed (the used mark does not block it).
