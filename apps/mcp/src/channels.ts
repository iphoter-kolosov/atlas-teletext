/**
 * channels.ts — demo safety: resolution, isolation, limits, TTL, token.
 *
 * - Resolution: a valid main-channel token → the main channel; anything else is
 *   bound to an anonymous channel keyed by the visitor's channel key (header
 *   `x-atlas-channel` / MCP `?channel=`) or, failing that, the session id.
 * - Showcase: a single read-only channel (`show`) holds the seed pages. Anyone
 *   may read it; nobody may write to it through the API (REQ-SAFE-009).
 * - Fallback read: an anonymous visitor reads their own channel first, then the
 *   showcase channel, so the seed pages are always visible (REQ-SAFE-010).
 * - Isolation: every store query is scoped by channelId (no cross-channel read).
 * - Limits: per-channel page count + byte size + subpages, and a token-bucket
 *   rate limit. Over-limit → LIMIT_EXCEEDED, never a crash.
 * - TTL: anon pages carry expiry = now + TTL; swept on read.
 * - Keys: the main and demo seal keys are distinct; demo channels never use the
 *   main key. No outbound network calls anywhere.
 *
 * Channel keys (REQ-SAFE-011) are NOT secrets of value: they grant access only
 * to that one anonymous sandbox channel, whose pages expire by TTL and are
 * subject to the per-channel limits. They identify a sandbox, they do not
 * authorise anything on the owner's real (main) channel.
 */

import type { Config } from "./config.js";
import { type ContractError, type Result, fail, ok } from "./errors.js";
import type { ChannelKind, Store } from "./store.js";

/** Fixed id of the read-only showcase channel that holds the seed pages. */
export const SHOWCASE_CHANNEL_ID = "show";

/**
 * Unambiguous channel-key alphabet (REQ-SAFE-011): no 0/O, 1/I/L, so a key read
 * off a screen cannot be mistyped. Keys are 4–6 of these characters.
 */
export const CHANNEL_KEY_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CHANNEL_KEY_RE = new RegExp(`^[${CHANNEL_KEY_ALPHABET}]{4,6}$`);

/** True if `key` is a well-formed channel key (4–6 chars, unambiguous alphabet). */
export function isValidChannelKey(key: string): boolean {
  return CHANNEL_KEY_RE.test(key);
}

export interface ResolvedChannel {
  readonly id: string;
  readonly kind: ChannelKind;
  readonly serverKey: Uint8Array;
  readonly keyId: string;
  /** Page TTL in ms, or null for the main channel (pages do not expire). */
  readonly ttlMs: number | null;
}

export interface ChannelRequest {
  /** The main-channel token, if provided. */
  readonly token?: string;
  /**
   * The visitor's channel key (header `x-atlas-channel`, or MCP `?channel=`).
   * When present and well-formed it names the anonymous channel to bind to, so a
   * judge's agent and the TV they watch share one sandbox.
   */
  readonly channelKey?: string;
  /** Session (HTTP) or connection (streamable HTTP) id, or "local" for stdio. */
  readonly sessionId?: string;
}

/** Simple in-memory token bucket per channel. */
export class Channels {
  private readonly config: Config;
  private readonly store: Store;
  private readonly buckets = new Map<string, number[]>();

  constructor(config: Config, store: Store) {
    this.config = config;
    this.store = store;
  }

  /** The id of the anonymous channel a request binds to (key first, then session). */
  anonChannelId(req: ChannelRequest): string {
    if (req.channelKey !== undefined && isValidChannelKey(req.channelKey)) {
      return `anon:${req.channelKey}`;
    }
    return `anon:${req.sessionId ?? "anon"}`;
  }

  /** Ensure and return the read-only showcase channel (demo seal key). */
  showcase(now: number): ResolvedChannel {
    this.store.ensureChannel(SHOWCASE_CHANNEL_ID, "showcase", now);
    return {
      id: SHOWCASE_CHANNEL_ID,
      kind: "showcase",
      serverKey: this.config.demoKey,
      keyId: this.config.demoKeyId,
      ttlMs: null,
    };
  }

  /**
   * Resolve a request to a channel. A valid token → the main channel; otherwise an
   * anonymous channel keyed by channel key or sessionId. A main-channel WRITE
   * without the token is refused by resolving to an anon channel instead.
   */
  resolve(req: ChannelRequest, now: number): ResolvedChannel {
    if (req.token !== undefined && req.token === this.config.mainChannelToken) {
      const id = "main";
      this.store.ensureChannel(id, "main", now);
      return {
        id,
        kind: "main",
        serverKey: this.config.mainKey,
        keyId: this.config.mainKeyId,
        ttlMs: null,
      };
    }
    const id = this.anonChannelId(req);
    this.store.ensureChannel(id, "anon", now);
    return {
      id,
      kind: "anon",
      serverKey: this.config.demoKey,
      keyId: this.config.demoKeyId,
      ttlMs: this.config.anonPageTtlMs,
    };
  }

  /**
   * Guard a write to the resolved channel. A main-channel target requires the
   * token to have been presented (resolution would have produced a main channel
   * only when the token matched), so reaching here with kind "main" is already
   * authorised. A request that *wanted* the main channel but lacked the token
   * resolves to an anon channel instead (REQ-SAFE-006), so no main write leaks.
   */
  requireMainToken(req: ChannelRequest): Result<true> {
    if (req.token !== undefined && req.token !== this.config.mainChannelToken) {
      return fail({ code: "TOKEN_REQUIRED", reason: "main-channel token is invalid" });
    }
    return ok(true);
  }

  /** Enforce the rate limit for a channel; returns an error when exceeded. */
  checkRate(channelId: string, now: number): Result<true> {
    const window = this.config.rateWindowMs;
    const limit = this.config.rateLimitPerWindow;
    const times = (this.buckets.get(channelId) ?? []).filter((t) => now - t < window);
    if (times.length >= limit) {
      return fail({
        code: "LIMIT_EXCEEDED",
        reason: `rate limit of ${limit} requests per ${window}ms exceeded`,
        limit: "rate",
      });
    }
    times.push(now);
    this.buckets.set(channelId, times);
    return ok(true);
  }

  /** Enforce size/count limits for a page about to be stored. */
  checkPageLimits(
    channel: ResolvedChannel,
    num: string,
    subpageCount: number,
    tti: string,
  ): Result<true> {
    if (tti.length > this.config.maxPageBytes) {
      return fail({
        code: "LIMIT_EXCEEDED",
        reason: `page exceeds ${this.config.maxPageBytes} bytes`,
        limit: "size",
      });
    }
    if (subpageCount > this.config.maxSubpages) {
      return fail({
        code: "LIMIT_EXCEEDED",
        reason: `page has ${subpageCount} subpages; max ${this.config.maxSubpages}`,
        limit: "subpages",
      });
    }
    // Count distinct page numbers already stored; a new number must fit the cap.
    const existing = this.store.countPages(channel.id);
    const alreadyHas = this.store.getPageSubpages(channel.id, num).length > 0;
    if (!alreadyHas && existing >= this.config.maxPagesPerChannel) {
      return fail({
        code: "LIMIT_EXCEEDED",
        reason: `channel already holds ${existing} pages; max ${this.config.maxPagesPerChannel}`,
        limit: "pages",
      });
    }
    return ok(true);
  }

  /** Expiry for a new page in this channel (null = never, for the main channel). */
  expiryFor(channel: ResolvedChannel, now: number): number | null {
    return channel.ttlMs === null ? null : now + channel.ttlMs;
  }

  /** Reclaim expired pages (called on read and on a timer). */
  sweep(now: number): number {
    return this.store.sweepExpiredPages(now);
  }
}

export type { ContractError };
