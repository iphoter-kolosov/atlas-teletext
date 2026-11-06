import { describe, expect, it } from "vitest";
import { Channels } from "../src/channels.js";
import { defaultConfig } from "../src/config.js";
import { publishPage, readPageTti } from "../src/engine.js";
import { Store } from "../src/store.js";
import { anonCtx, freshEngine, MAIN_TOKEN } from "./helpers.js";

const validPage = (num: string) => ({ num, rows: [{ row: 1, cells: ["hello"] }] });

describe("channel isolation (REQ-SAFE-002)", () => {
  it("an anon channel cannot read another anon channel's page", () => {
    const engine = freshEngine();
    const now = 1000;
    publishPage(engine, validPage("200"), anonCtx("visitor-a", now));
    // Visitor A sees it; visitor B does not.
    expect(readPageTti(engine, "200", anonCtx("visitor-a", now))).not.toBeNull();
    expect(readPageTti(engine, "200", anonCtx("visitor-b", now))).toBeNull();
    // Nor is it visible on the main channel.
    expect(readPageTti(engine, "200", { token: MAIN_TOKEN, now })).toBeNull();
  });
});

describe("limits (REQ-SAFE-003)", () => {
  it("rejects an over-size page with LIMIT_EXCEEDED, no crash", () => {
    const config = { ...defaultConfig({}), maxPageBytes: 10 };
    const store = new Store(":memory:");
    const channels = new Channels(config, store);
    const engine = { store, channels, config };
    const r = publishPage(engine, validPage("200"), anonCtx("v", 1));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("LIMIT_EXCEEDED");
      expect(r.error.limit).toBe("size");
    }
  });

  it("rejects over the rate limit with LIMIT_EXCEEDED", () => {
    const config = { ...defaultConfig({}), rateLimitPerWindow: 2, rateWindowMs: 1000 };
    const store = new Store(":memory:");
    const channels = new Channels(config, store);
    const engine = { store, channels, config };
    expect(publishPage(engine, validPage("200"), anonCtx("v", 1)).ok).toBe(true);
    expect(publishPage(engine, validPage("201"), anonCtx("v", 1)).ok).toBe(true);
    const third = publishPage(engine, validPage("202"), anonCtx("v", 1));
    expect(third.ok).toBe(false);
    if (!third.ok) expect(third.error.code).toBe("LIMIT_EXCEEDED");
  });
});

describe("page TTL expiry (REQ-SAFE-004)", () => {
  it("an anon page is gone after its TTL", () => {
    const config = { ...defaultConfig({}), anonPageTtlMs: 100 };
    const store = new Store(":memory:");
    const channels = new Channels(config, store);
    const engine = { store, channels, config };
    publishPage(engine, validPage("200"), anonCtx("v", 0));
    expect(readPageTti(engine, "200", anonCtx("v", 50))).not.toBeNull();
    // After TTL, the read sweeps it.
    expect(readPageTti(engine, "200", anonCtx("v", 200))).toBeNull();
  });
});

describe("main-channel token (REQ-SAFE-006)", () => {
  it("a write without the token lands on an anon channel, not main", () => {
    const engine = freshEngine();
    const now = 5;
    // No token: resolves to anon; main channel stays empty.
    publishPage(engine, validPage("200"), anonCtx("anon-writer", now));
    expect(readPageTti(engine, "200", { token: MAIN_TOKEN, now })).toBeNull();
    // With the token: writes main, readable on main.
    publishPage(engine, validPage("300"), { token: MAIN_TOKEN, now });
    expect(readPageTti(engine, "300", { token: MAIN_TOKEN, now })).not.toBeNull();
  });

  it("the demo and main seal keys are distinct (REQ-SAFE-007)", () => {
    const config = defaultConfig({});
    expect(Buffer.from(config.demoKey)).not.toEqual(Buffer.from(config.mainKey));
    expect(config.demoKeyId).not.toBe(config.mainKeyId);
  });
});
