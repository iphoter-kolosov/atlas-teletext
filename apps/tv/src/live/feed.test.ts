/**
 * T-SHOW-03 (REQ-SHOW-008…011): lamp state and live refresh from SSE messages, with a fake EventSource.
 */
import { describe, expect, it, vi } from "vitest";
import { LiveFeed, type LiveSource } from "./feed.js";
import { Lamp } from "./lamp.js";
import { LIVE_STREAM_URL } from "./live.js";

class FakeSource implements LiveSource {
  closed = false;
  private _message: ((data: string) => void) | null = null;
  private _error: (() => void) | null = null;
  constructor(readonly url: string) {}
  onMessage(callback: (data: string) => void): void {
    this._message = callback;
  }
  onError(callback: () => void): void {
    this._error = callback;
  }
  close(): void {
    this.closed = true;
  }
  push(data: unknown): void {
    this._message?.(typeof data === "string" ? data : JSON.stringify(data));
  }
  fail(): void {
    this._error?.();
  }
}

const status = (over: Partial<{ onAir: boolean; version: number }> = {}) => ({
  onAir: true,
  accepted: 1,
  rejected: 0,
  version: 1,
  ...over,
});

function setup(opts: {
  page: string | null;
  initialVersion?: number | null;
  lang?: "en" | "ru" | "hu";
}) {
  const sources: FakeSource[] = [];
  const lamp = new Lamp(opts.lang ?? "en");
  const refresh = vi.fn<(num: string) => void>();
  const warn = vi.fn<(message: string) => void>();
  let page = opts.page;
  const feed = new LiveFeed({
    open: (url) => {
      const s = new FakeSource(url);
      sources.push(s);
      return s;
    },
    lamp,
    currentPageNum: () => page,
    refresh,
    initialVersion: opts.initialVersion ?? null,
    warn,
  });
  feed.start();
  const source = sources[0];
  if (!source) throw new Error("feed did not open a source");
  return {
    feed,
    source,
    sources,
    lamp,
    refresh,
    warn,
    goTo: (n: string | null) => {
      page = n;
    },
  };
}

describe("Lamp", () => {
  it("is dark and named 'Off air' at the start; role=status", () => {
    const lamp = new Lamp("en");
    expect(lamp.el.getAttribute("role")).toBe("status");
    expect(lamp.el.dataset.on).toBe("false");
    expect(lamp.el.classList.contains("on-air-lamp--on")).toBe(false);
    expect(lamp.el.getAttribute("aria-label")).toBe("Off air");
    expect(lamp.el.textContent).toBe("ON AIR");
  });

  it("lit: class, data-on and the aria-label follow the state", () => {
    const lamp = new Lamp("en");
    lamp.set(true);
    expect(lamp.onAir).toBe(true);
    expect(lamp.el.dataset.on).toBe("true");
    expect(lamp.el.classList.contains("on-air-lamp--on")).toBe(true);
    expect(lamp.el.getAttribute("aria-label")).toBe("On air");
    lamp.set(false);
    expect(lamp.el.getAttribute("aria-label")).toBe("Off air");
  });

  it("the aria-label follows the interface language (EN, RU, HU)", () => {
    const lamp = new Lamp("en");
    lamp.set(true);
    lamp.setLang("ru");
    expect(lamp.el.getAttribute("aria-label")).toBe("В эфире");
    lamp.setLang("hu");
    expect(lamp.el.getAttribute("aria-label")).toBe("Adásban");
    lamp.set(false);
    expect(lamp.el.getAttribute("aria-label")).toBe("Nincs adásban");
  });
});

describe("LiveFeed — lamp from SSE messages (REQ-SHOW-009)", () => {
  it("opens /api/live/stream exactly once, even if started twice", () => {
    const { feed, sources, source } = setup({ page: "100" });
    feed.start();
    expect(sources).toHaveLength(1);
    expect(source.url).toBe(LIVE_STREAM_URL);
    expect(LIVE_STREAM_URL).toBe("/api/live/stream");
  });

  it("lights and darkens the lamp from onAir", () => {
    const { source, lamp } = setup({ page: "101" });
    source.push(status({ onAir: true, version: 1 }));
    expect(lamp.onAir).toBe(true);
    source.push(status({ onAir: false, version: 2 }));
    expect(lamp.onAir).toBe(false);
    source.push(status({ onAir: true, version: 3 }));
    expect(lamp.el.dataset.on).toBe("true");
  });

  it("a stream error darkens the lamp; the next message lights it again", () => {
    const { source, lamp } = setup({ page: "101" });
    source.push(status({ onAir: true }));
    source.fail();
    expect(lamp.onAir).toBe(false);
    source.push(status({ onAir: true, version: 2 }));
    expect(lamp.onAir).toBe(true);
  });

  it("an unusable message is ignored with a warning and leaves the lamp alone", () => {
    const { source, lamp, warn, refresh } = setup({ page: "400" });
    source.push(status({ onAir: true }));
    source.push("{broken");
    source.push({ onAir: "yes" });
    expect(lamp.onAir).toBe(true);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0]?.[0]).toMatch(/not valid JSON/);
    expect(warn.mock.calls[1]?.[0]).toMatch(/shape/);
    expect(refresh).toHaveBeenCalledTimes(1); // only the good first message
  });

  it("stop() closes the source", () => {
    const { feed, source } = setup({ page: "100" });
    feed.stop();
    expect(source.closed).toBe(true);
  });
});

describe("LiveFeed — live refresh rule (REQ-SHOW-011)", () => {
  it("a new version on 100 and on 400–403 asks for a refresh of that page", () => {
    for (const num of ["100", "400", "401", "402", "403"]) {
      const { source, refresh } = setup({ page: num, initialVersion: 1 });
      source.push(status({ version: 2 }));
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(refresh).toHaveBeenCalledWith(num);
    }
  });

  it("any other page: nothing is refreshed", () => {
    for (const num of ["101", "150", "199", "200", "300", "404", "888"]) {
      const { source, refresh } = setup({ page: num, initialVersion: 1 });
      source.push(status({ version: 2 }));
      expect(refresh).not.toHaveBeenCalled();
    }
  });

  it("before the first page is shown: nothing is refreshed", () => {
    const { source, refresh, lamp } = setup({ page: null, initialVersion: 1 });
    source.push(status({ version: 2 }));
    expect(refresh).not.toHaveBeenCalled();
    expect(lamp.onAir).toBe(true); // the lamp still follows
  });

  it("the same version again does not refresh", () => {
    const { source, refresh } = setup({ page: "400", initialVersion: 5 });
    source.push(status({ version: 5 }));
    expect(refresh).not.toHaveBeenCalled();
    source.push(status({ version: 6 }));
    source.push(status({ version: 6 }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("without an initial version the first message counts as new", () => {
    const { source, refresh } = setup({ page: "100", initialVersion: null });
    source.push(status({ version: 1 }));
    expect(refresh).toHaveBeenCalledWith("100");
  });

  it("a version seen while on another page is remembered (no stale refresh after coming back)", () => {
    const { source, refresh, goTo } = setup({ page: "150", initialVersion: 1 });
    source.push(status({ version: 2 }));
    goTo("400");
    source.push(status({ version: 2 }));
    expect(refresh).not.toHaveBeenCalled();
    source.push(status({ version: 3 }));
    expect(refresh).toHaveBeenCalledWith("400");
  });
});
