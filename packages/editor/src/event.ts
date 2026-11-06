/**
 * Event types and validation (REQ-EV-001..004).
 *
 * The desk never trusts raw input: agents hand events as JSON through MCP, so
 * validateEvent is a strict boundary. Every failure is a reason code; a bad event
 * never partially accepts, and never drops its siblings in the batch.
 */

import { type EditorError, type Result, err, ok } from "./errors.js";

export type Kind = "decision" | "money" | "overnight" | "people" | "shop" | "system";
export type Urgency = "low" | "normal" | "high" | "critical";
export type ColourKey = "red" | "green" | "yellow" | "cyan";

export const KINDS: readonly Kind[] = [
  "decision",
  "money",
  "overnight",
  "people",
  "shop",
  "system",
];
export const URGENCIES: readonly Urgency[] = ["low", "normal", "high", "critical"];
export const COLOUR_KEYS: readonly ColourKey[] = ["red", "green", "yellow", "cyan"];

/** low 0, normal 1, high 2, critical 3. */
export const urgencyRank: Record<Urgency, number> = {
  low: 0,
  normal: 1,
  high: 2,
  critical: 3,
};

export interface DecisionOption {
  readonly key: ColourKey;
  readonly label: string;
}

export interface DecisionRequest {
  readonly actionId: string;
  readonly prompt: string;
  readonly options: readonly DecisionOption[]; // ≤ 4
}

export interface AgentEvent {
  readonly id: string;
  readonly agent: string;
  readonly kind: Kind;
  readonly title: string;
  readonly body: string;
  readonly urgency: Urgency;
  readonly deadline: number | null; // epoch ms
  readonly dedupeKey: string;
  readonly receivedAt: number; // epoch ms, caller-supplied (determinism)
  readonly decision?: DecisionRequest;
}

function isString(v: unknown): v is string {
  return typeof v === "string";
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function validateDecision(raw: unknown): Result<DecisionRequest, EditorError> {
  if (raw === null || typeof raw !== "object") {
    return err("EVENT_BAD_DECISION", "decision must be an object");
  }
  const d = raw as Record<string, unknown>;
  if (!isString(d["actionId"])) {
    return err("EVENT_BAD_DECISION", "decision.actionId must be a string");
  }
  if (!isString(d["prompt"])) {
    return err("EVENT_BAD_DECISION", "decision.prompt must be a string");
  }
  const options = d["options"];
  if (!Array.isArray(options)) {
    return err("EVENT_BAD_DECISION", "decision.options must be an array");
  }
  if (options.length > 4) {
    return err("EVENT_BAD_DECISION", `decision.options has ${options.length} entries; max 4`);
  }
  const seen = new Set<string>();
  const parsed: DecisionOption[] = [];
  for (let i = 0; i < options.length; i++) {
    const opt = options[i] as Record<string, unknown> | null;
    if (opt === null || typeof opt !== "object") {
      return err("EVENT_BAD_DECISION", `decision.options[${i}] must be an object`);
    }
    const key = opt["key"];
    const label = opt["label"];
    if (!isString(key) || !COLOUR_KEYS.includes(key as ColourKey)) {
      return err("EVENT_BAD_DECISION", `decision.options[${i}].key must be a colour key`);
    }
    if (!isString(label)) {
      return err("EVENT_BAD_DECISION", `decision.options[${i}].label must be a string`);
    }
    if (seen.has(key)) {
      return err("EVENT_BAD_DECISION", `decision.options has duplicate colour key '${key}'`);
    }
    seen.add(key);
    parsed.push({ key: key as ColourKey, label });
  }
  return ok({ actionId: d["actionId"], prompt: d["prompt"], options: parsed });
}

/**
 * Validate one raw event into a typed AgentEvent, or a reason code.
 * Required string fields: id, agent, title, body, dedupeKey. Required number:
 * receivedAt. kind/urgency must be in their sets; deadline is null or finite.
 */
export function validateEvent(raw: unknown): Result<AgentEvent, EditorError> {
  if (raw === null || typeof raw !== "object") {
    return err("EVENT_MISSING_FIELD", "event must be an object");
  }
  const e = raw as Record<string, unknown>;

  for (const field of ["id", "agent", "title", "body", "dedupeKey"]) {
    if (!isString(e[field])) {
      return err("EVENT_MISSING_FIELD", `missing or non-string field '${field}'`);
    }
  }
  if (!isFiniteNumber(e["receivedAt"])) {
    return err("EVENT_MISSING_FIELD", "missing or non-numeric field 'receivedAt'");
  }

  const kind = e["kind"];
  if (!isString(kind) || !KINDS.includes(kind as Kind)) {
    return err("EVENT_BAD_KIND", `kind '${String(kind)}' is not one of ${KINDS.join(", ")}`);
  }

  const urgency = e["urgency"];
  if (!isString(urgency) || !URGENCIES.includes(urgency as Urgency)) {
    return err(
      "EVENT_BAD_URGENCY",
      `urgency '${String(urgency)}' is not one of ${URGENCIES.join(", ")}`,
    );
  }

  const deadline = e["deadline"];
  if (deadline !== null && !isFiniteNumber(deadline)) {
    return err("EVENT_MISSING_FIELD", "deadline must be null or a finite number");
  }

  let decision: DecisionRequest | undefined;
  if (e["decision"] !== undefined) {
    const dr = validateDecision(e["decision"]);
    if (!dr.ok) return dr;
    decision = dr.value;
  }

  const event: AgentEvent = {
    id: e["id"] as string,
    agent: e["agent"] as string,
    kind: kind as Kind,
    title: e["title"] as string,
    body: e["body"] as string,
    urgency: urgency as Urgency,
    deadline: deadline as number | null,
    dedupeKey: e["dedupeKey"] as string,
    receivedAt: e["receivedAt"] as number,
    ...(decision ? { decision } : {}),
  };
  return ok(event);
}
