/**
 * http.ts — the TV-facing HTTP API and static file serving.
 *
 *   GET  /api/pages/:num      → stored .tti text, or 404 (TV falls back to fixtures)
 *   GET  /api/decisions/:num  → decision metadata for a page { actionId, sealCode, state }, or 404
 *   POST /api/decisions/:id   → colour-key press with a seal check
 *   /<anything>               → static files from the built TV (../tv/dist)
 *
 * Channel binding: a `Bearer` token selects the owner's main channel; the
 * `x-atlas-channel` header selects an anonymous sandbox channel by its visitor
 * key (REQ-SAFE-010/011). With neither, the visitor falls back to the session
 * cookie, then to the read-only showcase channel on read.
 *
 * The decision POST re-runs the seal verification against the stored action and
 * returns the SealReason on failure (409 already-used, 410 expired, 400 else).
 * The decision GET lets the TV map a displayed page to the action it must post,
 * and read the seal code shown on the page, without decoding it from the .tti.
 */

import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import {
  type CallContext,
  type Engine,
  pressDecisionKey,
  readDecisionMeta,
  readPageTti,
} from "./engine.js";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
};

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolvePromise, rejectPromise) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolvePromise(Buffer.concat(chunks).toString("utf8")));
    req.on("error", rejectPromise);
  });
}

function sessionIdFrom(req: IncomingMessage): string | undefined {
  const cookie = req.headers.cookie;
  if (!cookie) return undefined;
  const match = /atlas_sid=([^;]+)/.exec(cookie);
  return match ? match[1] : undefined;
}

function tokenFrom(req: IncomingMessage): string | undefined {
  const auth = req.headers.authorization;
  if (auth?.startsWith("Bearer ")) return auth.slice(7);
  return undefined;
}

/** The visitor's channel key from the `x-atlas-channel` header, if present. */
function channelKeyFrom(req: IncomingMessage): string | undefined {
  const raw = req.headers["x-atlas-channel"];
  if (typeof raw === "string" && raw.length > 0) return raw;
  if (Array.isArray(raw) && raw.length > 0) return raw[0];
  return undefined;
}

/** Build the call context for a TV HTTP request (token + channel key + session). */
function contextFrom(req: IncomingMessage, now: number): CallContext {
  return {
    token: tokenFrom(req),
    channelKey: channelKeyFrom(req),
    sessionId: sessionIdFrom(req),
    now,
  };
}

export interface HttpOptions {
  readonly engine: Engine;
  /** Absolute path to the built TV (…/apps/tv/dist), or null to skip static serving. */
  readonly staticDir: string | null;
  /** now() provider, injectable for tests. */
  readonly now?: () => number;
}

/**
 * Create the request handler. Returns true if it handled an /api route; a false
 * return means the caller (server.ts) should try the MCP transport before static.
 */
export function createApiHandler(opts: HttpOptions) {
  const now = opts.now ?? (() => Date.now());

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;

    // GET /api/pages/:num
    const pageMatch = /^\/api\/pages\/([^/]+)$/.exec(path);
    if (pageMatch && req.method === "GET") {
      const ctx = contextFrom(req, now());
      const tti = readPageTti(opts.engine, decodeURIComponent(pageMatch[1] ?? ""), ctx);
      if (tti === null) {
        res.writeHead(404, { "content-type": "text/plain" });
        res.end("page not found");
      } else {
        res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
        res.end(tti);
      }
      return true;
    }

    const decMatch = /^\/api\/decisions\/([^/]+)$/.exec(path);

    // GET /api/decisions/:num — decision metadata for a displayed page.
    if (decMatch && req.method === "GET") {
      const ctx = contextFrom(req, now());
      const meta = readDecisionMeta(opts.engine, decodeURIComponent(decMatch[1] ?? ""), ctx);
      if (meta === null) {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "no decision for page" }));
      } else {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(meta));
      }
      return true;
    }

    // POST /api/decisions/:id
    if (decMatch && req.method === "POST") {
      const body = await readBody(req);
      let key = "";
      try {
        key = (JSON.parse(body || "{}") as { key?: string }).key ?? "";
      } catch {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ state: "rejected", reason: "BAD_BODY" }));
        return true;
      }
      const ctx = contextFrom(req, now());
      const result = pressDecisionKey(opts.engine, decodeURIComponent(decMatch[1] ?? ""), key, ctx);
      res.writeHead(result.status, { "content-type": "application/json" });
      res.end(JSON.stringify(result.body));
      return true;
    }

    // Static files (only if configured and not an /api path).
    if (opts.staticDir && !path.startsWith("/api") && req.method === "GET") {
      const served = await serveStatic(opts.staticDir, path, res);
      if (served) return true;
    }

    return false;
  };
}

async function serveStatic(dir: string, path: string, res: ServerResponse): Promise<boolean> {
  const rel = path === "/" ? "/index.html" : path;
  // Prevent path traversal: resolve and confirm the result stays under dir.
  const target = resolve(join(dir, normalize(rel)));
  if (!target.startsWith(resolve(dir))) {
    res.writeHead(403);
    res.end("forbidden");
    return true;
  }
  try {
    const data = await readFile(target);
    const type = MIME[extname(target)] ?? "application/octet-stream";
    res.writeHead(200, { "content-type": type });
    res.end(data);
    return true;
  } catch {
    // Fall back to index.html for SPA-style routes.
    try {
      const index = await readFile(join(dir, "index.html"));
      res.writeHead(200, { "content-type": MIME[".html"] });
      res.end(index);
      return true;
    } catch {
      return false;
    }
  }
}
