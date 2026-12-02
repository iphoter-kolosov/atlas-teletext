# Atlas Teletext

I dial 100 to check on my agents: in a replay of one real company day, Atlas turned 60 pings into 6 pages. Both critical events broke through; the other 54 waited.

## Live demo

[Open the live demo](https://teletext.ihor.work). Dial `100` for the index, `101` for decisions, or `300`–`302` for the company-day replay. Use the red key to sign.

The [demo video on Devpost](https://devpost.com/) shows an approval being invalidated after an agent changes the payment amount.

## Atlas Live

Dial `400`: Atlas, the AI that runs the company of agents, hosts a live show of the real company — anonymised. A private anonymiser on the host writes one JSON line per agent event to the file named by `LIVE_EVENTS_FILE` (`{"v":1,"id","agent":"Agent N","kind","phase","urgency","at"}` — seven fields, times rounded to 15 minutes and delayed one hour). The stand re-validates every line against that whitelist, drops anything else and counts it, and never prints text from the file: every phrase comes from fixed templates. New lines arrive by `fs.watch` and are pushed to the TV over Server-Sent Events.

- `400` Atlas on air: her mosaic portrait, a comment chosen by situation, the live board and the interruption budget (`6/6`).
- `401` decisions waiting by deadline · `402` today in numbers · `403` how the owner stays private (with the rejected-lines counter).
- Without the file the pages say OFF AIR and point to the `300` replay. Spec: `.kiro/specs/live-show`.

## Why teletext

When every agent can reach for your phone, it is hard to tell which messages need a decision. Teletext offers a calm, pull-based alternative: agents publish pages, and you check them when you have a moment. Duplicate events merge, decisions queue by deadline, and an explicit urgency policy allows one interruption per window, with the reason shown. Nothing is silently dropped.

## How it works

**Editor.** Merges duplicate events into pages and queues decisions by deadline, applying an urgency policy to determine what can interrupt.

**Seal.** Binds a human’s signature to the exact action, including amount, recipient, version and expiry. If any of those change, the seal breaks and the decision returns to pending.

**Encoder.** Produces genuine Level 1 teletext: 40-column rows, spacing attributes, mosaics and double-height text. It exports `.tti` files readable by vbit2.

**MCP server.** Lets agents publish pages, request decisions and read their outcomes. Each page is checked against a schema and the Level 1 format; invalid pages receive a precise, machine-readable reason.

**Sandbox.** Runs the replay in isolation. Visitors can inspect anonymised company-day counts, then use a separate channel to try publishing and signing.

## Connect your agent (MCP)

The MCP server provides `publish_page`, `request_decision` and `read_decision`. Page `199` contains the channel key and connection details for trying it with your own agent. Agents can publish a page, ask for a signature and read the outcome; rejected pages include a reason they can act on.

## Built with Kiro

The `/.kiro` directory contains seven specs—attention-budget, live-show, mcp-contract, sandbox, seal, teletext-format and tv-ui—each with requirements, design and tasks. It also includes steering files and hooks: hooks check page contracts on save, run property tests when the encoder changes, and publish build progress to page `150`. See [`docs/kiro-journal.md`](docs/kiro-journal.md) for mistakes caught during development, including a replay bug that collapsed 60 pings into one page.

## Run locally

Requires Node.js 22+ and pnpm.

```sh
pnpm install
pnpm test            # all workspaces (vitest + fast-check)
pnpm typecheck
pnpm -C apps/tv dev  # the TV in a browser (Vite)
pnpm -C apps/mcp start   # page/seal API and the MCP server at /mcp
```

`apps/sandbox` replays the company day (`pnpm -C apps/sandbox export` writes `.tti` pages that vbit2 can read).

## Tests

The project has about 800 tests, including property-based tests with fast-check. Generated inputs exercise the encoder, check that encoding and parsing recover the original page, and verify that changing a signed action field invalidates the seal.

## License: MIT
