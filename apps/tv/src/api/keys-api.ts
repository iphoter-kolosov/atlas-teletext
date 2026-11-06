/**
 * Decision key POST — the real sealed-decision endpoint.
 *
 * POST /api/decisions/:id with { key } (REQ-HTTP-002/004). On 200 the decision is
 * recorded; on a 4xx the server returns the SealReason, which we surface so the TV
 * can show its error indicator (tv-ui REQ-DECISION-002).
 *
 * The visitor's channel key is sent as `x-atlas-channel`. For a showcase decision
 * the server copies the action into the visitor's own channel on first press, so
 * one visitor's decision never changes what another visitor sees (REQ-SAFE-012).
 *
 * Fixture fallback (REQ-HTTP-003): when the server is absent — a network error, or
 * a 404 from the static fixture server that has no /api route — the press resolves
 * as accepted so the TV keeps working against fixtures with no backend.
 */

import { channelHeaders } from "./channel.js";

export type FastextKeyName = "red" | "green" | "yellow" | "cyan";

/** A demo-only press that mutates the amount so the old seal visibly dies. */
export const TAMPER_KEY = "tamper";

export type SealReason =
  | "SEAL_EXPIRED"
  | "SEAL_ALREADY_USED"
  | "SEAL_WRONG_KEY"
  | "SEAL_FIELD_CHANGED";

export interface KeyPressResult {
  /** True when the decision was recorded (200), or the server is absent (fixtures). */
  readonly ok: boolean;
  /** The decision state reported by the server, when present. */
  readonly state?: string;
  /** The seal reason on a 4xx rejection, for the error indicator. */
  readonly reason?: SealReason | string;
  /** True when no backend answered and the fixture fallback applied. */
  readonly fallback?: boolean;
}

/**
 * Record a Fastext key press on a decision.
 * @param decisionId The decision/action id (the `:id` path segment). The TV passes
 *   the actionId bound to the page; for the fixture stand this may be the page
 *   number. The server resolves it against the stored action.
 * @param key The colour of the key pressed, or the tamper demo key.
 */
export async function postKeyPress(
  decisionId: string,
  key: FastextKeyName | typeof TAMPER_KEY,
): Promise<KeyPressResult> {
  let response: Response;
  try {
    response = await fetch(`/api/decisions/${encodeURIComponent(decisionId)}`, {
      method: "POST",
      headers: channelHeaders({ "content-type": "application/json" }) ?? {
        "content-type": "application/json",
      },
      body: JSON.stringify({ key }),
    });
  } catch {
    // No backend reachable → fixture fallback.
    return { ok: true, fallback: true };
  }

  // The fixture server (Vite plugin) has no /api/decisions route and answers 404;
  // treat that as "server absent" and fall back so the fixtures keep working.
  if (response.status === 404) {
    return { ok: true, fallback: true };
  }

  let body: { state?: string; reason?: string } = {};
  try {
    body = (await response.json()) as { state?: string; reason?: string };
  } catch {
    body = {};
  }

  if (response.ok) {
    return { ok: true, state: body.state ?? "decided" };
  }
  return { ok: false, state: body.state, reason: body.reason };
}
