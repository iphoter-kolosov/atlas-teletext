/**
 * Decision metadata fetch — tells the TV whether a displayed page carries a
 * decision, and if so the actionId to POST and the short seal code shown on it.
 *
 * GET /api/decisions/:num → { actionId, sealCode, state, chosenKey } | 204 | 404
 *
 * No silent fallbacks that hide a real decision: a 204 No Content (the server's
 * answer for "no decision"; it sends no body and the browser logs no error), a 404
 * (older servers, or the fixture server, which has no /api route) both mean "no
 * decision for this page", so the TV treats the page as an ordinary page. A network
 * error returns null for the same reason — the page still displays; only the
 * sealed-key behaviour is unavailable.
 *
 * Sends the visitor's channel key as `x-atlas-channel` so the lookup resolves in
 * the visitor's own sandbox (with the server's showcase fallback for the seeds).
 */

import { channelHeaders } from "./channel.js";

export type DecisionMetaState = "unknown" | "pending" | "decided" | "expired" | "broken";

export interface DecisionMeta {
  readonly actionId: string;
  readonly sealCode: string;
  readonly state: DecisionMetaState;
  readonly chosenKey: string | null;
}

function isDecisionMeta(v: unknown): v is DecisionMeta {
  if (v === null || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return typeof o.actionId === "string" && typeof o.sealCode === "string";
}

/**
 * Fetch decision metadata for a page number. Returns null when the page carries
 * no decision (204 or 404) or no backend answered.
 */
export async function fetchDecisionMeta(num: string): Promise<DecisionMeta | null> {
  let response: Response;
  try {
    const headers = channelHeaders();
    const path = `/api/decisions/${encodeURIComponent(num)}`;
    response = headers ? await fetch(path, { headers }) : await fetch(path);
  } catch {
    return null; // no backend → ordinary page
  }

  // 204 has no body to parse: same meaning as 404, "no decision".
  if (response.status === 204) return null;

  if (!response.ok) {
    // 404 from the real server, or any status from the fixture server.
    return null;
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return null;
  }

  return isDecisionMeta(body) ? body : null;
}
