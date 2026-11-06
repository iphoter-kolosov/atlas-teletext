/**
 * runDesk (REQ-OUT-001) — the one public entry point.
 *
 * Deterministic end to end: validate → merge → order → decide interrupts →
 * lay out pages (+ index 100). No randomness, no clock reads, no I/O. Time is a
 * parameter. A single bad event yields a per-event error but does not drop the
 * batch (REQ-EV-003); if every event is bad, the first error is returned.
 */

import type { TeletextPage } from "@atlas/teletext";
import { type EditorError, type Result, err, ok } from "./errors.js";
import { type AgentEvent, validateEvent } from "./event.js";
import {
  type IndexSummary,
  buildIndexPage,
  layoutMagazines,
  pageNumberFor,
} from "./layout.js";
import { type MergedEvent, mergeByDedupeKey } from "./merge.js";
import { orderQueue } from "./order.js";
import {
  type HeldBack,
  type Interrupt,
  type UrgencyPolicy,
  decideInterrupts,
  validatePolicy,
} from "./policy.js";

export interface DeskResult {
  readonly pages: readonly TeletextPage[]; // includes page 100
  readonly interrupts: readonly Interrupt[];
  readonly heldBack: readonly HeldBack[];
  /** ids of raw events rejected by validation, with their reason (never dropped silently). */
  readonly rejected: readonly { index: number; error: EditorError }[];
}

const MAGAZINE_LABELS: Record<string, string> = {
  "101": "Decisions waiting",
  "200": "Money",
  "300": "Overnight",
  "400": "People",
  "500": "Shop",
  "800": "System",
};

/** Build the index summary from the ordered queue: one row per non-empty magazine. */
function summarise(queued: readonly MergedEvent[]): IndexSummary {
  const counts = new Map<string, number>();
  const seen: string[] = [];
  for (const m of queued) {
    const num = pageNumberFor(m);
    if (!counts.has(num)) seen.push(num);
    counts.set(num, (counts.get(num) ?? 0) + 1);
  }
  // Stable display order: by page number ascending.
  const pages = [...seen].sort();
  return {
    rows: pages.map((page) => ({
      page,
      label: MAGAZINE_LABELS[page] ?? page,
      waiting: counts.get(page) ?? 0,
    })),
  };
}

export function runDesk(
  rawEvents: readonly unknown[],
  policy: UrgencyPolicy,
  now: number,
): Result<DeskResult, EditorError> {
  const policyCheck = validatePolicy(policy);
  if (!policyCheck.ok) return policyCheck;

  const accepted: AgentEvent[] = [];
  const rejected: { index: number; error: EditorError }[] = [];
  for (let i = 0; i < rawEvents.length; i++) {
    const r = validateEvent(rawEvents[i]);
    if (r.ok) accepted.push(r.value);
    else rejected.push({ index: i, error: r.error });
  }

  // If there was input but every event was rejected, surface the first error.
  if (rawEvents.length > 0 && accepted.length === 0) {
    const first = rejected[0];
    if (first) return err(first.error.code, first.error.reason);
  }

  const merged = mergeByDedupeKey(accepted);
  const queued = orderQueue(merged);
  const { interrupts, heldBack } = decideInterrupts(queued, policy, now);

  const magazinePages = layoutMagazines(queued);
  const indexPage = buildIndexPage(summarise(queued));
  const pages = [indexPage, ...magazinePages];

  return ok({ pages, interrupts, heldBack, rejected });
}
