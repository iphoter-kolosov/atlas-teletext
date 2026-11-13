/**
 * T-FILM-01 (tv-ui REQ-TEST-007): the App with and without film mode, in jsdom.
 * T-FILM-02 (REQ-FILM-005): fixed placement at whole-pixel offsets, re-layout on resize.
 *
 * jsdom has no 2D canvas; getContext is stubbed to null (the renderer and fx handle that).
 * fetch is stubbed to 404 so no network is touched.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./app.js";
import { FILM_MIN_INSET } from "./film.js";
import type { TvEvent } from "./state/tv-state.js";

function setViewport(w: number, h: number): void {
  Object.defineProperty(window, "innerWidth", { value: w, configurable: true });
  Object.defineProperty(window, "innerHeight", { value: h, configurable: true });
}

function startApp(film: boolean | undefined): { app: App; events: TvEvent[] } {
  const host = document.createElement("div");
  host.id = "app";
  document.body.appendChild(host);
  const app = film === undefined ? new App(host) : new App(host, { film });
  const events: TvEvent[] = [];
  app.bus.onAny((e) => events.push(e));
  app.start();
  return { app, events };
}

function press(key: string): void {
  window.dispatchEvent(new KeyboardEvent("keydown", { key }));
}

function el<T extends HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`missing ${selector}`);
  return found;
}

function px(v: string): number {
  const m = /^(\d+)px$/.exec(v);
  if (!m?.[1]) throw new Error(`not a px value: "${v}"`);
  return Number(m[1]);
}

function assertKeyboardWorks(events: TvEvent[]): void {
  events.length = 0;
  for (const k of ["1", "0", "1"]) press(k);
  expect(events.filter((e) => e.type === "DIGIT_ENTERED").map((e) => (e.type === "DIGIT_ENTERED" ? e.digit : ""))).toEqual([
    "1",
    "0",
    "1",
  ]);
  expect(events).toContainEqual({ type: "PAGE_REQUESTED", num: "101" });

  events.length = 0;
  for (const k of ["r", "g", "y", "c"]) press(k);
  expect(events.filter((e) => e.type === "FASTEXT_PRESSED")).toEqual([
    { type: "FASTEXT_PRESSED", key: 0 },
    { type: "FASTEXT_PRESSED", key: 1 },
    { type: "FASTEXT_PRESSED", key: 2 },
    { type: "FASTEXT_PRESSED", key: 3 },
  ]);
}

describe("T-FILM-01: film mode", () => {
  let app: App | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => null);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 404, text: async () => "", json: async () => ({}) }) as unknown as Response)
    );
    setViewport(1920, 1080);
  });

  afterEach(() => {
    app?.destroy();
    app = null;
    document.body.innerHTML = "";
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("with film=1: 4:3 whole-pixel screen inside the window, remote and language buttons hidden, no cursor", () => {
    const started = startApp(true);
    app = started.app;

    // 1920 × 1080 → 35 × 42 px cells → 1400 × 1050 (REQ-FILM-001).
    const canvas = el<HTMLCanvasElement>("#tv-screen");
    expect(canvas.style.height).toBe("1050px");
    expect(canvas.style.width).toBe("1400px");
    expect(canvas.style.cursor).toBe("none");
    expect(el<HTMLElement>("#screen-wrapper").style.cursor).toBe("none");
    expect(el<HTMLElement>("#tv-wrapper").classList.contains("tv-wrapper--film")).toBe(true);

    const remote = el<HTMLElement>("#remote-container");
    expect(remote.hidden).toBe(true);
    const langButtons = [...document.querySelectorAll<HTMLElement>(".lang-btn")];
    expect(langButtons.length).toBeGreaterThan(0);
    for (const b of langButtons) expect(b.closest("[hidden]")).not.toBeNull();

    // The FX overlay follows the screen size.
    expect(el<HTMLCanvasElement>("#tv-fx").style.height).toBe("1050px");
  });

  it("with film=1: keyboard digits and r/g/y/c still work", () => {
    const started = startApp(true);
    app = started.app;
    assertKeyboardWorks(started.events);
  });

  it("without the flag: nothing changes (integer scale, remote visible, default cursor)", () => {
    const started = startApp(undefined);
    app = started.app;

    const canvas = el<HTMLCanvasElement>("#tv-screen");
    // k = min(floor(1920/480), floor(1080/500)) = 2 → 1000 px tall, round(1000·4/3) wide.
    expect(canvas.style.height).toBe("1000px");
    expect(canvas.style.width).toBe("1333px");
    expect(canvas.style.cursor).toBe("");
    expect(el<HTMLElement>("#screen-wrapper").style.cursor).toBe("");
    expect(el<HTMLElement>("#tv-wrapper").classList.contains("tv-wrapper--film")).toBe(false);
    // Normal mode keeps flex layout: no fixed placement.
    expect(el<HTMLElement>("#tv-wrapper").style.position).toBe("");

    const remote = el<HTMLElement>("#remote-container");
    expect(remote.hidden).toBe(false);
    for (const b of document.querySelectorAll<HTMLElement>(".lang-btn")) expect(b.closest("[hidden]")).toBeNull();

    assertKeyboardWorks(started.events);
  });

  it("film: false behaves exactly like no flag", () => {
    const started = startApp(false);
    app = started.app;
    expect(el<HTMLCanvasElement>("#tv-screen").style.height).toBe("1000px");
    expect(el<HTMLElement>("#remote-container").hidden).toBe(false);
  });
});

describe("T-FILM-02: film placement and resize", () => {
  let app: App | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => null);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 404, text: async () => "", json: async () => ({}) }) as unknown as Response)
    );
  });

  afterEach(() => {
    app?.destroy();
    app = null;
    document.body.innerHTML = "";
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** The film box as the browser would place it: fixed, at whole-pixel offsets. */
  function box(): { left: number; top: number; width: number; height: number; position: string } {
    const w = el<HTMLElement>("#tv-wrapper");
    return {
      position: w.style.position,
      left: px(w.style.left),
      top: px(w.style.top),
      width: px(w.style.width),
      height: px(w.style.height),
    };
  }

  function assertInsideWindow(vw: number, vh: number): void {
    const b = box();
    expect(b.position).toBe("fixed");
    // The box is the canvas: same size.
    const canvas = el<HTMLCanvasElement>("#tv-screen");
    expect([b.width, b.height]).toEqual([px(canvas.style.width), px(canvas.style.height)]);
    // Fully inside the window, with the inset above row 0 and below row 24.
    expect(b.left).toBeGreaterThanOrEqual(0);
    expect(b.left + b.width).toBeLessThanOrEqual(vw);
    expect(b.top).toBeGreaterThanOrEqual(FILM_MIN_INSET);
    expect(b.top + b.height).toBeLessThanOrEqual(vh - FILM_MIN_INSET);
  }

  it("1920 × 1080: fixed at (260, 15), 1400 × 1050", () => {
    setViewport(1920, 1080);
    app = startApp(true).app;
    expect(box()).toEqual({ position: "fixed", left: 260, top: 15, width: 1400, height: 1050 });
    assertInsideWindow(1920, 1080);
  });

  it("1366 × 768: fixed at (183, 9), 1000 × 750", () => {
    setViewport(1366, 768);
    app = startApp(true).app;
    expect(box()).toEqual({ position: "fixed", left: 183, top: 9, width: 1000, height: 750 });
    assertInsideWindow(1366, 768);
  });

  it("a window that gets shorter after load is laid out again on resize (no clipped rows)", () => {
    setViewport(1920, 1080);
    app = startApp(true).app;
    expect(box().height).toBe(1050);

    setViewport(1920, 1000); // e.g. a toolbar or F11 changed the height after load
    window.dispatchEvent(new Event("resize"));
    assertInsideWindow(1920, 1000);
    expect(box().height).toBeLessThanOrEqual(1000 - 2 * FILM_MIN_INSET);
    expect(el<HTMLCanvasElement>("#tv-fx").style.height).toBe(el<HTMLCanvasElement>("#tv-screen").style.height);

    setViewport(1366, 768);
    window.dispatchEvent(new Event("resize"));
    expect(box()).toEqual({ position: "fixed", left: 183, top: 9, width: 1000, height: 750 });
  });

  it("destroy() removes the resize listener", () => {
    setViewport(1920, 1080);
    const started = startApp(true);
    started.app.destroy();
    setViewport(1366, 768);
    window.dispatchEvent(new Event("resize"));
    expect(box().height).toBe(1050); // unchanged: no listener left
    app = null;
  });
});
