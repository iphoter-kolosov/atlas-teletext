/**
 * Navigator — wires dial, page-api, subpage rotation, HOLD, REVEAL, and the
 * sealed-decision flow into the TV state bus.
 *
 * Decision flow (part 4 / open question 3): when the loaded page carries a
 * decision, the four colour keys post the decision's actionId with the chosen
 * colour (not the page number) and the TV overlays the result line without a
 * reload. On an ordinary page the colour keys navigate via Fastext as before.
 *
 * Live refresh (REQ-SHOW-011): PAGE_REFRESHED replaces the pages of the page that is on
 * screen without touching rotation, HOLD, the dial buffer or the decision state.
 */
import { formatPageAddress } from "@atlas/teletext";
import { type DecisionMeta, fetchDecisionMeta } from "../api/decision-api.js";
import type { FastextKeyName } from "../api/keys-api.js";
import { PageNotFoundError, fetchPage } from "../api/page-api.js";
import type { TvStateBus } from "../state/tv-state.js";
import { pressDecision } from "./decision-flow.js";
import { dialDigit, dialReset } from "./dial.js";
import type { DialState } from "./dial.js";

/** Fastext slot index → colour name (red 0, green 1, yellow 2, cyan 3). */
const KEY_COLOUR: Record<0 | 1 | 2 | 3, FastextKeyName> = {
  0: "red",
  1: "green",
  2: "yellow",
  3: "cyan",
};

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

    // Wire Fastext press — decision press on a decision page, else navigate.
    this._bus.on("FASTEXT_PRESSED", (e) => {
      const state = this._bus.state;
      const decision = state.currentDecision;
      if (decision) {
        // A colour key on a decision page posts the actionId + seal, never the num.
        void this._pressDecision(decision, KEY_COLOUR[e.key]);
        return;
      }
      const page = state.currentPage;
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

    // Wire PAGE_LOADED — start rotation if multiple subpages; fetch decision meta.
    this._bus.on("PAGE_LOADED", (e) => {
      this._stopRotation();
      this._clearSearchTimeout();
      this._bus.state.subpages = e.pages;
      this._bus.state.currentSubpageIndex = 0;
      this._bus.state.currentPage = e.pages[0] ?? null;
      this._bus.state.loading = false;
      this._bus.state.loadingPageNum = null;
      this._bus.state.hold = false;
      // A freshly loaded page has no decision result yet, and no decision until
      // the metadata fetch below resolves.
      this._bus.state.currentPageNum = e.num ?? null;
      this._bus.state.currentDecision = null;
      this._bus.state.decisionResult = null;
      this._bus.state.decisionResultText = null;

      if (e.num) this._loadDecisionMeta(e.num);

      if (e.pages.length > 1 && e.pages[0]) {
        const cycleMs = (e.pages[0].cycleTime ?? 8) * 1000;
        this._rotationTimer = setInterval(() => {
          this._bus.emit({ type: "SUBPAGE_TICK" });
        }, cycleMs);
      }
    });

    // Wire PAGE_REFRESHED — live refresh of the page on screen (REQ-SHOW-011).
    this._bus.on("PAGE_REFRESHED", (e) => {
      const state = this._bus.state;
      // The user moved on while the fetch was running: drop the late answer.
      if (e.num !== state.currentPageNum) return;
      if (e.pages.length === 0) return;
      state.subpages = e.pages;
      // Keep the subpage on screen when it still exists, otherwise the last one.
      state.currentSubpageIndex = Math.min(state.currentSubpageIndex, e.pages.length - 1);
      state.currentPage = e.pages[state.currentSubpageIndex] ?? null;
    });

    // Wire DECISION_META — store the decision carried by the current page.
    this._bus.on("DECISION_META", (e) => {
      // Ignore a late fetch for a page we have since navigated away from.
      if (e.num !== this._bus.state.currentPageNum) return;
      this._bus.state.currentDecision = e.meta;
    });

    // Wire DECISION_RESULT — record the overlay line for the repaint.
    this._bus.on("DECISION_RESULT", (e) => {
      this._bus.state.decisionResult = e.result;
      this._bus.state.decisionResultText = e.text;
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
          this._bus.emit({ type: "PAGE_LOADED", pages, num });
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

  /** Fetch decision metadata for a page and publish it to the bus. */
  private _loadDecisionMeta(num: string): void {
    void fetchDecisionMeta(num).then((meta) => {
      this._bus.emit({ type: "DECISION_META", num, meta });
    });
  }

  /** Post a decision press and publish the result line (no page reload). */
  private async _pressDecision(decision: DecisionMeta, key: FastextKeyName): Promise<void> {
    const outcome = await pressDecision(decision.actionId, key);
    this._bus.emit({
      type: "DECISION_RESULT",
      result: outcome.ok ? "ok" : "error",
      text: outcome.text,
    });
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
