/**
 * mergeByDedupeKey (REQ-MG-001..004).
 *
 * Group accepted events by dedupeKey. Every reducer (max urgency, min deadline,
 * set-union of sourceIds, newest by (receivedAt, id)) is commutative and
 * associative with value-based tiebreaks, so merging is idempotent (E2) and
 * order-independent (E3) by construction — never a function of input position.
 */

import type { AgentEvent, DecisionRequest, Kind, Urgency } from "./event.js";
import { urgencyRank } from "./event.js";

export interface MergedEvent {
  readonly dedupeKey: string;
  readonly count: number;
  readonly kind: Kind;
  readonly title: string; // newest
  readonly body: string; // newest
  readonly urgency: Urgency; // highest
  readonly deadline: number | null; // earliest non-null, else null
  readonly receivedAt: number; // newest (for ordering stability)
  readonly sourceIds: readonly string[]; // every source id, sorted ascending
  readonly decision?: DecisionRequest; // from the newest event that had one
}

/** True when `a` is strictly newer than `b` by (receivedAt, then id ascending). */
function newer(a: AgentEvent, b: AgentEvent): boolean {
  if (a.receivedAt !== b.receivedAt) return a.receivedAt > b.receivedAt;
  return a.id > b.id;
}

export function mergeByDedupeKey(events: readonly AgentEvent[]): readonly MergedEvent[] {
  const groups = new Map<string, AgentEvent[]>();
  for (const e of events) {
    const g = groups.get(e.dedupeKey);
    if (g) g.push(e);
    else groups.set(e.dedupeKey, [e]);
  }

  const merged: MergedEvent[] = [];
  for (const [dedupeKey, group] of groups) {
    let newest = group[0] as AgentEvent;
    let newestWithDecision: AgentEvent | null = null;
    let topUrgency: Urgency = newest.urgency;
    let earliestDeadline: number | null = null;
    // A true set-union of source ids: an id identifies an event, so a repeated id
    // is the same source and must collapse. This keeps sourceIds a set (matching
    // this module's contract) and guarantees no id appears twice (property E1).
    const idSet = new Set<string>();

    for (const e of group) {
      idSet.add(e.id);
      if (newer(e, newest)) newest = e;
      if (urgencyRank[e.urgency] > urgencyRank[topUrgency]) topUrgency = e.urgency;
      if (e.deadline !== null) {
        earliestDeadline =
          earliestDeadline === null ? e.deadline : Math.min(earliestDeadline, e.deadline);
      }
      if (e.decision) {
        if (newestWithDecision === null || newer(e, newestWithDecision)) {
          newestWithDecision = e;
        }
      }
    }

    const ids = [...idSet].sort();
    merged.push({
      dedupeKey,
      // count reflects distinct source events (deduped by id), so re-merging an
      // already-merged set is idempotent (E2).
      count: ids.length,
      kind: newest.kind,
      title: newest.title,
      body: newest.body,
      urgency: topUrgency,
      deadline: earliestDeadline,
      receivedAt: newest.receivedAt,
      sourceIds: ids,
      ...(newestWithDecision?.decision ? { decision: newestWithDecision.decision } : {}),
    });
  }

  // Stable, value-based output order so the result itself is order-independent.
  merged.sort((a, b) => (a.dedupeKey < b.dedupeKey ? -1 : a.dedupeKey > b.dedupeKey ? 1 : 0));
  return merged;
}
