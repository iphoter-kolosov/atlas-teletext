/**
 * @atlas/mcp — public entry (for tests / embedding).
 *
 * The MCP app wraps the three pure packages (@atlas/teletext, @atlas/editor,
 * @atlas/seal) behind two surfaces: MCP (stdio + streamable HTTP) and a TV HTTP
 * API. Storage is a single node:sqlite file.
 */

export type { Config } from "./config.js";
export { defaultConfig, MissingSecretError } from "./config.js";
export type { ContractError, ContractErrorCode, Result } from "./errors.js";
export { ok, fail } from "./errors.js";
export { validatePageInput } from "./contract.js";
export {
  Channels,
  SHOWCASE_CHANNEL_ID,
  CHANNEL_KEY_ALPHABET,
  isValidChannelKey,
} from "./channels.js";
export type { ResolvedChannel, ChannelRequest } from "./channels.js";
export { Store } from "./store.js";
export type { StoredPage, StoredAction, ChannelKind, ActionState } from "./store.js";
export {
  type Engine,
  type CallContext,
  type DecisionState,
  type DecisionMeta,
  type DecisionPressResult,
  type PublishPageOutput,
  type RequestDecisionInput,
  type RequestDecisionOutput,
  TAMPER_KEY,
  createEngine,
  publishPage,
  requestDecision,
  readDecision,
  readDecisionMeta,
  pressDecisionKey,
  readPageTti,
  seedPages,
  seedAction,
  demoSeedPages,
  build150Page,
  build199Page,
} from "./engine.js";
export { createApiHandler } from "./http.js";
export type { LiveSource } from "./http.js";
export { buildMcpServer } from "./tools.js";
export { LiveFeed, parseLiveLine } from "./live/index.js";
export type { LiveEvent, LiveStatus } from "./live/index.js";
