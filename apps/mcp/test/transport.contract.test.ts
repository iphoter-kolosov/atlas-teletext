import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { defaultConfig } from "../src/config.js";
import { type CallContext, createEngine } from "../src/engine.js";
import { buildMcpServer } from "../src/tools.js";

describe("MCP transport smoke test (T-TRANSPORT-01)", () => {
  it("lists the three tools and calls publish_page once", async () => {
    const config = defaultConfig({});
    const engine = createEngine(config, ":memory:");
    const context = (): CallContext => ({
      token: config.mainChannelToken,
      sessionId: "test",
      now: Date.now(),
    });
    const server = buildMcpServer(engine, context);

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);

    const client = new Client({ name: "test-client", version: "0.0.1" });
    await client.connect(clientTransport);

    const tools = await client.listTools();
    const names = tools.tools.map((t) => t.name).sort();
    expect(names).toEqual(["publish_page", "read_decision", "request_decision"]);

    const result = await client.callTool({
      name: "publish_page",
      arguments: { num: "200", rows: [{ row: 1, cells: ["Money"] }] },
    });
    const content = result.content as { type: string; text: string }[];
    const first = content[0];
    expect(first).toBeDefined();
    if (first) {
      const parsed = JSON.parse(first.text) as { ok: boolean; num?: string };
      expect(parsed.ok).toBe(true);
      expect(parsed.num).toBe("200");
    }

    await client.close();
    await server.close();
  });
});
