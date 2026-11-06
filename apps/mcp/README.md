# @atlas/mcp — the Atlas Teletext stand

The one app that writes pages and records decisions. It serves:

- an **MCP server** (tools `publish_page`, `request_decision`, `read_decision`) over **stdio** and
  **streamable HTTP**, and
- an **HTTP API** for the TV (`GET /api/pages/:num`, `POST /api/decisions/:id`),

backed by a single `node:sqlite` file. On first start it seeds pages **100**, **101**, **150** so the stand is
never empty.

> Storage note: this uses the Node 22 built-in `node:sqlite` module, so the scripts run Node with
> `--experimental-sqlite`. No native build (no `better-sqlite3`).

## Run the public stand (one port)

```
pnpm --filter @atlas/tv build        # produce apps/tv/dist
pnpm --filter @atlas/mcp start       # serves on PORT (default 8798)
```

Then open `http://localhost:8798/` for the TV; the MCP streamable-HTTP endpoint is at
`http://localhost:8798/mcp`.

## Connect your Kiro in one minute (stdio)

1. From a clean checkout: `pnpm install`.
2. Add this to your Kiro MCP config (`.kiro/settings/mcp.json`):

```json
{
  "mcpServers": {
    "atlas-teletext": {
      "command": "node",
      "args": ["--experimental-sqlite", "--import", "tsx", "apps/mcp/src/stdio.ts"],
      "disabled": false
    }
  }
}
```

3. Reconnect the server in Kiro's MCP panel, then call `publish_page`:

```json
{
  "num": "200",
  "rows": [
    { "row": 0, "cells": [{ "attr": "alphaGreen" }, "200  MONEY"] },
    { "row": 2, "cells": [{ "attr": "alphaCyan" }, "Invoice 4471 paid"] }
  ]
}
```

A success returns `{ "ok": true, "num": "200", "subpages": 1 }`. A bad page returns a structured error you can
fix and retry once — e.g. a 45-cell row returns `{ "code": "ROW_OVERFLOW", "row": 0, "over": 5 }`, and a non-G0
character returns `{ "code": "CHAR_NOT_G0", "row", "col", "char" }`.

## Tools

- `publish_page` — `{ num, rows, subpage?, fastextLinks?, cycleTime? }` → `{ num, subpages }`. A row is a list
  of cell ops: a plain G0 string, or `{ "attr": "alphaRed" | "mosaicCyan" | "doubleHeight" | … }`.
- `request_decision` — the `SealableAction` fields plus `prompt` and ≤ 4 coloured `options` → `{ num, sealCode }`.
- `read_decision` — `{ actionId }` → `{ state: "unknown" | "pending" | "decided" | "expired" | "broken", … }`.

## Reset

Delete the SQLite file (default `atlas.sqlite`, or `$ATLAS_DB`) and restart.

## Safety (public demo)

Anonymous visitors get an isolated channel (size + rate + TTL limited). Writes to the owner's main channel need
the `$ATLAS_MAIN_TOKEN` (sent as `Authorization: Bearer <token>`). The demo seal key is distinct from the main
key, and the app makes no outbound network calls.
