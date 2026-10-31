# Product: Atlas Teletext

## Problem
In 2026 one person can run a company staffed by AI agents. Every agent wants the human: "sign this payment", "approve this post",
"I finished the night shift". The human ends up chained to a phone of push notifications. Push is the wrong medium for a crew of agents.

Real audience: owners and operators who supervise AI agents (solo founders, small teams, on-call leads). Our own company is the first user —
we measured how many times agents interrupted the owner per week before and after (anonymised numbers only).

## Idea
Resurrect **teletext** (1974): a calm, pull-based medium. Agents do not notify — they **publish pages**. The human dials `100` when they have
a moment, reads the index, and decides with the coloured Fastext keys. Nothing chases them.

## Core mechanics (these, not the retro look, are the product)
1. **Attention budget.** Duplicate events merge into one page; decisions queue by deadline; an explicit urgency policy decides the only things
   allowed to break through (one interrupt per window, with a reason shown). Nothing is ever silently dropped.
2. **Sealed decisions.** A signature binds to the exact action: amount, recipient, version, expiry — hashed. If the agent changes anything after
   the human pressed the key, the seal breaks and the page shows it.
3. **Page contract for agents.** Agents publish through MCP; every page is validated against a schema and the Level 1 format. A bad page is
   rejected with a precise, machine-readable reason so the agent can fix it.
4. **Real format.** Pages are genuine Level 1 teletext (40 columns, 25 rows, spacing attributes, mosaics) and export to `.tti` (vbit2) — the
   same files could go on air on a real TV.

## Magazines (page map)
- `100` index · `101` waiting for your decision · `150` how the build is going (published by the Kiro hook)
- `2xx` money · `3xx` done overnight · `4xx` people and hiring · `5xx` shop · `8xx` system, subtitles `888`

## Principles
- Calm by default; the human pulls, agents never push except under the explicit urgency policy.
- The judge or a new user understands the screen in 5 seconds with a remote: numbers, four coloured keys, nothing else.
- Demo runs in an isolated sandbox with replayable events; no real customer data ever appears.
- Accessibility: keyboard, mouse and touch remote; high contrast is native to teletext; screen-reader text for every page.
