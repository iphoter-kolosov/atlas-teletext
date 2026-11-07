/**
 * script.ts — the two fixture shapes and their pure loaders.
 *
 * `ReplayScript` is the scripted FICTIONAL day fed to the desk; `RealWeek` is the
 * real anonymised daily totals (immutable, never editor output). Both loaders are
 * pure: they take already-parsed JSON and validate it, so `replay` and the page
 * builders never touch the filesystem. Only `export.ts`/`index.ts` read files.
 *
 * Source of truth for the event shape: packages/editor REQ-EV-001 (`validateEvent`).
 */

import { type AgentEvent, type UrgencyPolicy, validateEvent } from "@atlas/editor";

/** The scripted, FICTIONAL day. `fictional` must be true (REQ-SB-003). */
export interface ReplayScript {
  readonly fictional: true;
  readonly label: string;
  readonly dayStart: number; // epoch ms, 00:00 of the scripted day
  readonly now: number; // epoch ms, the fixed "current time" of the replay
  readonly policy: UrgencyPolicy;
  readonly events: readonly AgentEvent[];
}

/** One day of real anonymised totals (REQ-SB-001). Read-only; never mutated. */
export interface RealDay {
  readonly day: string;
  readonly signatureRequests: number;
  readonly byKind: Readonly<Record<string, number>>;
  readonly maxRepeatsOfOneAction: number;
  readonly humanHandCalls: number;
  readonly secretAsks: number;
  readonly emptyAgentAsks: number;
}

export interface RealWeek {
  readonly source: string;
  readonly days: readonly RealDay[];
}

export class ScriptError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "ScriptError";
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object";
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function parsePolicy(raw: unknown): UrgencyPolicy {
  if (!isObject(raw)) throw new ScriptError("SCRIPT_BAD_POLICY", "policy must be an object");
  const {
    maxInterruptionsPerDay,
    interruptThreshold,
    minGapMs,
    dayStart,
    priorInterrupts,
  } = raw;
  if (!Number.isInteger(maxInterruptionsPerDay)) {
    throw new ScriptError("SCRIPT_BAD_POLICY", "policy.maxInterruptionsPerDay must be an integer");
  }
  if (typeof interruptThreshold !== "string") {
    throw new ScriptError("SCRIPT_BAD_POLICY", "policy.interruptThreshold must be a string");
  }
  if (!isFiniteNumber(minGapMs)) {
    throw new ScriptError("SCRIPT_BAD_POLICY", "policy.minGapMs must be a number");
  }
  if (!isFiniteNumber(dayStart)) {
    throw new ScriptError("SCRIPT_BAD_POLICY", "policy.dayStart must be a number");
  }
  const prior = Array.isArray(priorInterrupts) ? priorInterrupts : [];
  if (!prior.every(isFiniteNumber)) {
    throw new ScriptError("SCRIPT_BAD_POLICY", "policy.priorInterrupts must be numbers");
  }
  return {
    maxInterruptionsPerDay: maxInterruptionsPerDay as number,
    interruptThreshold: interruptThreshold as UrgencyPolicy["interruptThreshold"],
    minGapMs: minGapMs as number,
    dayStart: dayStart as number,
    priorInterrupts: prior as number[],
  };
}

/**
 * Validate and type a raw scripted day. Rejects a day not labelled `fictional`
 * (REQ-SB-003) and any event the editor's `validateEvent` rejects — a scripted
 * day is authored, so a bad event is a fixture bug, surfaced with its reason code.
 */
export function loadScript(raw: unknown): ReplayScript {
  if (!isObject(raw)) throw new ScriptError("SCRIPT_BAD", "script must be an object");
  if (raw["fictional"] !== true) {
    throw new ScriptError(
      "SCRIPT_NOT_FICTIONAL",
      "script must be labelled fictional (fictional: true) so it is never mistaken for real totals",
    );
  }
  if (typeof raw["label"] !== "string") {
    throw new ScriptError("SCRIPT_BAD", "script.label must be a string");
  }
  if (!isFiniteNumber(raw["dayStart"])) {
    throw new ScriptError("SCRIPT_BAD", "script.dayStart must be a number");
  }
  if (!isFiniteNumber(raw["now"])) {
    throw new ScriptError("SCRIPT_BAD", "script.now must be a number");
  }
  const policy = parsePolicy(raw["policy"]);
  const rawEvents = raw["events"];
  if (!Array.isArray(rawEvents)) {
    throw new ScriptError("SCRIPT_BAD", "script.events must be an array");
  }
  const events: AgentEvent[] = [];
  for (let i = 0; i < rawEvents.length; i++) {
    const r = validateEvent(rawEvents[i]);
    if (!r.ok) {
      throw new ScriptError(
        r.error.code,
        `script.events[${i}] is invalid: ${r.error.reason}`,
      );
    }
    events.push(r.value);
  }
  return {
    fictional: true,
    label: raw["label"] as string,
    dayStart: raw["dayStart"] as number,
    now: raw["now"] as number,
    policy,
    events,
  };
}

/** Validate and type the real week fixture (REQ-SB-001). Never mutates the input. */
export function loadRealWeek(raw: unknown): RealWeek {
  if (!isObject(raw)) throw new ScriptError("REAL_BAD", "real week must be an object");
  if (typeof raw["source"] !== "string") {
    throw new ScriptError("REAL_BAD", "real week source must be a string");
  }
  const rawDays = raw["days"];
  if (!Array.isArray(rawDays)) {
    throw new ScriptError("REAL_BAD", "real week days must be an array");
  }
  const days: RealDay[] = rawDays.map((d, i) => {
    if (!isObject(d)) throw new ScriptError("REAL_BAD", `days[${i}] must be an object`);
    const byKind = isObject(d["byKind"]) ? (d["byKind"] as Record<string, number>) : {};
    return {
      day: String(d["day"] ?? ""),
      signatureRequests: Number(d["signatureRequests"] ?? 0),
      byKind,
      maxRepeatsOfOneAction: Number(d["maxRepeatsOfOneAction"] ?? 0),
      humanHandCalls: Number(d["humanHandCalls"] ?? 0),
      secretAsks: Number(d["secretAsks"] ?? 0),
      emptyAgentAsks: Number(d["emptyAgentAsks"] ?? 0),
    };
  });
  return { source: raw["source"] as string, days };
}
