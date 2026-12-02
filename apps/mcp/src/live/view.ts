/**
 * view.ts — everything a live page needs, as one pure value (REQ-LIVE-019, 021).
 */

import {
  MAX_INTERRUPTIONS_PER_DAY,
  type OpenAsk,
  computeBudget,
  uniqueByIdPhase,
} from "./budget.js";
import { LIVE_KINDS, type LiveEvent, type LiveKind } from "./contract.js";
import type { Situation } from "./phrases.js";
import { budapestDayStart, budapestHour, isNight } from "./time.js";

export const BOARD_SIZE = 6;

export interface LiveInput {
  readonly events: readonly LiveEvent[];
  readonly onAir: boolean;
  readonly accepted: number;
  readonly rejected: number;
  readonly now: number;
}

export interface TodayNumbers {
  readonly asked: Readonly<Record<LiveKind, number>>;
  readonly done: Readonly<Record<LiveKind, number>>;
  /** Events per Budapest hour 0–23 (asked + done). */
  readonly hourly: readonly number[];
  readonly interruptions: number;
  readonly heldBack: number;
}

export interface LiveView {
  readonly onAir: boolean;
  readonly accepted: number;
  readonly rejected: number;
  readonly now: number;
  /** Last events, newest first (at most BOARD_SIZE). */
  readonly board: readonly LiveEvent[];
  readonly open: readonly OpenAsk[];
  readonly overdue: number;
  readonly criticalOpen: boolean;
  readonly today: TodayNumbers;
  readonly interruptionsToday: number;
  readonly budget: number;
  readonly situation: Situation;
}

function zeroByKind(): Record<LiveKind, number> {
  const out = {} as Record<LiveKind, number>;
  for (const k of LIVE_KINDS) out[k] = 0;
  return out;
}

/** First match wins: off air, critical open, budget spent, waiting, night, quiet. */
export function situationOf(
  onAir: boolean,
  criticalOpen: boolean,
  interruptionsToday: number,
  waiting: number,
  now: number
): Situation {
  if (!onAir) return "offAir";
  if (criticalOpen) return "critical";
  if (interruptionsToday >= MAX_INTERRUPTIONS_PER_DAY) return "budgetSpent";
  if (waiting === 1) return "waitingOne";
  if (waiting > 1) return "waitingMany";
  if (isNight(now)) return "night";
  return "quiet";
}

export function buildLiveView(input: LiveInput): LiveView {
  const { now } = input;
  const dayStart = budapestDayStart(now);
  const unique = uniqueByIdPhase(input.events);
  const budget = computeBudget(input.events, now);

  const asked = zeroByKind();
  const done = zeroByKind();
  const hourly = new Array<number>(24).fill(0);
  for (const e of unique) {
    if (e.at < dayStart) continue;
    if (e.phase === "asked") asked[e.kind] += 1;
    else done[e.kind] += 1;
    const h = budapestHour(e.at);
    hourly[h] = (hourly[h] ?? 0) + 1;
  }

  const interruptions = budget.interrupts.filter((i) => i.at >= dayStart).length;
  const heldBack = budget.heldBackAt.filter((t) => t >= dayStart).length;

  const board = [...unique]
    .sort(
      (a, b) =>
        b.at - a.at ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) ||
        (a.phase < b.phase ? -1 : a.phase > b.phase ? 1 : 0)
    )
    .slice(0, BOARD_SIZE);

  const overdue = budget.open.filter((o) => o.overdue).length;
  const criticalOpen = budget.open.some((o) => o.urgency === "critical");

  return {
    onAir: input.onAir,
    accepted: input.accepted,
    rejected: input.rejected,
    now,
    board,
    open: budget.open,
    overdue,
    criticalOpen,
    today: { asked, done, hourly, interruptions, heldBack },
    interruptionsToday: interruptions,
    budget: MAX_INTERRUPTIONS_PER_DAY,
    situation: situationOf(input.onAir, criticalOpen, interruptions, budget.open.length, now),
  };
}
