# Tech

- Language: **TypeScript** (strict), Node 22 LTS, ESM. Package manager **pnpm** workspaces.
- Tests: **vitest** + **fast-check** (property-based tests are the primary proof for format, attention budget and seals).
- Web: Vite, no UI framework for the TV screen — the screen is a 40×25 cell grid rendered to `<canvas>` with a DOM text mirror for screen readers.
- MCP: `@modelcontextprotocol/sdk` (stdio + streamable HTTP). Tools: `publish_page`, `request_decision`, `read_decision`, `list_pages`.
- Storage: SQLite via the **built-in `node:sqlite` module** (`DatabaseSync`, Node 22), one file, easy to reset.
  **Not** `better-sqlite3` — that is a native addon whose build fails on some hosts (architect's decision,
  2026-11-06). Run the stand with `node --experimental-sqlite`. Tests use `:memory:`.
- Seal: SHA-256 over a canonical JSON of the action (sorted keys, no whitespace), then **HMAC-SHA-256 with the
  server key** (`packages/seal`, `node:crypto`). The owner's **Ed25519** signature is a separate, higher layer
  that wraps a seal and is **out of scope for now** — a later spec. Do not confuse the two key systems.
- Lint/format: biome. No `any`. No silent fallbacks: errors are explicit and carry a reason code.
- Teletext rules come from `teletext-spec.md`. Never invent control codes or file-format fields; if a fact is missing there, check
  ETSI EN 300 706 and add it to `teletext-spec.md` with the section number before using it.
