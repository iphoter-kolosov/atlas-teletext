/**
 * replay.ts — feed a scripted day through the editorial desk, deterministically.
 *
 * `replay` reads NO clock and uses NO randomness (REQ-SB-004): the only times it
 * uses are the events' own `receivedAt` values and `script.now`. The same script
 * therefore always produces the same desk result, the same interrupts, the same
 * counters, and (via the page builders) byte-identical pages (REQ-SB-006).
 *
 * The day is walked IN TIME (REQ-SB-019). The old code ran the whole day through
 * `runDesk` at a single `now` (`script.now`, the end of the day): every eligible
 * event competed at one instant, so the minimum gap blocked all but the first and
 * the day produced a single interruption. The fix walks the merged events in the
 * order they ARRIVE and decides each ONE at its own arrival time, carrying the
 * interrupts issued earlier forward as `priorInterrupts`. Each merged event is
 * decided exactly once (so a prior interrupt is never double-counted against the
 * budget), the gap and the budget play out across the day as they would live, and
 * the critical bypass (REQ-AB-006) reaches the owner even when the budget is spent
 * or the gap is open. Same input → same bytes (REQ-SB-006), because arrival order
 * is a total order (arrival time, then dedupeKey).
 */

import {
  type AgentEvent,
  type DeskResult,
  type HeldBack,
  type Interrupt,
  type MergedEvent,
  type UrgencyPolicy,
  decideInterrupts,
  mergeByDedupeKey,
  runDesk,
} from "@atlas/editor";
import type { TeletextPage } from "@atlas/teletext";
import { buildBeforeAfterPage, buildDayPage, buildRealWeekPage } from "./pages.js";
import type { RealWeek, ReplayScript } from "./script.js";

export interface ReplayResult {
  /** The sandbox pages 300, 301, 302 (in that order). */
  readonly pages: readonly TeletextPage[];
  /** Interruptions that passed the attention budget (the "after" set). */
  readonly interrupts: readonly Interrupt[];
  /** Would-be interruptions held by budget / gap / threshold. */
  readonly heldBack: readonly HeldBack[];
  /** Before: every accepted event is one interruption (the baseline). */
  readonly before: number;
  /** After: interruptions that actually passed the budget. */
  readonly after: number;
  /** Waited for the page: accepted events that did NOT interrupt (before - after). */
  readonly waited: number;
  /** The raw desk result at end of day (for tests and page layout). */
  readonly desk: DeskResult;
}

/** When a merged event first ARRIVED: the earliest receivedAt across its sources. */
function arrivalOf(m: MergedEvent, byId: Map<string, AgentEvent>): number {
  let earliest = Number.POSITIVE_INFINITY;
  for (const id of m.sourceIds) {
    const e = byId.get(id);
    if (e && e.receivedAt < earliest) earliest = e.receivedAt;
  }
  // Fall back to the merged (newest) time if a source id is somehow missing.
  return Number.isFinite(earliest) ? earliest : m.receivedAt;
}

/**
 * Walk the scripted day in arrival order. Each merged event is decided exactly
 * once, at its OWN arrival time, with the interrupts issued earlier carried forward
 * as `priorInterrupts`. Returns the interrupts (in the order they fired), the held
 * report, and a final end-of-day desk result for page layout and reachability tests.
 */
function walkDay(
  script: ReplayScript,
): { interrupts: Interrupt[]; heldBack: HeldBack[]; desk: DeskResult } {
  const byId = new Map<string, AgentEvent>();
  for (const e of script.events) byId.set(e.id, e);

  const merged = mergeByDedupeKey(script.events);

  // A total order on merged events by the moment they first arrived: arrival time
  // ascending, then dedupeKey ascending (dedupeKey is unique per merged event), so
  // the walk is deterministic and byte-stable (REQ-SB-006).
  const withArrival = merged.map((m) => ({ m, at: arrivalOf(m, byId) }));
  withArrival.sort((a, b) =>
    a.at !== b.at ? a.at - b.at : a.m.dedupeKey < b.m.dedupeKey ? -1 : a.m.dedupeKey > b.m.dedupeKey ? 1 : 0,
  );

  const priorInterrupts: number[] = [...script.policy.priorInterrupts];
  const interrupts: Interrupt[] = [];
  const heldBack: HeldBack[] = [];

  for (const { m, at } of withArrival) {
    // Decide THIS merged event at its own arrival time, carrying forward every
    // interrupt issued so far. A single-event queue means the editor decides it
    // exactly once; its budget/gap/critical rules (REQ-AB-002/006) do the work.
    const policy: UrgencyPolicy = { ...script.policy, priorInterrupts: [...priorInterrupts] };
    const r = decideInterrupts([m], policy, at);
    for (const it of r.interrupts) {
      interrupts.push(it);
      priorInterrupts.push(it.at);
    }
    for (const hb of r.heldBack) heldBack.push(hb);
  }

  // Final end-of-day desk pass over the WHOLE day at script.now. Used only for the
  // page layout and the test reachability check (its own interrupt decision is NOT
  // used — the walk above is the source of truth for interrupts/heldBack).
  const finalRun = runDesk(script.events, script.policy, script.now);
  if (!finalRun.ok) {
    throw new Error(`replay: runDesk failed — ${finalRun.error.code}: ${finalRun.error.reason}`);
  }

  return { interrupts, heldBack, desk: finalRun.value };
}

/**
 * Replay the scripted day. `realWeek` is used only for page 302 ("Real week"); it
 * is passed in so `replay` stays a pure function of its inputs.
 */
export function replay(script: ReplayScript, realWeek: RealWeek): ReplayResult {
  const { interrupts, heldBack, desk } = walkDay(script);

  // Before = accepted events (rejected ones were never valid interruptions).
  const before = script.events.length - desk.rejected.length;
  const after = interrupts.length;
  const waited = Math.max(0, before - after);

  const pages: TeletextPage[] = [
    buildDayPage(script),
    buildBeforeAfterPage(before, after, waited),
    buildRealWeekPage(realWeek),
  ];

  return {
    pages,
    interrupts,
    heldBack,
    before,
    after,
    waited,
    desk,
  };
}
