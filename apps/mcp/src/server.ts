/**
 * server.ts — the public stand: one process, one port (env PORT, default 8798).
 *
 *   /api/pages/:num, /api/decisions/:id   → TV HTTP API (http.ts)
 *   /mcp                                  → streamable-HTTP MCP transport
 *   /<anything else>                      → the built TV from ../tv/dist (static)
 *
 * Seeds the demo store at first start with pages 100, 101 and 150 so the stand
 * never starts empty. Run with: node --experimental-sqlite --import tsx src/server.ts
 */

import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { defaultConfig } from "./config.js";
import {
  type CallContext,
  createEngine,
  demoSeedPages,
  seedAction,
  seedPages,
} from "./engine.js";
import { createApiHandler } from "./http.js";
import { buildMcpServer } from "./tools.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  const config = defaultConfig(process.env);
  const dbPath = process.env["ATLAS_DB"] ?? "atlas.sqlite";
  const engine = createEngine(config, dbPath);

  // Seed the stand once with 100, 101, 150 if the store is empty.
  const now = Date.now();
  const channelId = "main";
  engine.store.ensureChannel(channelId, "main", now);
  if (engine.store.countPages(channelId) === 0) {
    const { pages, action, seal, pageNum } = demoSeedPages(now, config.mainKey, config.mainKeyId);
    seedPages(engine, pages, now);
    seedAction(engine, action, seal, now, pageNum);
  }

  const staticDir = resolve(__dirname, "../../tv/dist");
  const apiHandler = createApiHandler({ engine, staticDir });

  // One streamable-HTTP MCP transport in stateless mode; a main-channel context so
  // a judge's HTTP MCP client publishes to the same channel the TV reads.
  const mcpContext = (): CallContext => ({
    token: config.mainChannelToken,
    sessionId: "http-mcp",
    now: Date.now(),
  });
  const mcpServer = buildMcpServer(engine, mcpContext);
  const mcpTransport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  await mcpServer.connect(mcpTransport);

  const server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname === "/mcp") {
        await mcpTransport.handleRequest(req, res);
        return;
      }
      const handled = await apiHandler(req, res);
      if (!handled && !res.headersSent) {
        res.writeHead(404, { "content-type": "text/plain" });
        res.end("not found");
      }
    })();
  });

  const port = Number(process.env["PORT"] ?? 8798);
  server.listen(port, process.env["HOST"] ?? "127.0.0.1", () => {
    process.stdout.write(`atlas-teletext stand listening on http://localhost:${port}\n`);
    process.stdout.write(`  TV:  http://localhost:${port}/\n`);
    process.stdout.write(`  MCP: http://localhost:${port}/mcp (streamable HTTP)\n`);
  });
}

main().catch((err) => {
  process.stderr.write(`fatal: ${err instanceof Error ? err.stack : String(err)}\n`);
  process.exit(1);
});
