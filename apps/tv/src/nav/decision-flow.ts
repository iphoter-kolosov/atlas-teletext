/**
 * decision-flow.ts — the sealed-decision press, kept pure and unit-testable.
 *
 * When the displayed page carries a decision, a colour key does NOT navigate; it
 * posts the decision's actionId (not the page number) with the chosen colour, and
 * the seal is re-verified on the server. This module turns a key press plus the
 * server's answer into the single result line the TV overlays on the page:
 *   - success  → the action word for the colour ("SIGNED", "LATER", …)
 *   - rejected → the seal failure reason ("SEAL EXPIRED", "SEAL ALREADY USED", …)
 * No reload: the caller overlays the returned line and repaints.
 */

import { type FastextKeyName, type KeyPressResult, postKeyPress } from "../api/keys-api.js";

/** Colour → the word shown when that key is accepted. */
const COLOUR_RESULT: Record<FastextKeyName, string> = {
  red: "SIGNED",
  green: "LATER",
  yellow: "SKIPPED",
  cyan: "CHOSEN",
};

/** Turn a seal reason code into a short, display-ready line (≤ 40 cells). */
export function reasonText(reason: string | undefined): string {
  switch (reason) {
    case "SEAL_EXPIRED":
      return "SEAL EXPIRED";
    case "SEAL_ALREADY_USED":
      return "SEAL ALREADY USED";
    case "SEAL_WRONG_KEY":
      return "SEAL WRONG KEY";
    case "SEAL_FIELD_CHANGED":
      return "SEAL BROKEN: FIELD CHANGED";
    case undefined:
      return "SEAL REJECTED";
    default:
      return `SEAL REJECTED: ${reason}`.slice(0, 40);
  }
}

export interface DecisionOutcome {
  /** True when the decision was recorded (or the fixture fallback applied). */
  readonly ok: boolean;
  /** The single result line to overlay on the page. */
  readonly text: string;
}

/** Map a key-press API result into the result line to display. */
export function outcomeFrom(key: FastextKeyName, result: KeyPressResult): DecisionOutcome {
  if (result.ok) {
    return { ok: true, text: COLOUR_RESULT[key] };
  }
  return { ok: false, text: reasonText(result.reason) };
}

/**
 * Post a decision press for `actionId` with the chosen colour and return the
 * result line. The actionId — never the page number — is what the server verifies.
 */
export async function pressDecision(
  actionId: string,
  key: FastextKeyName,
): Promise<DecisionOutcome> {
  const result = await postKeyPress(actionId, key);
  return outcomeFrom(key, result);
}
