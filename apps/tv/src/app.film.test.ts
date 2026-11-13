/**
 * T-FILM-01 (tv-ui REQ-TEST-007): the App with and without film mode, in jsdom.
 *
 * jsdom has no 2D canvas; getContext is stubbed to null (the renderer and fx handle that).
 * fetch is stubbed to 404 so no network is touched.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./app.js";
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

  it("with film=1: 4:3 screen fills the window height, remote and language buttons hidden, no cursor", () => {
    const started = startApp(true);
    app = started.app;

    const canvas = el<HTMLCanvasElement>("#tv-screen");
    expect(canvas.style.height).toBe("1080px");
    expect(canvas.style.width).toBe("1440px");
    expect(canvas.style.cursor).toBe("none");
    expect(el<HTMLElement>("#screen-wrapper").style.cursor).toBe("none");
    expect(el<HTMLElement>("#tv-wrapper").classList.contains("tv-wrapper--film")).toBe(true);

    const remote = el<HTMLElement>("#remote-container");
    expect(remote.hidden).toBe(true);
    const langButtons = [...document.querySelectorAll<HTMLElement>(".lang-btn")];
    expect(langButtons.length).toBeGreaterThan(0);
    for (const b of langButtons) expect(b.closest("[hidden]")).not.toBeNull();

    // The FX overlay follows the screen size.
    expect(el<HTMLCanvasElement>("#tv-fx").style.height).toBe("1080px");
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
