import { type Server, createServer } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Engine, publishPage, requestDecision } from "../src/engine.js";
import { createApiHandler } from "../src/http.js";
import { MAIN_TOKEN, freshEngine } from "./helpers.js";

/** GET /api/decisions/:num — 200 with a decision, 204 without, 404 for a malformed number. */
let server: Server;
let base: string;
let engine: Engine;
const clock = 1000;

beforeEach(async () => {
  engine = freshEngine();
  const handler = createApiHandler({ engine, staticDir: null, now: () => clock });
  server = createServer((req, res) => {
    void (async () => {
      const handled = await handler(req, res);
      if (!handled && !res.headersSent) {
        res.writeHead(404);
        res.end("nf");
      }
    })();
  });
  await new Promise<void>((r) => server.listen(0, r));
  const addr = server.address();
  if (addr && typeof addr === "object") base = `http://127.0.0.1:${addr.port}`;
});

afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

const mainHeaders = { authorization: `Bearer ${MAIN_TOKEN}` };

describe("GET /api/decisions/:num", () => {
  it("a page that exists but carries no decision answers 204 with an empty body", async () => {
    publishPage(
      engine,
      { num: "200", rows: [{ row: 1, cells: ["Money"] }] },
      {
        token: MAIN_TOKEN,
        now: clock,
      }
    );
    const res = await fetch(`${base}/api/decisions/200`, { headers: mainHeaders });
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
  });

  it("a well-formed number with no page at all also answers 204, not an error", async () => {
    const res = await fetch(`${base}/api/decisions/899`, { headers: mainHeaders });
    expect(res.status).toBe(204);
  });

  it("a page with a decision answers 200 with its metadata", async () => {
    const made = requestDecision(
      engine,
      {
        actionId: "pay-1",
        kind: "money",
        amount: 12000,
        currency: "EUR",
        recipient: "ACME Ltd",
        pageVersion: 1,
        expiry: 2_000_000_000_000,
        prompt: "Sign payment",
        options: [{ key: "red", label: "Sign" }],
      },
      { token: MAIN_TOKEN, now: clock }
    );
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    const res = await fetch(`${base}/api/decisions/${made.value.num}`, { headers: mainHeaders });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { actionId: string; state: string };
    expect(body.actionId).toBe("pay-1");
    expect(body.state).toBe("pending");
  });

  it("a malformed request answers 404", async () => {
    for (const bad of ["abc", "0aa", "9aa", "10", "1000", "seed-pay", "%E0%A4%A"]) {
      const res = await fetch(`${base}/api/decisions/${bad}`, { headers: mainHeaders });
      expect(res.status, bad).toBe(404);
    }
  });
});
