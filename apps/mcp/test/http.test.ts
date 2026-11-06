import { type Server, createServer } from "node:http";
import { decodeTti } from "@atlas/teletext";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Engine, publishPage, requestDecision } from "../src/engine.js";
import { createApiHandler } from "../src/http.js";
import { MAIN_TOKEN, freshEngine } from "./helpers.js";

let server: Server;
let base: string;
let engine: Engine;
let clock = 1000;

beforeEach(async () => {
  engine = freshEngine();
  clock = 1000;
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

describe("GET /api/pages/:num", () => {
  it("returns stored .tti that apps/tv can decode; 404 when absent", async () => {
    publishPage(engine, { num: "200", rows: [{ row: 1, cells: ["Money"] }] }, {
      token: MAIN_TOKEN,
      now: clock,
    });
    const ok = await fetch(`${base}/api/pages/200`, { headers: mainHeaders });
    expect(ok.status).toBe(200);
    const text = await ok.text();
    const decoded = decodeTti(text);
    expect(decoded.ok).toBe(true);

    const missing = await fetch(`${base}/api/pages/999`, { headers: mainHeaders });
    expect(missing.status).toBe(404);
  });
});

describe("POST /api/decisions/:id", () => {
  const action = {
    actionId: "pay-1",
    kind: "money",
    amount: 12000,
    currency: "EUR",
    recipient: "ACME Ltd",
    pageVersion: 1,
    expiry: 2_000_000_000_000,
    prompt: "Sign payment",
    options: [{ key: "red", label: "Sign" }],
  };

  it("valid unused seal → 200 decided; replay → 409", async () => {
    requestDecision(engine, action, { token: MAIN_TOKEN, now: clock });
    const first = await fetch(`${base}/api/decisions/pay-1`, {
      method: "POST",
      headers: { ...mainHeaders, "content-type": "application/json" },
      body: JSON.stringify({ key: "red" }),
    });
    expect(first.status).toBe(200);
    expect((await first.json()).state).toBe("decided");

    const replay = await fetch(`${base}/api/decisions/pay-1`, {
      method: "POST",
      headers: { ...mainHeaders, "content-type": "application/json" },
      body: JSON.stringify({ key: "red" }),
    });
    expect(replay.status).toBe(409);
    expect((await replay.json()).reason).toBe("SEAL_ALREADY_USED");
  });

  it("expired seal → 410", async () => {
    requestDecision(engine, { ...action, expiry: 2000 }, { token: MAIN_TOKEN, now: clock });
    clock = 3000;
    const res = await fetch(`${base}/api/decisions/pay-1`, {
      method: "POST",
      headers: { ...mainHeaders, "content-type": "application/json" },
      body: JSON.stringify({ key: "red" }),
    });
    expect(res.status).toBe(410);
    expect((await res.json()).reason).toBe("SEAL_EXPIRED");
  });

  it("changed field → 400 SEAL_FIELD_CHANGED; nothing recorded", async () => {
    requestDecision(engine, action, { token: MAIN_TOKEN, now: clock });
    engine.store.setActionAmount("main", "pay-1", 99999);
    const res = await fetch(`${base}/api/decisions/pay-1`, {
      method: "POST",
      headers: { ...mainHeaders, "content-type": "application/json" },
      body: JSON.stringify({ key: "red" }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).reason).toBe("SEAL_FIELD_CHANGED");
    // Not recorded: still not used.
    expect(engine.store.isSealUsed("main", "pay-1")).toBe(false);
  });
});
