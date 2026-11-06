/**
 * @atlas/editor — public API (the editorial desk).
 *
 * Pure, deterministic TypeScript. Depends only on @atlas/teletext (through its
 * public index.ts) for page building. Agents never interrupt the human directly;
 * they hand events to the desk, which decides what becomes a page and what — rarely
 * — may interrupt. Nothing is ever silently dropped.
 */

// Event types + validation
export type {
  AgentEvent,
  DecisionOption,
  DecisionRequest,
  ColourKey,
  Kind,
  Urgency,
} from "./event.js";
export {
  validateEvent,
  urgencyRank,
  KINDS,
  URGENCIES,
  COLOUR_KEYS,
} from "./event.js";

// Errors
export type { EditorError, EditorErrorCode, Result } from "./errors.js";
export { ok, err } from "./errors.js";

// Merge
export type { MergedEvent } from "./merge.js";
export { mergeByDedupeKey } from "./merge.js";

// Order
export { orderQueue, compareMerged } from "./order.js";

// Policy
export type {
  UrgencyPolicy,
  HeldReason,
  Interrupt,
  HeldBack,
  InterruptDecision,
} from "./policy.js";
export { decideInterrupts, validatePolicy } from "./policy.js";

// Layout
export type { IndexSummary } from "./layout.js";
export { layoutMagazines, buildIndexPage, writeWrapped, pageNumberFor, KIND_ADDRESS } from "./layout.js";

// Desk
export type { DeskResult } from "./desk.js";
export { runDesk } from "./desk.js";
