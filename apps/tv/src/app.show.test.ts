/**
 * T-SHOW-04 (REQ-SHOW-001…012, 015, 016): the App in show mode, in jsdom.
 *
 * jsdom has no 2D canvas, no layout, no EventSource: getContext is stubbed to null, `offsetHeight` of the
 * remote is mocked, and EventSource and fetch are fakes. The channel-change effect is replaced by a spy so
 * "no effect on a live refresh" is observable.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./app.js";
import type { TvEvent } from "./state/tv-state.js";

const fx = vi.hoisted(() => ({ played: 0 }));
vi.mock("./renderer/fx.js", () => ({
  playChannelChange: (_canvas: unknown, onDone: () => void) => {
    fx.played += 1;
    onDone();
  },
  prefersReducedMotion: () => false,
}));

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  closed = false;
  private readonly _listeners = new Map<string, Array<(e: { data?: unknown }) => void>>();
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, listener: (e: { data?: unknown }) => void): void {
    const list = this._listeners.get(type) ?? [];
    list.push(listener);
    this._listeners.set(type, list);
  }
  close(): void {
    this.closed = true;
  }
  message(data: unknown): void {
    for (const l of this._listeners.get("message") ?? []) l({ data: JSON.stringify(data) });
  }
  error(): void {
    for (const l of this._listeners.get("error") ?? []) l({});
  }
}

const LIVE = { onAir: true, accepted: 4, rejected: 1, version: 1 };

function response(status: number, body: string): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
    json: async () => JSON.parse(body),
  } as unknown as Response;
}

/** A tiny valid .tti for page `num` (PN,mppss). */
function tti(num: string, title: string): string {
  return [
    `PN,${num}00`,
    "SC,0000",
    "PS,8000",
    "CT,8,T",
    `OL,0,P${num} ${title}`,
    `OL,2,${title}`,
    "FL,100,8FF,8FF,8FF,8FF,100",
  ].join("\n");
}

interface Network {
  calls: string[];
}

function stubNetwork(opts: {
  live:
    | "never"
    | "404"
    | typeof LIVE
    | { onAir: boolean; accepted: number; rejected: number; version: number };
  pages?: string[];
}): Network {
  const net: Network = { calls: [] };
  const pages = opts.pages ?? [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      net.calls.push(url);
      if (url === "/api/live") {
        if (opts.live === "never") return new Promise<Response>(() => {});
        if (opts.live === "404") return Promise.resolve(response(404, ""));
        return Promise.resolve(response(200, JSON.stringify(opts.live)));
      }
      const m = /^\/api\/pages\/(\d{3})$/.exec(url);
      const num = m?.[1];
      if (num && pages.includes(num))
        return Promise.resolve(response(200, tti(num, `PAGE ${num}`)));
      return Promise.resolve(response(404, ""));
    })
  );
  return net;
}

function setViewport(w: number, h: number): void {
  Object.defineProperty(window, "innerWidth", { value: w, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: h, configurable: true });
}

function el<T extends HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`missing ${selector}`);
  return found;
}

function press(key: string): void {
  window.dispatchEvent(new KeyboardEvent("keydown", { key }));
}

async function flush(ms = 5): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

function startApp(film = false): { app: App; events: TvEvent[] } {
  const host = document.createElement("div");
  host.id = "app";
  document.body.appendChild(host);
  const app = new App(host, { film });
  const events: TvEvent[] = [];
  app.bus.onAny((e) => events.push(e));
  app.start();
  return { app, events };
}

const requested = (events: TvEvent[]): string[] =>
  events.flatMap((e) => (e.type === "PAGE_REQUESTED" ? [e.num] : []));

// ---------------------------------------------------------------------------

let app: App | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => null);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("EventSource", FakeEventSource);
  FakeEventSource.instances = [];
  fx.played = 0;
  sessionStorage.clear();
  setViewport(1536, 735);
});

afterEach(() => {
  app?.destroy();
  app = null;
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("layout (REQ-SHOW-001…003, 005, 007)", () => {
  it("the remote follows the set in the DOM, and the lamp sits on the set", () => {
    stubNetwork({ live: "404" });
    app = startApp().app;
    const set = el("#tv-set");
    const remote = el("#remote-container");
    expect(set.compareDocumentPosition(remote) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(set.contains(el("#screen-wrapper"))).toBe(true);
    expect(set.contains(el("#on-air-lamp"))).toBe(true);
    expect(remote.contains(set)).toBe(false);
    expect(set.querySelector(".crt-scanlines")).not.toBeNull();
    expect(set.querySelector(".crt-vignette")).not.toBeNull();
  });

  it("1536 × 735 with a 110 px remote: 25 whole-pixel rows of 22 px → 733 × 550", () => {
    stubNetwork({ live: "404" });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(110);
    app = startApp().app;
    const canvas = el<HTMLCanvasElement>("#tv-screen");
    expect([canvas.style.width, canvas.style.height]).toEqual(["733px", "550px"]);
    expect(el("#tv-fx").style.height).toBe("550px");
    expect(el("#tv-wrapper").style.getPropertyValue("--bezel")).toBe("18px");
    expect(canvas.style.imageRendering).toBe("pixelated");
    expect(canvas.style.transform).toBe("");
  });

  it("390 × 844 phone: the glass is nearly full width (whole-pixel rows) inside a thin bezel", () => {
    setViewport(390, 844);
    stubNetwork({ live: "404" });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(230);
    app = startApp().app;
    const canvas = el<HTMLCanvasElement>("#tv-screen");
    expect(canvas.style.width).toBe("367px"); // 25 rows of 11 px, 4:3; full width is 374
    expect(el("#tv-wrapper").style.getPropertyValue("--bezel")).toBe("8px");
    expect(Number.parseInt(canvas.style.height, 10)).toBeLessThan(500);
  });

  it("a resize lays the screen out again", () => {
    stubNetwork({ live: "404" });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(110);
    app = startApp().app;
    expect(el("#tv-screen").style.height).toBe("550px");
    setViewport(1920, 1400);
    window.dispatchEvent(new Event("resize"));
    // 1920 wide leaves room for the two help panels (2 × 250 px), so the width now limits the screen.
    expect(el("#tv-screen").style.height).toBe("1025px");
    expect(document.documentElement.classList.contains("has-side-help")).toBe(true);
    expect(el(".side-help--left").textContent).toContain("How to use");
  });

  it("side help follows the language and the page", () => {
    stubNetwork({ live: "404" });
    setViewport(1920, 1080);
    const started = startApp();
    app = started.app;
    app.bus.emit({ type: "LANG_CHANGED", lang: "ru" });
    expect(el(".side-help--left").textContent).toContain("Как пользоваться");
    expect(el(".side-help--right").textContent).toContain("ЭТА СТРАНИЦА");
  });

  it("film mode has no side help", () => {
    stubNetwork({ live: "404" });
    setViewport(1920, 1080);
    app = startApp(true).app;
    expect(document.querySelector(".side-help")).toBeNull();
  });

  it("film mode: no bezel, no lamp, no remote, fixed placement as before", () => {
    stubNetwork({ live: "404" });
    setViewport(1920, 1080);
    app = startApp(true).app;
    expect(el("#tv-set").classList.contains("tv-set--film")).toBe(true);
    expect(el(".tv-chin").hidden).toBe(true);
    expect(el("#remote-container").hidden).toBe(true);
    expect(el("#tv-wrapper").style.position).toBe("fixed");
    expect(el("#tv-screen").style.width).toBe("1400px");
    expect(el("#tv-wrapper").style.getPropertyValue("--bezel")).toBe("");
  });
});

describe("default page (REQ-SHOW-012)", () => {
  it("on air → 400 is the first and only PAGE_REQUESTED", async () => {
    stubNetwork({ live: LIVE, pages: ["400", "100"] });
    const started = startApp();
    app = started.app;
    expect(requested(started.events)).toEqual([]); // decided before the first request, not synchronously
    await flush();
    expect(requested(started.events)).toEqual(["400"]);
  });

  it("off air → 100", async () => {
    stubNetwork({ live: { ...LIVE, onAir: false }, pages: ["100"] });
    const started = startApp();
    app = started.app;
    await flush();
    expect(requested(started.events)).toEqual(["100"]);
  });

  it("404 on /api/live → 100", async () => {
    stubNetwork({ live: "404", pages: ["100"] });
    const started = startApp();
    app = started.app;
    await flush();
    expect(requested(started.events)).toEqual(["100"]);
  });

  it("a probe that takes longer than 800 ms → 100, not earlier", async () => {
    stubNetwork({ live: "never", pages: ["100"] });
    const started = startApp();
    app = started.app;
    await flush(799);
    expect(requested(started.events)).toEqual([]);
    await flush(1);
    expect(requested(started.events)).toEqual(["100"]);
  });

  it("a page dialled while waiting is not overwritten", async () => {
    stubNetwork({ live: LIVE, pages: ["101", "400"] });
    const started = startApp();
    app = started.app;
    for (const k of ["1", "0", "1"]) press(k);
    await flush();
    expect(requested(started.events)).toEqual(["101"]);
  });

  it("a half-dialled number while waiting drops the default page", async () => {
    stubNetwork({ live: "never", pages: ["100"] });
    const started = startApp();
    app = started.app;
    press("1");
    press("0");
    await flush(900); // past the 800 ms probe limit
    await flush();
    expect(requested(started.events)).toEqual([]);
    expect(started.app.bus.state.currentPageNum).toBeNull();
  });

  it("a key press (HOLD) while waiting drops the default page", async () => {
    stubNetwork({ live: "never", pages: ["100"] });
    const started = startApp();
    app = started.app;
    press("h");
    await flush(900);
    await flush();
    expect(requested(started.events)).toEqual([]);
    expect(started.app.bus.state.currentPageNum).toBeNull();
  });

  it("a click on the remote's keys while waiting drops the default page", async () => {
    stubNetwork({ live: LIVE, pages: ["400", "100"] });
    const started = startApp();
    app = started.app;
    el<HTMLButtonElement>("button[aria-label='Digit 4']").click();
    await flush(900);
    await flush();
    expect(requested(started.events)).toEqual([]);
  });

  it("without any user input the default still arrives after the probe (control)", async () => {
    stubNetwork({ live: "never", pages: ["100"] });
    const started = startApp();
    app = started.app;
    await flush(900);
    expect(requested(started.events)).toEqual(["100"]);
  });
});

describe("ON AIR lamp (REQ-SHOW-008…010)", () => {
  it("lit from the first GET /api/live when on air", async () => {
    stubNetwork({ live: LIVE, pages: ["400"] });
    app = startApp().app;
    expect(el("#on-air-lamp").dataset.on).toBe("false");
    await flush();
    expect(el("#on-air-lamp").dataset.on).toBe("true");
    expect(el("#on-air-lamp").getAttribute("role")).toBe("status");
  });

  it("dark when off air, when /api/live is 404 and when it times out", async () => {
    for (const live of ["404", "never"] as const) {
      stubNetwork({ live, pages: ["100"] });
      const a = startApp();
      await flush(900);
      expect(document.querySelector<HTMLElement>("#on-air-lamp")?.dataset.on).toBe("false");
      a.app.destroy();
      document.body.innerHTML = "";
    }
  });

  it("follows the SSE stream; opens /api/live/stream once; never polls /api/live again", async () => {
    const net = stubNetwork({ live: { ...LIVE, onAir: false }, pages: ["100"] });
    app = startApp().app;
    await flush();
    expect(FakeEventSource.instances).toHaveLength(1);
    const source = FakeEventSource.instances[0];
    expect(source?.url).toBe("/api/live/stream");

    source?.message({ ...LIVE, version: 2 });
    expect(el("#on-air-lamp").dataset.on).toBe("true");
    source?.error();
    expect(el("#on-air-lamp").dataset.on).toBe("false");
    source?.message({ ...LIVE, onAir: false, version: 3 });
    expect(el("#on-air-lamp").dataset.on).toBe("false");

    await flush(60_000);
    expect(net.calls.filter((u) => u === "/api/live")).toHaveLength(1); // no polling
  });

  it("the lamp's aria-label follows the interface language", async () => {
    stubNetwork({ live: LIVE, pages: ["400"] });
    app = startApp().app;
    await flush();
    expect(el("#on-air-lamp").getAttribute("aria-label")).toBe("On air");
    el<HTMLButtonElement>("button[data-lang='ru']").click();
    expect(el("#on-air-lamp").getAttribute("aria-label")).toBe("В эфире");
    el<HTMLButtonElement>("button[data-lang='hu']").click();
    expect(el("#on-air-lamp").getAttribute("aria-label")).toBe("Adásban");
  });

  it("destroy() closes the stream", async () => {
    stubNetwork({ live: LIVE, pages: ["400"] });
    const started = startApp();
    await flush();
    started.app.destroy();
    expect(FakeEventSource.instances[0]?.closed).toBe(true);
  });
});

describe("live refresh (REQ-SHOW-011)", () => {
  it("a new version on page 400 fetches it again, repaints, and plays NO channel-change effect", async () => {
    const net = stubNetwork({ live: LIVE, pages: ["400", "101"] });
    const started = startApp();
    app = started.app;
    await flush();
    await flush();
    expect(started.events.filter((e) => e.type === "PAGE_LOADED")).toHaveLength(1);
    expect(fx.played).toBe(1);
    expect(net.calls.filter((u) => u === "/api/pages/400")).toHaveLength(1);

    FakeEventSource.instances[0]?.message({ ...LIVE, version: 2 });
    await flush();

    expect(net.calls.filter((u) => u === "/api/pages/400")).toHaveLength(2);
    expect(started.events.filter((e) => e.type === "PAGE_REFRESHED")).toHaveLength(1);
    expect(started.events.filter((e) => e.type === "PAGE_LOADED")).toHaveLength(1); // not a new load
    expect(fx.played).toBe(1); // no effect for the refresh
    expect(requested(started.events)).toEqual(["400"]); // no new page request either
  });

  it("the same version does not refresh", async () => {
    const net = stubNetwork({ live: LIVE, pages: ["400"] });
    app = startApp().app;
    await flush();
    await flush();
    FakeEventSource.instances[0]?.message({ ...LIVE, version: 1 });
    await flush();
    expect(net.calls.filter((u) => u === "/api/pages/400")).toHaveLength(1);
  });

  it("on any other page nothing is refreshed", async () => {
    const net = stubNetwork({ live: LIVE, pages: ["400", "101"] });
    const started = startApp();
    app = started.app;
    await flush();
    await flush();
    for (const k of ["1", "0", "1"]) press(k);
    await flush();
    await flush();
    expect(started.app.bus.state.currentPageNum).toBe("101");

    FakeEventSource.instances[0]?.message({ ...LIVE, version: 5 });
    await flush();

    expect(net.calls.filter((u) => u === "/api/pages/101")).toHaveLength(1);
    expect(started.events.filter((e) => e.type === "PAGE_REFRESHED")).toHaveLength(0);
  });

  it("each of 100 and 401–403 is refreshed", async () => {
    for (const num of ["100", "401", "402", "403"]) {
      const net = stubNetwork({
        live: { ...LIVE, onAir: false },
        pages: ["100", "401", "402", "403"],
      });
      const started = startApp();
      await flush();
      await flush();
      if (num !== "100") {
        for (const k of num.split("")) press(k);
        await flush();
        await flush();
      }
      expect(started.app.bus.state.currentPageNum).toBe(num);
      const before = net.calls.filter((u) => u === `/api/pages/${num}`).length;
      FakeEventSource.instances.at(-1)?.message({ ...LIVE, onAir: false, version: 9 });
      await flush();
      expect(net.calls.filter((u) => u === `/api/pages/${num}`)).toHaveLength(before + 1);
      started.app.destroy();
      document.body.innerHTML = "";
    }
  });

  it("an answer for a page the user has left is dropped", async () => {
    stubNetwork({ live: LIVE, pages: ["400", "101"] });
    const started = startApp();
    app = started.app;
    await flush();
    await flush();
    const slow = started.app.bus.state;

    // Simulate the late answer directly: PAGE_REFRESHED for a number that is not on screen.
    const before = slow.currentPage;
    started.app.bus.emit({ type: "PAGE_REFRESHED", pages: [], num: "401" });
    expect(slow.currentPage).toBe(before);
  });
});

describe("keyboard and language switcher still work (REQ-SHOW-015, 016)", () => {
  it("digits, r, i and ? emit the same events as before", async () => {
    stubNetwork({ live: "404", pages: ["100"] });
    const started = startApp();
    app = started.app;
    // Settle the default-page decision first: advance past the 800 ms probe limit, flush the promises
    // of the probe and of the page load. Only then clear the log and press keys.
    await flush(900);
    await flush();
    expect(requested(started.events)).toEqual(["100"]);
    started.events.length = 0;
    for (const k of ["1", "0", "1", "r", "i", "?", "h"]) press(k);
    // The bus emits nested events synchronously (a DIGIT_ENTERED handler emits
    // PAGE_REQUESTED before the log listener sees the outer event), so the key
    // events are checked in order on their own, and the page requests separately.
    const types = started.events.map((e) => e.type);
    expect(types.filter((t) => t !== "PAGE_REQUESTED")).toEqual([
      "DIGIT_ENTERED",
      "DIGIT_ENTERED",
      "DIGIT_ENTERED",
      "FASTEXT_PRESSED",
      "INDEX_PRESSED",
      "REVEAL_PRESSED",
      "HOLD_PRESSED",
    ]);
    const pages = requested(started.events);
    expect(pages[0]).toBe("101");
    expect(pages[pages.length - 1]).toBe("100");
  });

  it("clicking 1, 0, 1 on the remote dials 101", async () => {
    stubNetwork({ live: "404", pages: ["100", "101"] });
    const started = startApp();
    app = started.app;
    await flush(900);
    await flush();
    started.events.length = 0;
    for (const d of ["1", "0", "1"])
      el<HTMLButtonElement>(`button[aria-label='Digit ${d}']`).click();
    expect(requested(started.events)).toEqual(["101"]);
  });

  it("the language buttons are RU · EN · HU minus the current one, in that order", () => {
    stubNetwork({ live: "404" });
    app = startApp().app;
    const visible = [...document.querySelectorAll<HTMLButtonElement>(".lang-btn")]
      .filter((b) => b.style.display !== "none")
      .map((b) => b.textContent);
    expect(visible).toEqual(["RU", "HU"]);
    el<HTMLButtonElement>("button[data-lang='hu']").click();
    const after = [...document.querySelectorAll<HTMLButtonElement>(".lang-btn")]
      .filter((b) => b.style.display !== "none")
      .map((b) => b.textContent);
    expect(after).toEqual(["RU", "EN"]);
  });
});
