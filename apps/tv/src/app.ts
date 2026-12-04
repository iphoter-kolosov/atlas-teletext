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
 *
 * Show mode (REQ-SHOW-001…018, normal view): the TV set (bezel + glass + ON AIR lamp) is centred, the
 * remote sits below it. The screen size comes from showLayout(vw, vh, remote height) and is computed
 * again on every resize and whenever the remote changes size. The first page is 400 when GET /api/live
 * says onAir, else 100; an SSE feed drives the lamp and refreshes page 100 / 400–403 without the
 * channel-change effect. The default page is only a default: once the user has dialled or pressed a
 * key, the choice is dropped (REQ-SHOW-012).
 *
 * Film mode (REQ-FILM-001…006, `?film=1`): the screen is made of whole-pixel cells and
 * sits at an integer offset with a few pixels of black above row 0 and below row 24
 * (film.ts); it is placed with `position: fixed`, not by flex centring, and is laid out
 * again on every window resize. The remote panel (with the language buttons), the bezel, the
 * overlays and the lamp are hidden, the cursor is hidden over the screen. The keyboard handler is
 * attached to the window exactly as in normal mode, so digits and the R/G/Y/C keys keep working.
 */
import { computeScreenModel } from "@atlas/teletext";
import { fetchPage } from "./api/page-api.js";
import { filmScreenSize } from "./film.js";
import { createSideHelp } from "./help/side-help.js";
import { LiveFeed, browserSource } from "./live/feed.js";
import { Lamp } from "./live/lamp.js";
import { defaultPageFor, probeLive } from "./live/live.js";
import { overlayChannelLine } from "./nav/channel-overlay.js";
import { Navigator } from "./nav/navigator.js";
import { overlayResultLine } from "./nav/result-overlay.js";
import { attachKeyboard } from "./remote/keyboard.js";
import { createRemote } from "./remote/remote.js";
import { CanvasRenderer } from "./renderer/canvas-renderer.js";
import { paintClock, startClock } from "./renderer/clock.js";
import { playChannelChange, prefersReducedMotion } from "./renderer/fx.js";
import { createScreenMirror } from "./screen-mirror.js";
import { SHOW_CHIN, SHOW_GAP, showBezel, showLayout } from "./show-layout.js";
import { TvStateBus, initialState } from "./state/tv-state.js";

export interface AppOptions {
  /** Film mode for recording (REQ-FILM-001…006). Default false. */
  readonly film?: boolean;
}

/** Bus events that only a user action produces: dial, colour keys, index, reveal, hold. */
/** Help panels need at least this much width each, and a window at least this wide. */
const SIDE_HELP_MIN_WIDTH = 250;
const SIDE_HELP_MIN_VIEWPORT = 1100;

const USER_INPUT_EVENTS: ReadonlySet<string> = new Set([
  "DIGIT_ENTERED",
  "PAGE_REQUESTED",
  "FASTEXT_PRESSED",
  "INDEX_PRESSED",
  "HOLD_PRESSED",
  "REVEAL_PRESSED",
]);

export class App {
  private readonly _container: HTMLElement;
  private readonly _bus: TvStateBus;
  private readonly _renderer: CanvasRenderer;
  // Navigator is constructed for side effects (event wiring); store to prevent GC.
  private readonly _navigator: Navigator;
  private readonly _film: boolean;
  private _stopClock: (() => void) | null = null;
  private _stopKeyboard: (() => void) | null = null;
  private _flashTimer: ReturnType<typeof setInterval> | null = null;
  private _onResize: (() => void) | null = null;
  private _remoteObserver: ResizeObserver | null = null;
  private _feed: LiveFeed | null = null;
  private _destroyed = false;
  /** True once the user has dialled or pressed a key; the default-page choice is then dropped. */
  private _userActed = false;

  constructor(container: HTMLElement, options: AppOptions = {}) {
    this._container = container;
    this._film = options.film === true;
    this._bus = new TvStateBus(initialState());
    this._renderer = new CanvasRenderer();
    this._navigator = new Navigator(this._bus);
  }

  /** The state bus (read-only handle; used by tests to observe events). */
  get bus(): TvStateBus {
    return this._bus;
  }

  start(): void {
    const bus = this._bus;
    const state = bus.state;
    const film = this._film;

    // ---- Layout structure ----
    const wrapper = document.createElement("div");
    wrapper.id = "tv-wrapper";
    wrapper.className = film ? "tv-wrapper tv-wrapper--film" : "tv-wrapper";

    // The set: bezel around the glass, with the chin (lamp) under it.
    const tvSet = document.createElement("div");
    tvSet.id = "tv-set";
    tvSet.className = film ? "tv-set tv-set--film" : "tv-set";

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

    // CRT overlays (REQ-SHOW-005): static scanlines and a radial vignette over the glass.
    const scanlines = document.createElement("div");
    scanlines.className = "crt-scanlines";
    scanlines.setAttribute("aria-hidden", "true");
    screenWrapper.appendChild(scanlines);
    const vignette = document.createElement("div");
    vignette.className = "crt-vignette";
    vignette.setAttribute("aria-hidden", "true");
    screenWrapper.appendChild(vignette);

    tvSet.appendChild(screenWrapper);

    // Chin with the ON AIR lamp (REQ-SHOW-008).
    const chin = document.createElement("div");
    chin.className = "tv-chin";
    const lamp = new Lamp(state.lang);
    chin.appendChild(lamp.el);
    tvSet.appendChild(chin);

    // Remote (created in both modes so Fastext state stays in sync; hidden in film mode)
    const remoteContainer = document.createElement("div");
    remoteContainer.id = "remote-container";
    const remote = createRemote(remoteContainer, bus, state.lang);

    if (film) {
      // REQ-FILM-002: no remote panel, no language buttons, no cursor over the screen.
      remoteContainer.hidden = true;
      remoteContainer.setAttribute("aria-hidden", "true");
      // REQ-SHOW-007: no lamp in film mode (the chin and overlays are hidden by CSS as well).
      chin.hidden = true;
      screenWrapper.style.cursor = "none";
      canvas.style.cursor = "none";
      canvas.style.border = "none";
    }

    wrapper.appendChild(tvSet);
    wrapper.appendChild(remoteContainer);
    this._container.appendChild(wrapper);


    // Side help (show mode only): what to dial and what the page on screen means, in the interface language.
    const help = film ? null : createSideHelp();
    if (help) {
      this._container.append(help.left, help.right);
      help.update(state.currentPageNum, state.lang);
    }

    // ---- Mount renderer and size the screen ----
    // Called at start and on every window resize (REQ-FILM-005, REQ-SHOW-002).
    const layout = (): void => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      if (film) {
        this._renderer.mount(canvas, vw, vh, { film });
      } else {
        // Show mode: the remote's measured height, the gap and the chin are taken off the height.
        const bezel = showBezel(vw);
        // On a wide window keep room for the two help panels; on a narrow one the TV keeps the full width.
        const withHelp = help !== null && vw >= SIDE_HELP_MIN_VIEWPORT;
        const tvAreaW = withHelp ? vw - 2 * SIDE_HELP_MIN_WIDTH : vw;
        const size = showLayout(tvAreaW, vh, remoteContainer.offsetHeight + SHOW_GAP + SHOW_CHIN, bezel);
        wrapper.style.setProperty("--bezel", `${bezel}px`);
        wrapper.style.setProperty("--chin", `${SHOW_CHIN}px`);
        wrapper.style.setProperty("--gap", `${SHOW_GAP}px`);
        this._renderer.mount(canvas, vw, vh, { size });
        // Side panels take the free width beside the set; too narrow and CSS hides them.
        const setWidth = size.cssW + 2 * bezel;
        document.documentElement.style.setProperty("--side-w", `${Math.floor((vw - setWidth) / 2)}px`);
        document.documentElement.classList.toggle("has-side-help", withHelp);
      }

      // FX canvas must match main canvas CSS dimensions
      fxCanvas.width = canvas.width;
      fxCanvas.height = canvas.height;
      fxCanvas.style.width = canvas.style.width;
      fxCanvas.style.height = canvas.style.height;
      fxCanvas.style.imageRendering = "pixelated";

      if (film) {
        // Fixed placement at whole-pixel offsets: no flex centring, no dependence on a
        // parent's height (REQ-FILM-001, REQ-FILM-005).
        const size = filmScreenSize(vw, vh);
        wrapper.style.position = "fixed";
        wrapper.style.left = `${size.offsetX}px`;
        wrapper.style.top = `${size.offsetY}px`;
        wrapper.style.width = `${size.cssW}px`;
        wrapper.style.height = `${size.cssH}px`;
      }
    };
    layout();

    // A pending decision on the displayed page enables the decision keys (REQ-SHOW-024).
    const decisionPending = (): boolean =>
      state.currentDecision !== null && state.currentDecision.state === "pending";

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
      remote.updateFastext(page, decisionPending());
    };

    // A window that changes size after load (fullscreen, toolbar, rotation) must not leave a stale,
    // oversized screen: lay out again and repaint (film REQ-FILM-005, show REQ-SHOW-002).
    this._onResize = () => {
      layout();
      repaint();
    };
    window.addEventListener("resize", this._onResize);

    // The remote's height decides the screen size in show mode; watch it when the browser can.
    if (!film && typeof ResizeObserver !== "undefined") {
      this._remoteObserver = new ResizeObserver(() => {
        layout();
        repaint();
      });
      this._remoteObserver.observe(remoteContainer);
    }

    // ---- Subscribe to bus events ----

    bus.on("PAGE_LOADED", () => {
      playChannelChange(fxCanvas, repaint, prefersReducedMotion());
      help?.update(state.currentPageNum, state.lang);
    });

    // Live refresh: repaint at once, no channel-change effect (REQ-SHOW-011).
    bus.on("PAGE_REFRESHED", repaint);

    bus.on("SUBPAGE_TICK", repaint);

    bus.on("FLASH_TICK", () => {
      state.flashPhase = !state.flashPhase;
      repaint();
    });

    // A decision press resolved — repaint so the result line appears immediately.
    bus.on("DECISION_RESULT", repaint);

    // Decision metadata arrives after the page: refresh the remote keys when it does.
    bus.on("DECISION_META", () => remote.updateFastext(state.currentPage, decisionPending()));

    bus.on("LANG_CHANGED", (e) => {
      state.lang = e.lang;
      remote.updateLang(e.lang);
      lamp.setLang(e.lang);
      help?.update(state.currentPageNum, e.lang);
      document.documentElement.lang = e.lang;
    });

    bus.on("PAGE_NOT_FOUND", (_e) => {
      // TODO: display a built-in "Page not found" page.
    });

    // The user's first dial or key press cancels the default-page choice (REQ-SHOW-012).
    bus.onAny((e) => {
      if (USER_INPUT_EVENTS.has(e.type)) this._userActed = true;
    });

    // Flash timer (1 Hz — on/off each 500 ms)
    this._flashTimer = setInterval(() => bus.emit({ type: "FLASH_TICK" }), 500);

    // ---- Clock ----
    this._stopClock = startClock(this._renderer, state);

    // ---- Keyboard (same in both modes, REQ-FILM-003, REQ-SHOW-016) ----
    this._stopKeyboard = attachKeyboard(window, bus);

    // ---- Live show: first page, lamp and feed (REQ-SHOW-009, 011, 012) ----
    void this._startLive(lamp);

    // Prevent unused variable lint warnings
    void this._navigator;
  }

  /**
   * One GET /api/live decides the first page and the lamp; then the SSE stream takes over.
   * The first PAGE_REQUESTED waits for the probe (at most 800 ms), unless the user dialled or pressed
   * a key meanwhile: then the default is dropped and the user's choice stands.
   */
  private async _startLive(lamp: Lamp): Promise<void> {
    const bus = this._bus;
    const state = bus.state;

    const probe = await probeLive((url, init) => (init ? fetch(url, init) : fetch(url)));
    if (this._destroyed) return;

    lamp.set(probe.kind === "live" && probe.status.onAir);

    // Never override the user: a dial, a key press or a page already requested wins.
    if (!this._userActed && state.loadingPageNum === null && state.currentPageNum === null) {
      bus.emit({ type: "PAGE_REQUESTED", num: defaultPageFor(probe) });
    }

    if (typeof EventSource === "undefined") {
      console.warn("live stream: this browser has no EventSource; the ON AIR lamp will not update");
      return;
    }
    this._feed = new LiveFeed({
      open: browserSource,
      lamp,
      currentPageNum: () => state.currentPageNum,
      refresh: (num) => this._refreshPage(num),
      initialVersion: probe.kind === "live" ? probe.status.version : null,
      warn: (message) => console.warn(message),
    });
    this._feed.start();
  }

  /** Fetch a page again and hand it to the Navigator; the repaint has no channel-change effect. */
  private _refreshPage(num: string): void {
    fetchPage(num).then(
      (pages) => {
        if (this._destroyed) return;
        this._bus.emit({ type: "PAGE_REFRESHED", pages, num });
      },
      (err: unknown) => {
        // The old page stays on screen; say why, once.
        const reason = err instanceof Error ? err.message : String(err);
        console.warn(`live refresh of page ${num} failed: ${reason}`);
      }
    );
  }

  destroy(): void {
    this._destroyed = true;
    this._feed?.stop();
    this._feed = null;
    this._remoteObserver?.disconnect();
    this._remoteObserver = null;
    this._stopClock?.();
    this._stopKeyboard?.();
    if (this._onResize !== null) {
      window.removeEventListener("resize", this._onResize);
      this._onResize = null;
    }
    if (this._flashTimer !== null) {
      clearInterval(this._flashTimer);
      this._flashTimer = null;
    }
  }
}
