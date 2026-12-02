/**
 * phrases.ts — every word Atlas Live ever puts on a screen (REQ-LIVE-005/006).
 *
 * Nothing from the events file is rendered. The only data inserted into these
 * templates is an agent number (integer 1–99), a count (integer), and times
 * formatted by the page builders. Upper-case G0 only: letters, digits, space and
 * `. , : ! / - + ( )`. `{n}` is the single placeholder.
 */

import type { LiveKind, LivePhase } from "./contract.js";

export const N = "{n}";

/** AGENT 3 ASKS FOR A SIGNATURE, AGENT 12 DEPLOY DONE, AGENT 7 RAISED AN INCIDENT. */
export const EVENT_TEMPLATES: Record<LivePhase, Record<LiveKind, string>> = {
  asked: {
    signature: "AGENT {n} ASKS FOR A SIGNATURE",
    deploy: "AGENT {n} ASKS TO DEPLOY",
    job: "AGENT {n} ASKS ABOUT A JOB",
    incident: "AGENT {n} RAISED AN INCIDENT",
    night: "AGENT {n} NIGHT SHIFT QUESTION",
  },
  done: {
    signature: "AGENT {n} SIGNATURE DONE",
    deploy: "AGENT {n} DEPLOY DONE",
    job: "AGENT {n} JOB DONE",
    incident: "AGENT {n} INCIDENT CLOSED",
    night: "AGENT {n} NIGHT SHIFT DONE",
  },
};

export const KIND_LABEL: Record<LiveKind, string> = {
  signature: "SIGNATURE",
  deploy: "DEPLOY",
  job: "JOB",
  incident: "INCIDENT",
  night: "NIGHT",
};

export type Situation =
  | "offAir"
  | "critical"
  | "budgetSpent"
  | "waitingOne"
  | "waitingMany"
  | "night"
  | "quiet";

/** Atlas's lines (each at most 25 cells wide (40 minus the 15 reserved portrait columns), to fit right of the portrait). */
export const COMMENTS: Record<Situation, readonly string[]> = {
  offAir: ["I AM OFF AIR.", "DIAL 300 FOR A REPLAY", "OF A COMPANY DAY."],
  critical: ["CRITICAL! LOOK AT 401", "RIGHT NOW."],
  budgetSpent: ["INTERRUPTIONS SPENT FOR", "TODAY. THE REST WAITS."],
  waitingOne: ["ONE DECISION IS WAITING.", "TAKE YOUR TIME."],
  waitingMany: ["{n} DECISIONS WAITING.", "TAKE YOUR TIME."],
  night: ["GOOD NIGHT. I KEEP", "THE WATCH."],
  quiet: ["ALL QUIET. NOTHING", "NEEDS YOU RIGHT NOW."],
};

/** Static labels used by the page builders. */
export const TEXT = {
  agent: "AGENT",
  headerOn: "ATLAS LIVE - ON AIR",
  headerOff: "ATLAS LIVE - OFF AIR",
  header: "ATLAS LIVE",
  titleOn: "ON AIR",
  titleOff: "OFF AIR",
  boardLabel: "LIVE BOARD",
  boardEmpty: "NOTHING ON THE BOARD YET.",
  boardOff: "NO LIVE FEED RIGHT NOW.",
  waitingLabel: "WAITING:",
  overdueLabel: "OVERDUE:",
  meter: "INTERRUPTIONS TODAY",
  critical: "CRITICAL",
  criticalWhy: "CRITICAL GETS THROUGH",
  fastext: { red: "WAITING", green: "NUMBERS", yellow: "PRIVACY", cyan: "DAY" },
  waitingTitle: "DECISIONS WAITING:",
  due: "DUE",
  moreWaiting: "MORE WAITING",
  nothingWaiting: "NOTHING WAITS FOR YOU.",
  numbersTitle: "TODAY IN NUMBERS",
  kindHead: "KIND",
  askedHead: "ASKED",
  doneHead: "DONE",
  interruptions: "INTERRUPTIONS",
  of: "OF",
  heldBack: "HELD BACK",
  byHour: "BY HOUR",
  privacyTitle: "HOW WE KEEP THE OWNER PRIVATE",
  privacyLines: [
    "ONE WAY FEED: HOST TO THIS STAND.",
    "NOTHING GOES BACK TO THE HOST.",
    "",
    "ONLY 7 FIELDS ARE ALLOWED:",
    "VERSION, ID, AGENT NUMBER, KIND,",
    "PHASE, URGENCY AND TIME.",
    "",
    "TIME IS ROUNDED TO 15 MINUTES AND",
    "DELAYED 1 HOUR BEFORE THE FILE.",
    "",
    "NO NAMES. NO AMOUNTS. NO FREE TEXT.",
    "THIS STAND CHECKS EVERY LINE AGAIN.",
  ],
  accepted: "ACCEPTED:",
  rejected: "REJECTED LINES:",
  indexCaption: ["DIAL 400", "FOR ATLAS LIVE"],
  indexLabelOn: "Atlas Live (on air)",
  indexLabelOff: "Atlas Live (off air)",
} as const;

/**
 * Words that already exist on page 100 (engine.ts / editor layout). Page 100 is
 * checked against vocabulary() too, so these are listed here once.
 */
export const INDEX_BASE_TEXT: readonly string[] = [
  "100  ATLAS INDEX",
  "  ATLAS TELETEXT",
  "Decisions waiting",
  "Build status",
  "Connect your agent",
  "A day in the sandbox",
  "Before / after",
  "Real week",
  "Decisions",
  "Overnight",
  "Money",
];

/** Replace the placeholder with an integer. Throws on anything but an integer. */
function fill(template: string, n: number): string {
  if (!Number.isInteger(n) || n < 0) {
    throw new RangeError("template number must be a non-negative integer");
  }
  return template.split(N).join(String(n));
}

/** The one-line phrase for an event: only the tables and the agent number. */
export function eventPhrase(phase: LivePhase, kind: LiveKind, agent: number): string {
  if (!Number.isInteger(agent) || agent < 1 || agent > 99) {
    throw new RangeError("agent must be an integer 1-99");
  }
  return fill(EVENT_TEMPLATES[phase][kind], agent);
}

/** Atlas's comment lines for a situation; `count` fills `{n}` (open decisions). */
export function commentLines(situation: Situation, count: number): string[] {
  return COMMENTS[situation].map((line) => fill(line, Math.min(count, 99)));
}

function collect(value: unknown, out: string[]): void {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) collect(v, out);
  else if (typeof value === "object" && value !== null) {
    for (const v of Object.values(value)) collect(v, out);
  }
}

/** Every template string (with the placeholder still in it). */
export function allTemplates(): string[] {
  const out: string[] = [];
  collect(EVENT_TEMPLATES, out);
  collect(KIND_LABEL, out);
  collect(COMMENTS, out);
  collect(TEXT, out);
  return out;
}

/** Upper-case words of the template tables and of page 100's fixed text. */
export function vocabulary(): ReadonlySet<string> {
  const words = new Set<string>();
  for (const s of [...allTemplates(), ...INDEX_BASE_TEXT]) {
    for (const w of s.toUpperCase().match(/[A-Z]+/g) ?? []) words.add(w);
  }
  return words;
}
