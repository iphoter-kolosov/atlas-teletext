/**
 * App — top-level controller that wires all modules together.
 *
 * Data flow (design.md):
 *   User input (remote/keyboard) → TvStateBus → Navigator (→ API → page loaded)
 *   → CanvasRenderer + ScreenMirror
 *
 * Clock runs its own interval and paints directly to the canvas. Crucially,
 * repaint() repaints the clock AFTER the full page paint, otherwise the full
 * paint (fired by FLASH_TICK every 500 ms) wipes the clock out of row 0.
 */
import { computeScreenModel } from "@atlas/teletext";
import { CanvasRenderer } from "./renderer/canvas-renderer.js";
import { paintClock, startClock } from "./renderer/clock.js";
import { playChannelChange, prefersReducedMotion } from "./renderer/fx.js";
import { Navigator } from "./nav/navigator.js";
import { overlayChannelLine } from "./nav/channel-overlay.js";
import { overlayResultLine } from "./nav/result-overlay.js";
import { attachKeyboard } from "./remote/keyboard.js";
import { createRemote } from "./remote/remote.js";
import { createScreenMirror } from "./screen-mirror.js";
import { TvStateBus, initialState } from "./state/tv-state.js";

export class App {
  private readonly _container: HTMLElement;
  private readonly _bus: TvStateBus;
  private readonly _renderer: CanvasRenderer;
  // Navigator is constructed for side effects (event wiring); store to prevent GC.
  private readonly _navigator: Navigator;
  private _stopClock: (() => void) | null = null;
  private _stopKeyboard: (() => void) | null = null;

  constructor(container: HTMLElement) {
    this._container = container;
    this._bus = new TvStateBus(initialState());
    this._renderer = new CanvasRenderer();
    this._navigator = new Navigator(this._bus);
  }

  start(): void {
    const bus = this._bus;
    const state = bus.state;

    // ---- Layout structure ----
    const wrapper = document.createElement("div");
    wrapper.id = "tv-wrapper";
    wrapper.className = "tv-wrapper";

    const screenWrapper = document.createElement("div");
    screenWrapper.id = "screen-wrapper";
    screenWrapper.className = "screen-wrapper";

    // Main canvas (pixel-exact teletext render)
    const canvas = document.createElement("canvas");
    canvas.id = "tv-screen";
    canvas.setAttribute("aria-hidden", "true");
    screenWrapper.appendChild(canvas);

    // Screen mirror (accessible, visually hidden)
    const mirror = createScreenMirror();
    screenWrapper.appendChild(mirror.el);

    // FX overlay canvas (positioned on top of main canvas for channel-change effect)
    const fxCanvas = document.createElement("canvas");
    fxCanvas.id = "tv-fx";
    fxCanvas.setAttribute("aria-hidden", "true");
    fxCanvas.style.position = "absolute";
    fxCanvas.style.top = "0";
    fxCanvas.style.left = "0";
    fxCanvas.style.pointerEvents = "none";
    screenWrapper.appendChild(fxCanvas);

    // Remote
    const remoteContainer = document.createElement("div");
    remoteContainer.id = "remote-container";
    const remote = createRemote(remoteContainer, bus, state.lang);

    wrapper.appendChild(screenWrapper);
    wrapper.appendChild(remoteContainer);
    this._container.appendChild(wrapper);

    // ---- Mount renderer ----
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    this._renderer.mount(canvas, vw, vh);

    // FX canvas must match main canvas CSS dimensions
    fxCanvas.width = canvas.width;
    fxCanvas.height = canvas.height;
    fxCanvas.style.width = canvas.style.width;
    fxCanvas.style.height = canvas.style.height;
    fxCanvas.style.imageRendering = "pixelated";

    // ---- Repaint function ----
    const repaint = (): void => {
      const base = state.currentPage;
      if (!base) return;
      // Overlay the decision result line (SIGNED / LATER / seal reason) when a
      // press has resolved, so the outcome shows without reloading the page.
      let page = state.decisionResultText
        ? overlayResultLine(base, state.decisionResultText)
        : base;
      // On the index page, overlay the visitor's sandbox channel key so a judge
      // can connect their agent to it (mcp-contract REQ-SAFE-011).
      if (state.currentPageNum === "100") {
        page = overlayChannelLine(page);
      }
      const model = computeScreenModel(page);
      this._renderer.paint(model, state.reveal, state.flashPhase);
      // The full paint above overwrites row 0 cols 32–39. Repaint the clock on
      // top so it is never wiped (defect fix 2026-11-06).
      paintClock(this._renderer, state);
      mirror.update(page);
      remote.updateFastext(page);
    };

    // ---- Subscribe to bus events ----

    bus.on("PAGE_LOADED", () => {
      playChannelChange(fxCanvas, repaint, prefersReducedMotion());
    });

    bus.on("SUBPAGE_TICK", repaint);

    bus.on("FLASH_TICK", () => {
      state.flashPhase = !state.flashPhase;
      repaint();
    });

    // A decision press resolved — repaint so the result line appears immediately.
    bus.on("DECISION_RESULT", repaint);

    bus.on("LANG_CHANGED", (e) => {
      state.lang = e.lang;
      remote.updateLang(e.lang);
    });

    bus.on("PAGE_NOT_FOUND", (_e) => {
      // TODO: display a built-in "Page not found" page.
    });

    // Flash timer (1 Hz — on/off each 500 ms)
    setInterval(() => bus.emit({ type: "FLASH_TICK" }), 500);

    // ---- Clock ----
    this._stopClock = startClock(this._renderer, state);

    // ---- Keyboard ----
    this._stopKeyboard = attachKeyboard(window, bus);

    // ---- Load index page ----
    bus.emit({ type: "PAGE_REQUESTED", num: "100" });

    // Prevent unused variable lint warnings
    void this._navigator;
  }

  destroy(): void {
    this._stopClock?.();
    this._stopKeyboard?.();
  }
}
