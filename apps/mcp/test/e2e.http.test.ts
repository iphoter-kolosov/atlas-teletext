/**
 * e2e.http.test.ts — the end-to-end test the unit/contract suite was missing.
 *
 * It starts the REAL HTTP stand (`startStand`) on a free port with a temp
 * (`:memory:`) database and drives it with the REAL SDK client over streamable
 * HTTP — the exact path a judge's agent and the public TV take. The old suite
 * exercised `engine.ts` functions and a hand-rolled `createServer`, so it never
 * saw three defects that only appear on the wire:
 *
 *   1. the public `/mcp` ran with the main-channel token (every visitor wrote
 *      the owner's channel);
 *   2. a reused stateless transport made SDK 1.32 answer 500 on the
 *      `notifications/initialized` POST, so a real client could not connect;
 *   3. anonymous `/api/pages/100` 404'd because the seeds lived in main, which
 *      anonymous callers may not read, so the TV silently fell back to fixtures.
 *
 * Coverage (one test per architect bullet): connect; list tools; publish_page;
 * row-over-40 and non-G0 each come back as isError with the fixing message;
 * request_decision; read_decision; another visitor cannot read or press;
 * `?channel=X` isolation; anonymous write to main refused; Bearer write to main
 * works; showcase readable by anyone (incl. the sandbox pages 300/301/302);
 * showcase press isolated per visitor; a changed amount kills the seal; a seal is
 * used once; page 199 shows the visitor's own channel key.
 *
 * Channel keys below use the unambiguous alphabet (no 0/O, 1/I/L) so they are
 * accepted as-is by the server (REQ-SAFE-011).
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { defaultConfig } from "../src/config.js";
import { type Stand, startStand } from "../src/server.js";
import { MAIN_TOKEN } from "./helpers.js";

let stand: Stand;

beforeAll(async () => {
  stand = await startStand({ config: defaultConfig({}), dbPath: ":memory:", port: 0 });
});

afterAll(async () => {
  await stand.close();
});

// --- helpers ---------------------------------------------------------------

type ToolContent = { type: string; text: string }[];

interface ParsedTool {
  ok: boolean;
  isError: boolean;
  num?: string;
  sealCode?: string;
  error?: { code: string; reason: string; row?: number; over?: number; col?: number; char?: string };
  state?: string;
  key?: string;
}

function parseTool(result: { content: unknown; isError?: unknown }): ParsedTool {
  const content = result.content as ToolContent;
  const first = content[0];
  if (!first) throw new Error("tool result has no content");
  const parsed = JSON.parse(first.text) as Omit<ParsedTool, "isError">;
  return { ...parsed, isError: result.isError === true };
}

/** Connect a real SDK client over streamable HTTP, optionally with a Bearer token and channel. */
async function connect(opts: { token?: string; channel?: string } = {}): Promise<Client> {
  const mcpUrl = new URL(`${stand.url}/mcp`);
  if (opts.channel) mcpUrl.searchParams.set("channel", opts.channel);
  const transport = new StreamableHTTPClientTransport(mcpUrl, {
    requestInit: opts.token ? { headers: { Authorization: `Bearer ${opts.token}` } } : undefined,
  });
  const client = new Client({ name: "e2e", version: "0.0.1" });
  await client.connect(transport);
  return client;
}

const decisionArgs = (actionId: string, overrides: Record<string, unknown> = {}) => ({
  actionId,
  kind: "money",
  amount: 4200,
  currency: "EUR",
  recipient: "ACME Ltd",
  pageVersion: 1,
  expiry: 4_000_000_000_000,
  prompt: "Sign payment",
  options: [{ key: "red", label: "Sign" }],
  ...overrides,
});

// --- the tests -------------------------------------------------------------

describe("e2e over real streamable HTTP", () => {
  it("connects and lists the three tools (defect 2: no 500 on initialized)", async () => {
    const client = await connect({ token: MAIN_TOKEN });
    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name).sort()).toEqual([
      "publish_page",
      "read_decision",
      "request_decision",
    ]);
    await client.close();
  });

  it("publish_page stores a page", async () => {
    const client = await connect({ token: MAIN_TOKEN });
    const res = parseTool(
      await client.callTool({
        name: "publish_page",
        arguments: { num: "200", rows: [{ row: 1, cells: ["Money"] }] },
      }),
    );
    expect(res.ok).toBe(true);
    expect(res.isError).toBe(false);
    expect(res.num).toBe("200");
    await client.close();
  });

  it("a row over 40 cells returns isError with the fixing message (row + over)", async () => {
    const client = await connect({ token: MAIN_TOKEN });
    const res = parseTool(
      await client.callTool({
        name: "publish_page",
        arguments: { num: "201", rows: [{ row: 1, cells: ["x".repeat(45)] }] },
      }),
    );
    expect(res.isError).toBe(true);
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("ROW_OVERFLOW");
    expect(res.error?.row).toBe(1);
    expect(res.error?.over).toBe(5);
    await client.close();
  });

  it("a non-G0 character returns isError with the fixing message (row + col + char)", async () => {
    const client = await connect({ token: MAIN_TOKEN });
    const res = parseTool(
      await client.callTool({
        name: "publish_page",
        arguments: { num: "202", rows: [{ row: 2, cells: ["ok\u00e9"] }] }, // é is not G0
      }),
    );
    expect(res.isError).toBe(true);
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("CHAR_NOT_G0");
    expect(res.error?.row).toBe(2);
    expect(res.error?.col).toBe(2);
    expect(res.error?.char).toBe("\u00e9");
    await client.close();
  });

  it("request_decision then read_decision over the wire", async () => {
    const client = await connect({ token: MAIN_TOKEN });
    const made = parseTool(
      await client.callTool({ name: "request_decision", arguments: decisionArgs("wire-1") }),
    );
    expect(made.ok).toBe(true);
    expect(made.isError).toBe(false);
    expect(made.num).toBe("101");
    expect(typeof made.sealCode).toBe("string");

    const read = parseTool(
      await client.callTool({ name: "read_decision", arguments: { actionId: "wire-1" } }),
    );
    expect(read.state).toBe("pending");
    expect(read.isError).toBe(false);
    await client.close();
  });

  it("an anonymous write lands in the visitor's channel, not main (defect 1)", async () => {
    // Anonymous agent (no token), no channel key → its own session channel.
    const anon = await connect();
    const res = parseTool(
      await anon.callTool({
        name: "publish_page",
        arguments: { num: "250", rows: [{ row: 1, cells: ["leak?"] }] },
      }),
    );
    expect(res.ok).toBe(true); // accepted, but into the anon channel
    await anon.close();

    // The owner (Bearer) must NOT see 250 on the main channel.
    const ownerView = await fetch(`${stand.url}/api/pages/250`, {
      headers: { authorization: `Bearer ${MAIN_TOKEN}` },
    });
    expect(ownerView.status).toBe(404);
  });

  it("with the Bearer token a main write is readable on main", async () => {
    const client = await connect({ token: MAIN_TOKEN });
    parseTool(
      await client.callTool({
        name: "publish_page",
        arguments: { num: "260", rows: [{ row: 1, cells: ["owner"] }] },
      }),
    );
    await client.close();
    const res = await fetch(`${stand.url}/api/pages/260`, {
      headers: { authorization: `Bearer ${MAIN_TOKEN}` },
    });
    expect(res.status).toBe(200);
  });

  it("a page published with ?channel=X is readable with that key, not another (defect 1 isolation)", async () => {
    const client = await connect({ channel: "AB4F2" });
    parseTool(
      await client.callTool({
        name: "publish_page",
        arguments: { num: "270", rows: [{ row: 1, cells: ["judge"] }] },
      }),
    );
    await client.close();

    const sameKey = await fetch(`${stand.url}/api/pages/270`, {
      headers: { "x-atlas-channel": "AB4F2" },
    });
    expect(sameKey.status).toBe(200);

    const otherKey = await fetch(`${stand.url}/api/pages/270`, {
      headers: { "x-atlas-channel": "ZZ9X" },
    });
    expect(otherKey.status).toBe(404);
  });

  it("showcase seed pages are readable by anyone, incl. sandbox 300/301/302 (defect 3 + REQ-SB-015)", async () => {
    for (const headers of [{}, { "x-atlas-channel": "QWER" }]) {
      for (const num of ["100", "101", "150", "199", "300", "301", "302"]) {
        const res = await fetch(`${stand.url}/api/pages/${num}`, { headers });
        expect(res.status, `page ${num}`).toBe(200);
      }
    }
    // The seeded decision metadata is readable too (defect 3: 101 decision).
    const meta = await fetch(`${stand.url}/api/decisions/101`);
    expect(meta.status).toBe(200);
    const body = (await meta.json()) as { actionId: string; state: string };
    expect(body.actionId).toBe("seed-pay");
    expect(body.state).toBe("pending");
  });

  it("page 199 shows the visitor's own channel key, not the KEY placeholder", async () => {
    const withKey = await fetch(`${stand.url}/api/pages/199`, {
      headers: { "x-atlas-channel": "AB4F2" },
    });
    expect(withKey.status).toBe(200);
    const text = await withKey.text();
    expect(text).toContain("AB4F2");
    expect(text).not.toContain("channel=KEY");
    // The config block must not contain curly braces (they render as 1/4, 3/4).
    expect(text).not.toContain("{");
    expect(text).not.toContain("}");
  });

  it("pressing a showcase decision is isolated per visitor", async () => {
    // Visitor A decides the seeded 101 decision in their own channel.
    const pressA = await fetch(`${stand.url}/api/decisions/seed-pay`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-atlas-channel": "VSTA" },
      body: JSON.stringify({ key: "red" }),
    });
    expect(pressA.status).toBe(200);
    expect((await pressA.json()).state).toBe("decided");

    // Visitor B still sees the showcase decision undecided (shared state untouched).
    const metaB = await fetch(`${stand.url}/api/decisions/101`, {
      headers: { "x-atlas-channel": "VSTB" },
    });
    const bodyB = (await metaB.json()) as { state: string };
    expect(bodyB.state).toBe("pending");
  });

  it("another visitor cannot read or press one visitor's private decision", async () => {
    // Visitor C makes a private decision via MCP bound to their channel.
    const c = await connect({ channel: "CCC3" });
    parseTool(await c.callTool({ name: "request_decision", arguments: decisionArgs("priv-1") }));
    await c.close();

    // Visitor D (different key) cannot read it...
    const readD = await fetch(`${stand.url}/api/decisions/101`, {
      headers: { "x-atlas-channel": "DDD4" },
    });
    // D sees the SHOWCASE 101 (seed-pay), never C's priv-1.
    const bodyD = (await readD.json()) as { actionId: string };
    expect(bodyD.actionId).toBe("seed-pay");

    // ...and a press by D on priv-1 is unknown (404), not C's action.
    const pressD = await fetch(`${stand.url}/api/decisions/priv-1`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-atlas-channel": "DDD4" },
      body: JSON.stringify({ key: "red" }),
    });
    expect(pressD.status).toBe(404);
  });

  it("changing the amount kills the seal (tamper demo)", async () => {
    const tamper = await fetch(`${stand.url}/api/decisions/seed-pay`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-atlas-channel": "TMP3" },
      body: JSON.stringify({ key: "tamper" }),
    });
    expect(tamper.status).toBe(400);
    expect((await tamper.json()).reason).toBe("SEAL_FIELD_CHANGED");

    // Another visitor's showcase copy is unaffected: still decidable.
    const good = await fetch(`${stand.url}/api/decisions/seed-pay`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-atlas-channel": "TMP4" },
      body: JSON.stringify({ key: "red" }),
    });
    expect(good.status).toBe(200);
  });

  it("a seal is used once (replay is refused)", async () => {
    const headers = { "content-type": "application/json", "x-atlas-channel": "USE5" };
    const first = await fetch(`${stand.url}/api/decisions/seed-pay`, {
      method: "POST",
      headers,
      body: JSON.stringify({ key: "red" }),
    });
    expect(first.status).toBe(200);

    const replay = await fetch(`${stand.url}/api/decisions/seed-pay`, {
      method: "POST",
      headers,
      body: JSON.stringify({ key: "red" }),
    });
    expect(replay.status).toBe(409);
    expect((await replay.json()).reason).toBe("SEAL_ALREADY_USED");
  });
});
