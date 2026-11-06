/**
 * decideInterrupts (REQ-AB-001..005) — the attention budget.
 *
 * A single deterministic pass over the totally-ordered queue. An event may
 * interrupt only if ALL of: urgency ≥ threshold; today's budget not spent;
 * at least minGapMs since the previous interrupt. Everything else waits on a
 * page; a would-be interrupt held by budget or gap is recorded with a reason.
 * Nothing is silently dropped.
 */

import { type EditorError, type Result, err, ok } from "./errors.js";
import { type Urgency, urgencyRank } from "./event.js";
import type { MergedEvent } from "./merge.js";

export interface UrgencyPolicy {
  readonly maxInterruptionsPerDay: number;
  readonly interruptThreshold: Urgency;
  readonly minGapMs: number;
  readonly dayStart: number; // epoch ms of the start of "today"
  readonly priorInterrupts: readonly number[]; // epoch ms of interrupts already issued today
}

export type HeldReason = "BUDGET_EXHAUSTED" | "GAP_NOT_ELAPSED" | "BELOW_THRESHOLD";

export interface Interrupt {
  readonly eventDedupeKey: string;
  readonly pageNumber: string; // where to open, e.g. "101"
  readonly at: number; // when it is allowed to fire (epoch ms)
}

export interface HeldBack {
  readonly eventDedupeKey: string;
  readonly reason: HeldReason;
}

export interface InterruptDecision {
  readonly interrupts: readonly Interrupt[];
  readonly heldBack: readonly HeldBack[];
}

/** Validate a policy before use (REQ-AB-001). */
export function validatePolicy(policy: UrgencyPolicy): Result<UrgencyPolicy, EditorError> {
  if (!Number.isInteger(policy.maxInterruptionsPerDay) || policy.maxInterruptionsPerDay < 0) {
    return err("POLICY_INVALID", "maxInterruptionsPerDay must be a non-negative integer");
  }
  if (!Number.isFinite(policy.minGapMs) || policy.minGapMs < 0) {
    return err("POLICY_INVALID", "minGapMs must be a non-negative number");
  }
  if (urgencyRank[policy.interruptThreshold] === undefined) {
    return err("POLICY_INVALID", "interruptThreshold must be a valid urgency");
  }
  if (!Number.isFinite(policy.dayStart)) {
    return err("POLICY_INVALID", "dayStart must be a finite number");
  }
  return ok(policy);
}

/** Map a kind to the page number an interrupt should open. */
function interruptPageNumber(m: MergedEvent): string {
  // Decisions always open 101; other kinds open their magazine's first page.
  const byKind: Record<string, string> = {
    decision: "101",
    money: "200",
    overnight: "300",
    people: "400",
    shop: "500",
    system: "800",
  };
  if (m.decision) return "101";
  return byKind[m.kind] ?? "100";
}

/**
 * Decide interrupts for the queue at time `now`. `queued` must already be in the
 * REQ-Q-001 total order. Returns interrupts (in queue order) and the held-back
 * report. Deterministic: same inputs → same output.
 */
export function decideInterrupts(
  queued: readonly MergedEvent[],
  policy: UrgencyPolicy,
  now: number,
): InterruptDecision {
  const interrupts: Interrupt[] = [];
  const heldBack: HeldBack[] = [];

  const issued: number[] = [...policy.priorInterrupts];
  let lastAt = issued.length > 0 ? Math.max(...issued) : Number.NEGATIVE_INFINITY;
  const threshold = urgencyRank[policy.interruptThreshold];

  for (const m of queued) {
    // Below threshold: not eligible to interrupt; its home is a page (not heldBack).
    if (urgencyRank[m.urgency] < threshold) continue;

    // Budget spent for today? The daily budget counts interrupts already issued
    // today (priorInterrupts) plus those issued in this run — a prior interrupt
    // spends the budget just as a fresh one does (one interrupt per window).
    if (issued.length >= policy.maxInterruptionsPerDay) {
      heldBack.push({ eventDedupeKey: m.dedupeKey, reason: "BUDGET_EXHAUSTED" });
      continue;
    }
    // Gap not yet elapsed since the previous interrupt?
    if (now - lastAt < policy.minGapMs) {
      heldBack.push({ eventDedupeKey: m.dedupeKey, reason: "GAP_NOT_ELAPSED" });
      continue;
    }
    // Interrupt.
    interrupts.push({ eventDedupeKey: m.dedupeKey, pageNumber: interruptPageNumber(m), at: now });
    issued.push(now);
    lastAt = now;
  }

  return { interrupts, heldBack };
}
