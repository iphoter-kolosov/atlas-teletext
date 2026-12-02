/**
 * contract.ts — the second privacy layer (live-show REQ-LIVE-001..004).
 *
 * The anonymiser on the host is not trusted: every line of LIVE_EVENTS_FILE is
 * re-validated here against an exact whitelist. A line that is not exactly the
 * contract yields null; nothing from it is kept.
 */

export const LIVE_KINDS = ["signature", "deploy", "job", "incident", "night"] as const;
export const LIVE_PHASES = ["asked", "done"] as const;
export const LIVE_URGENCIES = ["low", "normal", "high", "critical"] as const;

export type LiveKind = (typeof LIVE_KINDS)[number];
export type LivePhase = (typeof LIVE_PHASES)[number];
export type LiveUrgency = (typeof LIVE_URGENCIES)[number];

/** Longest accepted line, in characters (without the newline). */
export const LIVE_MAX_LINE = 200;
/** `at` must be a multiple of 15 minutes. */
export const LIVE_ROUND_MS = 900_000;

export interface LiveEvent {
  /** 8–16 lowercase hex. Used for dedupe only; never rendered. */
  readonly id: string;
  /** Agent number 1–99, re-formatted from the parsed match. */
  readonly agent: number;
  readonly kind: LiveKind;
  readonly phase: LivePhase;
  readonly urgency: LiveUrgency;
  /** Epoch ms, a multiple of 900000. */
  readonly at: number;
}

const KEYS = ["v", "id", "agent", "kind", "phase", "urgency", "at"] as const;
const ID_RE = /^[0-9a-f]{8,16}$/;
const AGENT_RE = /^Agent ([1-9]|[1-9][0-9])$/;

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Parse one line. Returns null unless the line is exactly the contract.
 * `now` is injectable so tests need no real clock.
 */
export function parseLiveLine(line: string, now: number = Date.now()): LiveEvent | null {
  if (typeof line !== "string" || line.length > LIVE_MAX_LINE) return null;

  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch (e) {
    if (e instanceof SyntaxError) return null;
    throw e;
  }
  if (!isPlainObject(raw)) return null;

  // Exactly the 7 keys: 7 own keys, all of them from the whitelist.
  if (Object.keys(raw).length !== KEYS.length) return null;
  for (const key of KEYS) {
    if (!Object.hasOwn(raw, key)) return null;
  }

  if (raw.v !== 1) return null;

  const id = raw.id;
  if (typeof id !== "string" || !ID_RE.test(id)) return null;

  const agentText = raw.agent;
  if (typeof agentText !== "string") return null;
  const match = AGENT_RE.exec(agentText);
  const agent = Number.parseInt(match?.[1] ?? "", 10);
  if (!Number.isInteger(agent)) return null;

  const kind = raw.kind;
  const phase = raw.phase;
  const urgency = raw.urgency;
  if (!isOneOf(LIVE_KINDS, kind)) return null;
  if (!isOneOf(LIVE_PHASES, phase)) return null;
  if (!isOneOf(LIVE_URGENCIES, urgency)) return null;

  const at = raw.at;
  if (typeof at !== "number" || !Number.isSafeInteger(at) || at <= 0) return null;
  if (at % LIVE_ROUND_MS !== 0) return null;
  if (at > now) return null;

  return { id, agent, kind, phase, urgency, at };
}
