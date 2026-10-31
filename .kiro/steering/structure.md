# Structure

```
packages/teletext   Level 1 page model, encoder/decoder, .tti export   (pure, no I/O)
packages/editor     attention budget: merge, queue by deadline, urgency policy, magazine layout (pure)
packages/seal       canonical action hash, sign, verify, break detection (pure)
apps/mcp            MCP server: page contract validation, tools for agents
apps/tv             the TV: screen, remote, Fastext, channel-change noise, phone remote
apps/sandbox        replayable "company of agents" day; seeds the demo
docs/               kiro-journal.md (where Kiro got it wrong and how we fixed it), architecture notes
.kiro/specs         one spec per part: teletext-format, attention-budget, seal, mcp-contract, tv-ui, sandbox
.kiro/hooks         page-contract check on save, property tests on encoder change, build status → page 150
```

- Pure packages never import from apps. Apps depend on packages only through their public `index.ts`.
- Every package has property tests next to the code: `*.prop.test.ts`.
