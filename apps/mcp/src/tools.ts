/**
 * tools.ts — the three MCP tools registered on an McpServer. One definition,
 * two transports (stdio + streamable HTTP). Each tool validates its input with a
 * zod schema and returns structured content.
 *
 * A contract failure (a row over 40 cells, a character outside G0, a used seal,
 * a limit, a bad field) is returned as a tool result with `isError: true`, so a
 * host surfaces it as an error while the SAME fixing payload (`{ ok:false, error }`
 * with the row / over / col / char / field) still rides in the text content for the
 * agent to read and retry once. Errors are NOT thrown — the agent reads the fix.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  type CallContext,
  type DecisionState,
  type Engine,
  publishPage,
  readDecision,
  requestDecision,
} from "./engine.js";
import type { ContractError } from "./errors.js";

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

/** A successful tool result: JSON text content, `isError` absent. */
function jsonContent(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }] };
}

/**
 * A failed tool result: the same `{ ok:false, error }` fixing payload, but flagged
 * `isError: true` so an MCP host treats it as an error (REQ-MCP, M3 part A.4).
 */
function jsonError(error: ContractError) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify({ ok: false, error }) }],
    isError: true as const,
  };
}

/** Decision states that are themselves a failure surfaced to the caller. */
function isFailedDecisionState(state: DecisionState): boolean {
  return state.state === "broken" || state.state === "expired";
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
      description:
        "Validate and publish a Level 1 teletext page. On a contract failure the result is isError with the row, cells over, or offending character so you can fix and retry.",
      inputSchema: publishPageShape,
    },
    async (args) => {
      const result = publishPage(engine, args, contextFor());
      return result.ok ? jsonContent({ ok: true, ...result.value }) : jsonError(result.error);
    },
  );

  server.registerTool(
    "request_decision",
    {
      description:
        "Seal a decision action and lay it out on its 1xx page. Returns the page number and the short seal code; a contract failure comes back as isError with the fixing detail. Calling it again for the same actionId with any changed field is a new version: if the previous version was signed, the page shows SEAL BROKEN with the old seal code until the new version is signed or skipped.",
      inputSchema: requestDecisionShape,
    },
    async (args) => {
      const result = requestDecision(engine, args, contextFor());
      return result.ok ? jsonContent({ ok: true, ...result.value }) : jsonError(result.error);
    },
  );

  server.registerTool(
    "read_decision",
    {
      description:
        "Read the current state of a decision: unknown, pending (with brokenSeal = the old seal code when a signed version was changed and the new one is not decided yet), decided (with key + time), expired, or broken. A broken or expired seal comes back as isError.",
      inputSchema: readDecisionShape,
    },
    async (args) => {
      const state = readDecision(engine, args.actionId, contextFor());
      if (isFailedDecisionState(state)) {
        return { content: [{ type: "text" as const, text: JSON.stringify(state) }], isError: true as const };
      }
      return jsonContent(state);
    },
  );

  return server;
}
