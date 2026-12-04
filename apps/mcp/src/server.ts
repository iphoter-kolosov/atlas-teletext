/**
 * server.ts — the public stand: one process, one port (env PORT, default 8798).
 *
 *   /api/pages/:num, /api/decisions/:id   → TV HTTP API (http.ts)
 *   /api/live, /api/live/stream           → Atlas Live status (JSON, SSE)
 *   /mcp                                  → streamable-HTTP MCP transport
 *   /<anything else>                      → the built TV from ../tv/dist (static)
 *
 * Seeds the SHOWCASE channel at first start with pages 100, 101, 150 and 199, so
 * any anonymous visitor (no token) sees them through the read-only showcase
 * fallback. Then starts the Atlas Live feed (env LIVE_EVENTS_FILE), which keeps
 * pages 400–403 and the index 100 current. Run with:
 * node --experimental-sqlite --import tsx src/server.ts
 *
 * MCP transport (REQ-MCP-007): the SDK's StreamableHTTPServerTransport is NOT a
 * singleton. One transport + one McpServer are created PER MCP SESSION, keyed by
 * the session id the SDK generates on `initialize`. Sessions are kept in a map,
 * removed on close or DELETE, reaped after an idle timeout, and capped. A single
 * reused stateless transport makes SDK 1.32 answer 500 on the follow-up
 * `notifications/initialized` POST, which was the bug this replaces.
 *
 * Channel binding (REQ-SAFE-006): the MCP channel comes ONLY from the request —
 * a `Bearer` token selects the owner's main channel, a `?channel=KEY` query binds
 * to that anonymous sandbox, and neither leaves the caller anonymous in their own
 * session-keyed channel. The server never injects the main-channel token.
 */

import { randomUUID } from "node:crypto";
import { type Server, createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { buildSandboxPages } from "@atlas/sandbox";
import { type Config, defaultConfig } from "./config.js";
import {
  type CallContext,
  type Engine,
  createEngine,
  demoSeedPages,
  seedAction,
  seedPages,
} from "./engine.js";
import { createApiHandler } from "./http.js";
import { LiveFeed } from "./live/feed.js";
import { enginePageSink } from "./live/pages.js";
import { buildMcpServer } from "./tools.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

interface McpSession {
  readonly transport: StreamableHTTPServerTransport;
  readonly server: McpServer;
  lastSeen: number;
}

/** The token + channel key an MCP session is bound to, read from its first request. */
interface SessionBinding {
  readonly token?: string;
  readonly channelKey?: string;
}

function bearerFrom(req: IncomingMessage): string | undefined {
  const auth = req.headers.authorization;
  if (auth?.startsWith("Bearer ")) return auth.slice(7);
  return undefined;
}

function channelFromQuery(url: URL): string | undefined {
  const c = url.searchParams.get("channel");
  return c && c.length > 0 ? c : undefined;
}

/** Seed the showcase channel once if it is empty. */
export function seedOnce(engine: Engine): void {
  const now = Date.now();
  const show = engine.channels.showcase(now);
  if (engine.store.countPages(show.id) > 0) {
    // Sandbox pages 300-302 are pure functions of the fixtures, so rebuild them on every boot:
    // a fix to their layout must reach a database seeded by an older build.
    seedPages(engine, buildSandboxPages(), now);
    return;
  }
  const { pages, action, seal, pageNum } = demoSeedPages(
    now,
    engine.config.demoKey,
    engine.config.demoKeyId
  );
  seedPages(engine, pages, now);
  seedAction(engine, action, seal, now, pageNum);
}

export interface Stand {
  /** The base URL the stand is listening on, e.g. http://127.0.0.1:52345. */
  readonly url: string;
  readonly engine: Engine;
  /** The Atlas Live feed (off air when LIVE_EVENTS_FILE is unset). */
  readonly live: LiveFeed;
  /** Stop the stand: close the live feed, all MCP sessions, the HTTP server, and the store. */
  close(): Promise<void>;
}

export interface StartOptions {
  readonly config?: Config;
  readonly dbPath?: string;
  readonly port?: number;
  readonly host?: string;
  /** Serve the built TV from ../tv/dist when true (default false for tests). */
  readonly serveStatic?: boolean;
}

/**
 * Boot the stand on a (possibly ephemeral) port and return a handle. Factored out
 * of `main()` so the e2e test can start a real HTTP server on a free port with a
 * temp database and drive it with the real SDK client.
 */
export async function startStand(options: StartOptions = {}): Promise<Stand> {
  const config = options.config ?? defaultConfig(process.env);
  const engine = createEngine(config, options.dbPath ?? ":memory:");
  seedOnce(engine);

  // Atlas Live: after seeding, so its pages 100 and 400–403 replace the seed index.
  const live = new LiveFeed({ file: config.liveEventsFile, sink: enginePageSink(engine) });
  live.start();

  const staticDir = options.serveStatic ? resolve(__dirname, "../../tv/dist") : null;
  const apiHandler = createApiHandler({ engine, staticDir, live });

  // One transport + one server per MCP session (REQ-MCP-007).
  const sessions = new Map<string, McpSession>();

  function reapIdle(): void {
    const cutoff = Date.now() - config.mcpSessionIdleMs;
    for (const [id, session] of sessions) {
      if (session.lastSeen < cutoff) {
        sessions.delete(id);
        void session.transport.close();
      }
    }
  }
  const reaper = setInterval(reapIdle, Math.max(1000, Math.floor(config.mcpSessionIdleMs / 2)));
  reaper.unref?.();

  async function createSession(binding: SessionBinding): Promise<McpSession> {
    // The context is fixed to this session's binding; now() is fresh per call.
    const contextFor = (): CallContext => ({
      token: binding.token,
      channelKey: binding.channelKey,
      sessionId: "http-mcp",
      now: Date.now(),
    });
    const server = buildMcpServer(engine, contextFor);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (sid) => {
        sessions.set(sid, { transport, server, lastSeen: Date.now() });
      },
      onsessionclosed: (sid) => {
        sessions.delete(sid);
      },
    });
    transport.onclose = () => {
      const sid = transport.sessionId;
      if (sid) sessions.delete(sid);
    };
    await server.connect(transport);
    return { transport, server, lastSeen: Date.now() };
  }

  async function handleMcp(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const sid = req.headers["mcp-session-id"];
    const sessionId = Array.isArray(sid) ? sid[0] : sid;

    // Existing session → route to its transport.
    if (sessionId) {
      const session = sessions.get(sessionId);
      if (session) {
        session.lastSeen = Date.now();
        await session.transport.handleRequest(req, res);
        return;
      }
      // A request naming a session id we do not know (expired/unknown).
      res.writeHead(404, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32001, message: "unknown or expired MCP session" },
          id: null,
        })
      );
      return;
    }

    // No session id → this must be an `initialize`. Enforce the session cap.
    if (sessions.size >= config.maxMcpSessions) {
      reapIdle();
      if (sessions.size >= config.maxMcpSessions) {
        res.writeHead(503, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            error: { code: -32000, message: "too many open MCP sessions" },
            id: null,
          })
        );
        return;
      }
    }

    const binding: SessionBinding = {
      token: bearerFrom(req),
      channelKey: channelFromQuery(url),
    };
    const session = await createSession(binding);
    // The transport registers itself in `sessions` via onsessioninitialized once
    // it assigns the id while handling this initialize request.
    await session.transport.handleRequest(req, res);
  }

  const httpServer = createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? "/", "http://localhost");
        if (url.pathname === "/mcp") {
          await handleMcp(req, res, url);
          return;
        }
        const handled = await apiHandler(req, res);
        if (!handled && !res.headersSent) {
          res.writeHead(404, { "content-type": "text/plain" });
          res.end("not found");
        }
      } catch (err) {
        if (!res.headersSent) {
          res.writeHead(500, { "content-type": "text/plain" });
          res.end(`internal error: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    })();
  });

  const port = options.port ?? Number(process.env.PORT ?? 8798);
  const host = options.host ?? process.env.HOST ?? "127.0.0.1";
  await new Promise<void>((r) => httpServer.listen(port, host, r));

  const addr = httpServer.address();
  const boundPort = addr && typeof addr === "object" ? addr.port : port;
  const url = `http://${host}:${boundPort}`;

  const close = async (): Promise<void> => {
    clearInterval(reaper);
    // First: stops the file watchers and the timer, and ends every SSE stream,
    // so httpServer.close() below never waits on an open event stream.
    live.close();
    for (const [id, session] of sessions) {
      sessions.delete(id);
      await session.transport.close();
    }
    await new Promise<void>((r, reject) => {
      httpServer.close((err?: Error) => (err ? reject(err) : r()));
    });
    engine.store.close();
  };

  return { url, engine, live, close };
}

async function main(): Promise<void> {
  const stand = await startStand({
    dbPath: process.env.ATLAS_DB ?? "atlas.sqlite",
    serveStatic: true,
  });
  const port = new URL(stand.url).port;
  process.stdout.write(`atlas-teletext stand listening on ${stand.url}\n`);
  process.stdout.write(`  TV:  ${stand.url}/\n`);
  process.stdout.write(`  MCP: ${stand.url}/mcp (streamable HTTP)\n`);
  process.stdout.write(
    `  Atlas Live: ${stand.live.status().onAir ? "on air" : "off air"} (LIVE_EVENTS_FILE)\n`
  );
  void port;
}

// Only boot when run directly (not when imported by the e2e test).
const isMain = (() => {
  try {
    return process.argv[1] !== undefined && import.meta.url === `file://${process.argv[1]}`;
  } catch {
    return false;
  }
})();

if (isMain) {
  main().catch((err) => {
    process.stderr.write(`fatal: ${err instanceof Error ? err.stack : String(err)}\n`);
    process.exit(1);
  });
}

export type { Server };
