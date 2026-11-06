/**
 * Limits, TTLs, and keys. The demo seal key is DISTINCT from the main key
 * (REQ-SAFE-007); demo channels never use the main key, and there are no
 * outbound network calls anywhere in the app.
 */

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
}

function keyFrom(seed: string): Uint8Array {
  // Deterministic 32-byte key from a seed string. For the demo stand only — a
  // real deployment supplies keys from the environment / a secret store.
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    bytes[i] = (seed.charCodeAt(i % seed.length) + i * 7) & 0xff;
  }
  return bytes;
}

export function defaultConfig(env: NodeJS.ProcessEnv = {}): Config {
  const mainToken = env["ATLAS_MAIN_TOKEN"] ?? "atlas-main-dev-token";
  const mainSeed = env["ATLAS_MAIN_KEY"] ?? "atlas-main-key-dev";
  const demoSeed = env["ATLAS_DEMO_KEY"] ?? "atlas-demo-key-dev";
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
  };
}
