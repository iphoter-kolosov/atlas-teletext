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
