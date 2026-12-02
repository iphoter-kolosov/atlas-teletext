/**
 * Limits, TTLs, and keys. The demo seal key is DISTINCT from the main key
 * (REQ-SAFE-007); demo channels never use the main key, and there are no
 * outbound network calls anywhere in the app.
 *
 * Secrets (REQ-SAFE-008): the main-channel token and the two seal-key seeds come
 * from the environment (`ATLAS_MAIN_TOKEN`, `ATLAS_MAIN_KEY`, `ATLAS_DEMO_KEY`).
 * Dev defaults exist ONLY for tests and local runs. When `NODE_ENV=production`
 * the process refuses to start if any of the three is missing, so the public
 * repository can never ship a real stand with a known token or key.
 */

import { createHash } from "node:crypto";

export interface Config {
  /** Token that authorises writes to the owner's main channel (REQ-SAFE-006). */
  readonly mainChannelToken: string;
  /** Server HMAC key for the main channel. */
  readonly mainKey: Uint8Array;
  readonly mainKeyId: string;
  /** Server HMAC key for anonymous/demo channels — distinct from the main key. */
  readonly demoKey: Uint8Array;
  readonly demoKeyId: string;
  /** Per-channel limits. */
  readonly maxPagesPerChannel: number;
  readonly maxPageBytes: number;
  readonly maxSubpages: number;
  /** Token-bucket rate limit: requests per window, and the window size. */
  readonly rateLimitPerWindow: number;
  readonly rateWindowMs: number;
  /** TTL for pages in anonymous channels (ms). */
  readonly anonPageTtlMs: number;
  /** Max concurrent MCP sessions over streamable HTTP (REQ-MCP-007). */
  readonly maxMcpSessions: number;
  /** Idle timeout for an MCP session before it is reaped (ms). */
  readonly mcpSessionIdleMs: number;
  /**
   * Path of the anonymised live-events JSONL file (env `LIVE_EVENTS_FILE`), or
   * undefined when Atlas Live is off air (live-show REQ-LIVE-029).
   */
  readonly liveEventsFile?: string;
}

/**
 * Derive a 32-byte HMAC key from a secret seed with SHA-256 (REQ-SAFE-008).
 * Replaces the earlier byte-smear `keyFrom`, whose output had little entropy and
 * was reversible from a few bytes. The digest is a fixed 32 bytes.
 */
function keyFrom(seed: string): Uint8Array {
  return new Uint8Array(createHash("sha256").update(seed, "utf8").digest());
}

/** Thrown at startup when a required production secret is missing (REQ-SAFE-008). */
export class MissingSecretError extends Error {
  readonly code = "MISSING_SECRET" as const;
  readonly missing: readonly string[];
  constructor(missing: readonly string[]) {
    super(
      `refusing to start in production: missing required secret(s) ${missing.join(", ")}. Set ATLAS_MAIN_TOKEN, ATLAS_MAIN_KEY and ATLAS_DEMO_KEY in the environment.`
    );
    this.missing = missing;
    this.name = "MissingSecretError";
  }
}

const DEV_MAIN_TOKEN = "atlas-main-dev-token";
const DEV_MAIN_SEED = "atlas-main-key-dev";
const DEV_DEMO_SEED = "atlas-demo-key-dev";

export function defaultConfig(env: NodeJS.ProcessEnv = {}): Config {
  const isProd = env.NODE_ENV === "production";

  if (isProd) {
    const missing: string[] = [];
    if (!env.ATLAS_MAIN_TOKEN) missing.push("ATLAS_MAIN_TOKEN");
    if (!env.ATLAS_MAIN_KEY) missing.push("ATLAS_MAIN_KEY");
    if (!env.ATLAS_DEMO_KEY) missing.push("ATLAS_DEMO_KEY");
    if (missing.length > 0) {
      throw new MissingSecretError(missing);
    }
  }

  // Dev defaults apply only outside production (tests and local runs).
  const mainToken = env.ATLAS_MAIN_TOKEN ?? DEV_MAIN_TOKEN;
  const mainSeed = env.ATLAS_MAIN_KEY ?? DEV_MAIN_SEED;
  const demoSeed = env.ATLAS_DEMO_KEY ?? DEV_DEMO_SEED;
  const liveFile = env.LIVE_EVENTS_FILE;

  return {
    mainChannelToken: mainToken,
    mainKey: keyFrom(mainSeed),
    mainKeyId: "main",
    demoKey: keyFrom(demoSeed),
    demoKeyId: "demo",
    maxPagesPerChannel: 64,
    maxPageBytes: 4096,
    maxSubpages: 16,
    rateLimitPerWindow: 60,
    rateWindowMs: 60_000,
    anonPageTtlMs: 15 * 60_000,
    maxMcpSessions: 64,
    mcpSessionIdleMs: 10 * 60_000,
    ...(liveFile !== undefined && liveFile.length > 0 ? { liveEventsFile: liveFile } : {}),
  };
}
