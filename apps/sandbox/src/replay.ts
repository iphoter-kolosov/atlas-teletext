/**
 * replay.ts — feed a scripted day through the editorial desk, deterministically.
 *
 * `replay` reads NO clock and uses NO randomness (REQ-SB-004): the only time it
 * uses is `script.now`, passed straight into `runDesk`. The same script therefore
 * always produces the same desk result, the same interrupts, the same counters,
 * and (via the page builders) byte-identical pages (REQ-SB-006).
 */

import {
  type DeskResult,
  type HeldBack,
  type Interrupt,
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
  /** The raw desk result (for tests and page 301). */
  readonly desk: DeskResult;
}

/**
 * Replay the scripted day. `realWeek` is used only for page 302 ("Real week"); it
 * is passed in so `replay` stays a pure function of its inputs.
 */
export function replay(script: ReplayScript, realWeek: RealWeek): ReplayResult {
  const result = runDesk(script.events, script.policy, script.now);
  if (!result.ok) {
    // A scripted day is authored; a total failure is a fixture bug, not runtime.
    throw new Error(`replay: runDesk failed — ${result.error.code}: ${result.error.reason}`);
  }
  const desk = result.value;

  // Before = accepted events (rejected ones were never valid interruptions).
  const before = script.events.length - desk.rejected.length;
  const after = desk.interrupts.length;

  const pages: TeletextPage[] = [
    buildDayPage(script),
    buildBeforeAfterPage(before, after, desk.heldBack.length),
    buildRealWeekPage(realWeek),
  ];

  return {
    pages,
    interrupts: desk.interrupts,
    heldBack: desk.heldBack,
    before,
    after,
    desk,
  };
}
