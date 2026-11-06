/**
 * tools.ts — the three MCP tools registered on an McpServer. One definition,
 * two transports (stdio + streamable HTTP). Each tool validates its input with a
 * zod schema and returns structured content; errors are returned in the tool
 * result (not thrown) so an agent reads the fix and retries once.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  type CallContext,
  type Engine,
  publishPage,
  readDecision,
  requestDecision,
} from "./engine.js";

const cellOp = z.union([z.string(), z.object({ attr: z.string() })]);
const fastextLink = z.union([
  z.object({ present: z.literal(false) }),
  z.object({
    present: z.literal(true),
    address: z.object({
      magazine: z.number(),
      page: z.number(),
      subpage: z.number().optional(),
    }),
  }),
]);

const publishPageShape = {
  num: z.string().describe("3-char page like '200' or '101'"),
  subpage: z.number().int().min(0).max(99).optional(),
  rows: z
    .array(z.object({ row: z.number().int().min(0).max(24), cells: z.array(cellOp) }))
    .describe("rows of cell ops: a G0 string, or { attr: 'alphaRed' | ... }"),
  fastextLinks: z.array(fastextLink).length(6).optional(),
  cycleTime: z.number().optional(),
};

const requestDecisionShape = {
  actionId: z.string(),
  kind: z.string(),
  amount: z.number().int().nullable(),
  currency: z.string().nullable(),
  recipient: z.string().nullable(),
  pageVersion: z.number().int(),
  expiry: z.number().int().describe("epoch ms"),
  prompt: z.string(),
  options: z
    .array(z.object({ key: z.enum(["red", "green", "yellow", "cyan"]), label: z.string() }))
    .max(4),
};

const readDecisionShape = { actionId: z.string() };

function jsonContent(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }] };
}

/**
 * Register the three tools on a fresh McpServer. `contextFor` supplies the call
 * context (channel token + session id + now) for the transport in use.
 */
export function buildMcpServer(engine: Engine, contextFor: () => CallContext): McpServer {
  const server = new McpServer({ name: "atlas-teletext", version: "0.0.1" });

  server.registerTool(
    "publish_page",
    {
      description: "Validate and publish a Level 1 teletext page. Errors name the row, cells over, or offending character so you can fix and retry.",
      inputSchema: publishPageShape,
    },
    async (args) => {
      const result = publishPage(engine, args, contextFor());
      return result.ok
        ? jsonContent({ ok: true, ...result.value })
        : jsonContent({ ok: false, error: result.error });
    },
  );

  server.registerTool(
    "request_decision",
    {
      description: "Seal a decision action and lay it out on its 1xx page. Returns the page number and the short seal code shown on screen.",
      inputSchema: requestDecisionShape,
    },
    async (args) => {
      const result = requestDecision(engine, args, contextFor());
      return result.ok
        ? jsonContent({ ok: true, ...result.value })
        : jsonContent({ ok: false, error: result.error });
    },
  );

  server.registerTool(
    "read_decision",
    {
      description: "Read the current state of a decision: unknown, pending, decided (with key + time), expired, or broken.",
      inputSchema: readDecisionShape,
    },
    async (args) => {
      const state = readDecision(engine, args.actionId, contextFor());
      return jsonContent(state);
    },
  );

  return server;
}
