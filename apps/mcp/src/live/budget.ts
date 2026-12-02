/**
 * budget.ts — live events through the attention budget (REQ-LIVE-015..018).
 *
 * Uses only the public API of @atlas/editor: validateEvent, mergeByDedupeKey,
 * orderQueue, decideInterrupts. Event titles and bodies come from phrases.ts.
 */

import {
  type AgentEvent,
  type Kind,
  type MergedEvent,
  type UrgencyPolicy,
  decideInterrupts,
  mergeByDedupeKey,
  orderQueue,
  urgencyRank,
  validateEvent,
} from "@atlas/editor";
import type { LiveEvent, LiveKind, LiveUrgency } from "./contract.js";
import { KIND_LABEL, eventPhrase } from "./phrases.js";
import { budapestDayStart } from "./time.js";

/** Deadline = at + SLA(urgency). */
export const SLA_MS: Record<LiveUrgency, number> = {
  critical: 15 * 60_000,
  high: 60 * 60_000,
  normal: 4 * 60 * 60_000,
  low: 24 * 60 * 60_000,
};

export const MAX_INTERRUPTIONS_PER_DAY = 6;
export const MIN_GAP_MS = 3_600_000;
export const INTERRUPT_THRESHOLD = "high" as const;

const EDITOR_KIND: Record<LiveKind, Kind> = {
  signature: "decision",
  deploy: "system",
  job: "overnight",
  incident: "system",
  night: "overnight",
};

export interface OpenAsk {
  readonly id: string;
  readonly agent: number;
  readonly kind: LiveKind;
  readonly urgency: LiveUrgency;
  readonly at: number;
  readonly deadline: number;
  readonly overdue: boolean;
}

export interface FiredInterrupt {
  readonly id: string;
  readonly at: number;
  readonly urgency: LiveUrgency;
}

export interface BudgetResult {
  /** Open asks, earliest deadline first (editor `orderQueue`). */
  readonly open: readonly OpenAsk[];
  /** Every interrupt, in the order it was decided. */
  readonly interrupts: readonly FiredInterrupt[];
  /** Arrival times of asks that qualified but were held back. */
  readonly heldBackAt: readonly number[];
}

function compareEvents(a: LiveEvent, b: LiveEvent): number {
  return (
    a.at - b.at ||
    a.agent - b.agent ||
    (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) ||
    urgencyRank[a.urgency] - urgencyRank[b.urgency]
  );
}

/** One representative event per (id, phase): the newest by a total order. */
export function uniqueByIdPhase(events: readonly LiveEvent[]): LiveEvent[] {
  const sorted = [...events].sort(compareEvents);
  const map = new Map<string, LiveEvent>();
  for (const e of sorted) map.set(`${e.id}|${e.phase}`, e);
  return [...map.values()];
}

/** Map a live event to an editor event. Title and body come from the templates only. */
export function toAgentEvent(e: LiveEvent): AgentEvent {
  const candidate = {
    id: `${e.id}-${e.phase}`,
    agent: `Agent ${e.agent}`,
    kind: EDITOR_KIND[e.kind],
    title: eventPhrase(e.phase, e.kind, e.agent),
    body: KIND_LABEL[e.kind],
    urgency: e.urgency,
    deadline: e.phase === "asked" ? e.at + SLA_MS[e.urgency] : null,
    dedupeKey: e.id,
    receivedAt: e.at,
  };
  const valid = validateEvent(candidate);
  if (!valid.ok) {
    throw new Error(`live event failed editor validation: ${valid.error.code}`);
  }
  return valid.value;
}

export function computeBudget(events: readonly LiveEvent[], now: number): BudgetResult {
  const unique = uniqueByIdPhase(events);
  const askedLive = unique.filter((e) => e.phase === "asked");
  const doneIds = new Set(unique.filter((e) => e.phase === "done").map((e) => e.id));

  const repOf = new Map<string, LiveEvent>();
  for (const e of askedLive) repOf.set(e.id, e);

  const merged = mergeByDedupeKey(askedLive.map(toAgentEvent));

  // Arrival of an ask = its own `at` (unique per id and phase).
  const arrivalOf = (m: MergedEvent): number => repOf.get(m.dedupeKey)?.at ?? m.receivedAt;

  const walk = [...merged].sort(
    (a, b) =>
      arrivalOf(a) - arrivalOf(b) ||
      urgencyRank[b.urgency] - urgencyRank[a.urgency] ||
      (a.dedupeKey < b.dedupeKey ? -1 : a.dedupeKey > b.dedupeKey ? 1 : 0)
  );

  const interrupts: FiredInterrupt[] = [];
  const heldBackAt: number[] = [];
  const thresholdRank = urgencyRank[INTERRUPT_THRESHOLD];

  for (const m of walk) {
    const arrival = arrivalOf(m);
    const rank = urgencyRank[m.urgency];
    if (rank < thresholdRank) continue; // lives on a page, never interrupts

    const critical = m.urgency === "critical";
    const last =
      interrupts.length > 0
        ? (interrupts[interrupts.length - 1]?.at ?? Number.NEGATIVE_INFINITY)
        : Number.NEGATIVE_INFINITY;
    // A gap that spans midnight still holds a non-critical event: the editor's
    // policy only sees the interrupts of one day.
    if (!critical && arrival - last < MIN_GAP_MS) {
      heldBackAt.push(arrival);
      continue;
    }

    const dayStart = budapestDayStart(arrival);
    const policy: UrgencyPolicy = {
      maxInterruptionsPerDay: MAX_INTERRUPTIONS_PER_DAY,
      interruptThreshold: INTERRUPT_THRESHOLD,
      minGapMs: MIN_GAP_MS,
      dayStart,
      priorInterrupts: interrupts.filter((i) => i.at >= dayStart).map((i) => i.at),
    };
    const decision = decideInterrupts([m], policy, arrival);
    for (const i of decision.interrupts) {
      interrupts.push({ id: i.eventDedupeKey, at: i.at, urgency: m.urgency });
    }
    for (const _h of decision.heldBack) heldBackAt.push(arrival);
  }

  const open: OpenAsk[] = [];
  for (const m of orderQueue(merged.filter((x) => !doneIds.has(x.dedupeKey)))) {
    const rep = repOf.get(m.dedupeKey);
    if (rep === undefined || m.deadline === null) continue;
    open.push({
      id: rep.id,
      agent: rep.agent,
      kind: rep.kind,
      urgency: m.urgency,
      at: rep.at,
      deadline: m.deadline,
      overdue: m.deadline <= now,
    });
  }

  return { open, interrupts, heldBackAt };
}
