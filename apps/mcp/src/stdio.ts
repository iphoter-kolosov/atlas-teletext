/**
 * stdio.ts — local MCP server over stdio, for a judge's own Kiro.
 * Run with: node --experimental-sqlite --import tsx src/stdio.ts
 *
 * A dedicated local channel is used (the main token), so pages published from a
 * local Kiro are visible to a locally-run TV reading the same store file.
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { defaultConfig } from "./config.js";
import { type CallContext, createEngine } from "./engine.js";
import { buildMcpServer } from "./tools.js";

async function main(): Promise<void> {
  const config = defaultConfig(process.env);
  const dbPath = process.env["ATLAS_DB"] ?? "atlas.sqlite";
  const engine = createEngine(config, dbPath);

  const context = (): CallContext => ({
    token: config.mainChannelToken,
    sessionId: "local",
    now: Date.now(),
  });
  const server = buildMcpServer(engine, context);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write("atlas-teletext MCP server ready on stdio\n");
}

main().catch((err) => {
  process.stderr.write(`fatal: ${err instanceof Error ? err.stack : String(err)}\n`);
  process.exit(1);
});
