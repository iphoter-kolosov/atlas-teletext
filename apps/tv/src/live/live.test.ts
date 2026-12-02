/**
 * T-SHOW-02 (REQ-SHOW-011, REQ-SHOW-012): live status parsing, default page choice with a fake fetch and
 * fake timers, and the live-refresh rule.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_PAGE_TIMEOUT_MS,
  type LiveProbe,
  chooseDefaultPage,
  defaultPageFor,
  isLivePage,
  parseLiveMessage,
  parseLiveStatus,
  probeLive,
  shouldRefresh,
} from "./live.js";

const STATUS = { onAir: true, accepted: 12, rejected: 3, version: 7 };

/** A fetch that answers with `body` and `status` after `delayMs` (0 = next microtask). */
function fakeFetch(opts: {
  status?: number;
  body?: unknown;
  delayMs?: number;
  reject?: boolean;
  text?: string;
}) {
  const calls: Array<{ url: string; signal: AbortSignal | undefined }> = [];
  const fn = vi.fn((url: string, init?: { signal?: AbortSignal }) => {
    calls.push({ url, signal: init?.signal });
    return new Promise<Response>((resolve, reject) => {
      const answer = (): void => {
        if (opts.reject === true) {
          reject(new TypeError("Failed to fetch"));
          return;
        }
        const status = opts.status ?? 200;
        resolve({
          ok: status >= 200 && status < 300,
          status,
          json: async () => {
            if (opts.text !== undefined) return JSON.parse(opts.text);
            return opts.body;
          },
        } as unknown as Response);
      };
      if (opts.delayMs === undefined) answer();
      else setTimeout(answer, opts.delayMs);
    });
  });
  return { fn, calls };
}

describe("parseLiveStatus", () => {
  it("accepts the contract shape", () => {
    expect(parseLiveStatus(STATUS)).toEqual(STATUS);
  });

  it("rejects wrong types and missing fields (no coercion)", () => {
    expect(parseLiveStatus(null)).toBeNull();
    expect(parseLiveStatus("x")).toBeNull();
    expect(parseLiveStatus({ ...STATUS, onAir: "true" })).toBeNull();
    expect(parseLiveStatus({ ...STATUS, version: "7" })).toBeNull();
    expect(parseLiveStatus({ onAir: true, accepted: 1, rejected: 0 })).toBeNull();
    expect(parseLiveStatus({ ...STATUS, accepted: Number.NaN })).toBeNull();
  });
});

describe("parseLiveMessage", () => {
  it("parses a JSON message", () => {
    expect(parseLiveMessage(JSON.stringify(STATUS))).toEqual({ ok: true, status: STATUS });
  });

  it("reports a reason for bad JSON and for a bad shape", () => {
    const badJson = parseLiveMessage("{nope");
    expect(badJson.ok).toBe(false);
    const badShape = parseLiveMessage('{"onAir":1}');
    expect(badShape.ok).toBe(false);
    if (!badJson.ok) expect(badJson.reason).toMatch(/JSON/);
    if (!badShape.ok) expect(badShape.reason).toMatch(/shape/);
  });
});

describe("defaultPageFor", () => {
  it("onAir → 400; off air, any failure → 100", () => {
    expect(defaultPageFor({ kind: "live", status: STATUS })).toBe("400");
    expect(defaultPageFor({ kind: "live", status: { ...STATUS, onAir: false } })).toBe("100");
    const reasons = ["http-404", "http-error", "network", "bad-body", "timeout"] as const;
    for (const reason of reasons) {
      const probe: LiveProbe = { kind: "off", reason };
      expect(defaultPageFor(probe)).toBe("100");
    }
  });
});

describe("probeLive / chooseDefaultPage (fake fetch, fake timers)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("the timeout is 800 ms", () => {
    expect(DEFAULT_PAGE_TIMEOUT_MS).toBe(800);
  });

  it("on air → 400, and asks GET /api/live exactly once", async () => {
    const f = fakeFetch({ body: STATUS });
    const page = await chooseDefaultPage(f.fn);
    expect(page).toBe("400");
    expect(f.calls.map((c) => c.url)).toEqual(["/api/live"]);
  });

  it("off air → 100", async () => {
    const f = fakeFetch({ body: { ...STATUS, onAir: false } });
    expect(await chooseDefaultPage(f.fn)).toBe("100");
  });

  it("404 → 100 with reason http-404", async () => {
    const f = fakeFetch({ status: 404, body: {} });
    expect(await probeLive(f.fn)).toEqual({ kind: "off", reason: "http-404" });
    expect(await chooseDefaultPage(fakeFetch({ status: 404 }).fn)).toBe("100");
  });

  it("500 → 100 with reason http-error", async () => {
    expect(await probeLive(fakeFetch({ status: 500 }).fn)).toEqual({
      kind: "off",
      reason: "http-error",
    });
  });

  it("network error → 100 with reason network", async () => {
    const f = fakeFetch({ reject: true });
    expect(await probeLive(f.fn)).toEqual({ kind: "off", reason: "network" });
    expect(await chooseDefaultPage(fakeFetch({ reject: true }).fn)).toBe("100");
  });

  it("a body that is not JSON or not the contract → 100 with reason bad-body", async () => {
    expect(await probeLive(fakeFetch({ text: "<html>" }).fn)).toEqual({
      kind: "off",
      reason: "bad-body",
    });
    expect(await probeLive(fakeFetch({ body: { onAir: true } }).fn)).toEqual({
      kind: "off",
      reason: "bad-body",
    });
  });

  it("an answer after 500 ms still counts", async () => {
    const f = fakeFetch({ body: STATUS, delayMs: 500 });
    const p = chooseDefaultPage(f.fn);
    await vi.advanceTimersByTimeAsync(500);
    expect(await p).toBe("400");
  });

  it("an answer slower than 800 ms is too late → 100, and the request is aborted", async () => {
    const f = fakeFetch({ body: STATUS, delayMs: 900 });
    const p = chooseDefaultPage(f.fn);
    await vi.advanceTimersByTimeAsync(800);
    expect(await p).toBe("100");
    expect(f.calls[0]?.signal?.aborted).toBe(true);
  });

  it("a fetch that never answers → 100 after exactly 800 ms, not before", async () => {
    const never = vi.fn(() => new Promise<Response>(() => {}));
    let result: string | null = null;
    void chooseDefaultPage(never).then((v) => {
      result = v;
    });
    await vi.advanceTimersByTimeAsync(799);
    expect(result).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(result).toBe("100");
  });

  it("leaves no timer behind after a fast answer", async () => {
    const f = fakeFetch({ body: STATUS });
    await probeLive(f.fn);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("isLivePage / shouldRefresh (REQ-SHOW-011)", () => {
  it("only 100 and 400–403 are live pages", () => {
    for (const n of ["100", "400", "401", "402", "403"]) expect(isLivePage(n)).toBe(true);
    for (const n of ["101", "150", "200", "300", "404", "399", "888", "000", ""])
      expect(isLivePage(n)).toBe(false);
    expect(isLivePage(null)).toBe(false);
  });

  it("refreshes only on a new version AND a live page", () => {
    expect(shouldRefresh("400", 7, 8)).toBe(true);
    expect(shouldRefresh("100", 7, 8)).toBe(true);
    expect(shouldRefresh("403", null, 1)).toBe(true); // first message, nothing seen yet
    expect(shouldRefresh("400", 8, 8)).toBe(false); // same version
    expect(shouldRefresh("101", 7, 8)).toBe(false); // not a live page
    expect(shouldRefresh(null, 7, 8)).toBe(false);
  });
});
