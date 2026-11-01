/**
 * Navigator — wires dial, page-api, subpage rotation, HOLD, REVEAL
 * into the TV state bus.
 */
import { formatPageAddress } from "@atlas/teletext";
import { PageNotFoundError, fetchPage } from "../api/page-api.js";
import type { TvStateBus } from "../state/tv-state.js";
import { dialDigit, dialReset } from "./dial.js";
import type { DialState } from "./dial.js";

export class Navigator {
  private readonly _bus: TvStateBus;
  private _dialState: DialState = dialReset();
  private _rotationTimer: ReturnType<typeof setInterval> | null = null;
  private _abortController: AbortController | null = null;
  private _searchTimeoutId: ReturnType<typeof setTimeout> | null = null;

  constructor(bus: TvStateBus) {
    this._bus = bus;

    // Wire digit input
    this._bus.on("DIGIT_ENTERED", (e) => {
      const out = dialDigit(this._dialState, e.digit);
      if (out.type === "buffered") {
        this._dialState = { buffer: out.buffer };
        this._bus.state.dialBuffer = out.buffer;
      } else if (out.type === "complete") {
        this._dialState = dialReset();
        this._bus.state.dialBuffer = "";
        this._bus.emit({ type: "PAGE_REQUESTED", num: out.pageNum });
      }
    });

    // Wire page request
    this._bus.on("PAGE_REQUESTED", (e) => {
      this.loadPage(e.num);
    });

    // Wire Fastext press
    this._bus.on("FASTEXT_PRESSED", (e) => {
      const page = this._bus.state.currentPage;
      if (!page) return;
      const link = page.fastextLinks[e.key];
      if (!link || !link.present) return;
      const target = formatPageAddress(link.address);
      this._bus.emit({ type: "PAGE_REQUESTED", num: target });
    });

    // Wire INDEX press
    this._bus.on("INDEX_PRESSED", () => {
      this._bus.emit({ type: "PAGE_REQUESTED", num: "100" });
    });

    // Wire HOLD press
    this._bus.on("HOLD_PRESSED", () => {
      this.toggleHold();
    });

    // Wire REVEAL press
    this._bus.on("REVEAL_PRESSED", () => {
      this._bus.state.reveal = !this._bus.state.reveal;
    });

    // Wire SUBPAGE_TICK
    this._bus.on("SUBPAGE_TICK", () => {
      this.advanceSubpage();
    });

    // Wire PAGE_LOADED — start rotation if multiple subpages
    this._bus.on("PAGE_LOADED", (e) => {
      this._stopRotation();
      this._clearSearchTimeout();
      this._bus.state.subpages = e.pages;
      this._bus.state.currentSubpageIndex = 0;
      this._bus.state.currentPage = e.pages[0] ?? null;
      this._bus.state.loading = false;
      this._bus.state.loadingPageNum = null;
      this._bus.state.hold = false;

      if (e.pages.length > 1 && e.pages[0]) {
        const cycleMs = (e.pages[0].cycleTime ?? 8) * 1000;
        this._rotationTimer = setInterval(() => {
          this._bus.emit({ type: "SUBPAGE_TICK" });
        }, cycleMs);
      }
    });

    // Wire PAGE_NOT_FOUND
    this._bus.on("PAGE_NOT_FOUND", () => {
      this._bus.state.loading = false;
      this._bus.state.loadingPageNum = null;
    });
  }

  /**
   * Load page by number. Cancels any in-flight request.
   */
  loadPage(num: string): void {
    // Cancel in-flight
    if (this._abortController) {
      this._abortController.abort();
    }
    this._stopRotation();
    this._clearSearchTimeout();

    this._bus.state.loading = true;
    this._bus.state.loadingPageNum = num;

    const controller = new AbortController();
    this._abortController = controller;

    // 10-second timeout for "searching" → PAGE_NOT_FOUND
    this._searchTimeoutId = setTimeout(() => {
      if (!controller.signal.aborted) {
        controller.abort();
        this._bus.emit({ type: "PAGE_NOT_FOUND", num });
      }
    }, 10_000);

    fetchPage(num).then(
      (pages) => {
        if (controller.signal.aborted) return;
        this._clearSearchTimeout();
        if (pages.length === 0) {
          this._bus.emit({ type: "PAGE_NOT_FOUND", num });
        } else {
          this._bus.emit({ type: "PAGE_LOADED", pages });
        }
      },
      (err: unknown) => {
        if (controller.signal.aborted) return;
        this._clearSearchTimeout();
        if (err instanceof PageNotFoundError) {
          this._bus.emit({ type: "PAGE_NOT_FOUND", num });
        } else {
          this._bus.emit({ type: "PAGE_NOT_FOUND", num });
        }
      }
    );
  }

  /**
   * Toggle HOLD state.
   */
  toggleHold(): void {
    const state = this._bus.state;
    state.hold = !state.hold;
  }

  /**
   * Advance to the next subpage (called on SUBPAGE_TICK).
   */
  advanceSubpage(): void {
    const state = this._bus.state;
    if (state.hold) return;
    if (state.subpages.length <= 1) return;
    const next = (state.currentSubpageIndex + 1) % state.subpages.length;
    state.currentSubpageIndex = next;
    state.currentPage = state.subpages[next] ?? null;
  }

  private _stopRotation(): void {
    if (this._rotationTimer !== null) {
      clearInterval(this._rotationTimer);
      this._rotationTimer = null;
    }
  }

  private _clearSearchTimeout(): void {
    if (this._searchTimeoutId !== null) {
      clearTimeout(this._searchTimeoutId);
      this._searchTimeoutId = null;
    }
  }
}
