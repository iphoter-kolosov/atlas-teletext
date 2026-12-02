/**
 * Live status of "Atlas Live" (tv-ui REQ-SHOW-009, 011, 012).
 *
 * Server contract (spec `live-show`):
 *   GET /api/live        → { onAir, accepted, rejected, version }   (404 / network error = off air)
 *   GET /api/live/stream → Server-Sent Events, each `data:` is the same JSON.
 *
 * "Off air" is an explicit result with a reason code, never a swallowed error.
 */

export const LIVE_STATUS_URL = "/api/live";
export const LIVE_STREAM_URL = "/api/live/stream";
/** Longest wait for GET /api/live before the TV loads page 100 (REQ-SHOW-012). */
export const DEFAULT_PAGE_TIMEOUT_MS = 800;

export interface LiveStatus {
  readonly onAir: boolean;
  readonly accepted: number;
  readonly rejected: number;
  readonly version: number;
}

export type OffReason = "http-404" | "http-error" | "network" | "bad-body" | "timeout";

export type LiveProbe =
  | { readonly kind: "live"; readonly status: LiveStatus }
  | { readonly kind: "off"; readonly reason: OffReason };

export type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>;

/** Strict shape check: no coercion of strings to numbers or booleans. */
export function parseLiveStatus(raw: unknown): LiveStatus | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  const { onAir, accepted, rejected, version } = o;
  if (typeof onAir !== "boolean") return null;
  if (typeof accepted !== "number" || !Number.isFinite(accepted)) return null;
  if (typeof rejected !== "number" || !Number.isFinite(rejected)) return null;
  if (typeof version !== "number" || !Number.isFinite(version)) return null;
  return { onAir, accepted, rejected, version };
}

export type LiveMessage =
  | { readonly ok: true; readonly status: LiveStatus }
  | { readonly ok: false; readonly reason: string };

/** Parse the `data:` text of one SSE message. */
export function parseLiveMessage(data: string): LiveMessage {
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return { ok: false, reason: "message is not valid JSON" };
  }
  const status = parseLiveStatus(raw);
  if (!status)
    return {
      ok: false,
      reason: "message has not the shape { onAir, accepted, rejected, version }",
    };
  return { ok: true, status };
}

async function requestStatus(fetchFn: FetchLike, signal: AbortSignal): Promise<LiveProbe> {
  let response: Response;
  try {
    response = await fetchFn(LIVE_STATUS_URL, { signal });
  } catch {
    return { kind: "off", reason: "network" };
  }
  if (response.status === 404) return { kind: "off", reason: "http-404" };
  if (!response.ok) return { kind: "off", reason: "http-error" };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { kind: "off", reason: "bad-body" };
  }
  const status = parseLiveStatus(body);
  return status ? { kind: "live", status } : { kind: "off", reason: "bad-body" };
}

/**
 * One GET /api/live. Resolves (never rejects) with the status or the reason it is off air.
 * The request is aborted when `timeoutMs` passes.
 */
export async function probeLive(
  fetchFn: FetchLike,
  timeoutMs: number = DEFAULT_PAGE_TIMEOUT_MS
): Promise<LiveProbe> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<LiveProbe>((resolve) => {
    timer = setTimeout(() => {
      resolve({ kind: "off", reason: "timeout" });
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([requestStatus(fetchFn, controller.signal), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** The first page: 400 when on air, otherwise 100 (REQ-SHOW-012). */
export function defaultPageFor(probe: LiveProbe): "400" | "100" {
  return probe.kind === "live" && probe.status.onAir ? "400" : "100";
}

/** Probe and decide in one step. */
export async function chooseDefaultPage(
  fetchFn: FetchLike,
  timeoutMs: number = DEFAULT_PAGE_TIMEOUT_MS
): Promise<"400" | "100"> {
  return defaultPageFor(await probeLive(fetchFn, timeoutMs));
}

/** Pages that change with the live show and are refreshed on a new version: 100 and 400–403. */
export function isLivePage(num: string | null): boolean {
  return num === "100" || num === "400" || num === "401" || num === "402" || num === "403";
}

/** REQ-SHOW-011: refresh only for a new `version` while a live page is displayed. */
export function shouldRefresh(
  currentNum: string | null,
  lastVersion: number | null,
  nextVersion: number
): boolean {
  return isLivePage(currentNum) && nextVersion !== lastVersion;
}
