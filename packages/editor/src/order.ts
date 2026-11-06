/**
 * orderQueue (REQ-Q-001) — the total order for displaying merged events.
 *
 * Comparator, applied until one differs:
 *   1. deadline ascending, null last
 *   2. urgencyRank descending (critical > high > normal > low)
 *   3. receivedAt ascending
 *   4. dedupeKey ascending (final tiebreak → total order; dedupeKey is unique)
 */

import { urgencyRank } from "./event.js";
import type { MergedEvent } from "./merge.js";

export function compareMerged(a: MergedEvent, b: MergedEvent): number {
  // 1. deadline ascending, null last.
  if (a.deadline !== b.deadline) {
    if (a.deadline === null) return 1;
    if (b.deadline === null) return -1;
    return a.deadline - b.deadline;
  }
  // 2. urgency descending.
  const ur = urgencyRank[b.urgency] - urgencyRank[a.urgency];
  if (ur !== 0) return ur;
  // 3. receivedAt ascending.
  if (a.receivedAt !== b.receivedAt) return a.receivedAt - b.receivedAt;
  // 4. dedupeKey ascending.
  if (a.dedupeKey < b.dedupeKey) return -1;
  if (a.dedupeKey > b.dedupeKey) return 1;
  return 0;
}

export function orderQueue(merged: readonly MergedEvent[]): readonly MergedEvent[] {
  return [...merged].sort(compareMerged);
}
