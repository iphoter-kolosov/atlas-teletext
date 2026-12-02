/**
 * Typed state record, TvEvent union, and minimal event bus.
 *
 * No external dependencies. ~30 lines of bus logic.
 */
import type { TeletextPage } from "@atlas/teletext";
import type { DecisionMeta } from "../api/decision-api.js";

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export interface TvState {
  /** Currently displayed page (null while loading or before first load). */
  currentPage: TeletextPage | null;
  /** Current subpage index within `subpages`. */
  currentSubpageIndex: number;
  /** All subpages for the current page number. */
  subpages: TeletextPage[];
  /** Partial dial input: "" | "d" | "dd" */
  dialBuffer: string;
  /** True while a page is being fetched. */
  loading: boolean;
  /** The page number currently being loaded, or null. */
  loadingPageNum: string | null;
  /** True when subpage rotation is frozen. */
  hold: boolean;
  /** True when concealed text should be revealed. */
  reveal: boolean;
  /** Toggled at 1 Hz for flash animation. */
  flashPhase: boolean;
  /** Interface language. */
  lang: "en" | "hu" | "ru";
  /** Result of last decision key POST. */
  decisionResult: "ok" | "error" | null;
  /** Page number of the page currently displayed (so decision meta maps to it). */
  currentPageNum: string | null;
  /** Decision carried by the current page, or null for an ordinary page. */
  currentDecision: DecisionMeta | null;
  /** The result line to overlay after a decision press (e.g. "SIGNED"), or null. */
  decisionResultText: string | null;
}

export function initialState(): TvState {
  return {
    currentPage: null,
    currentSubpageIndex: 0,
    subpages: [],
    dialBuffer: "",
    loading: false,
    loadingPageNum: null,
    hold: false,
    reveal: false,
    flashPhase: true,
    lang: "en",
    decisionResult: null,
    currentPageNum: null,
    currentDecision: null,
    decisionResultText: null,
  };
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export type FastextColourKey = "red" | "green" | "yellow" | "cyan";

export type TvEvent =
  | { type: "PAGE_LOADED"; pages: TeletextPage[]; num?: string }
  /** The displayed page was fetched again (live refresh, REQ-SHOW-011): repaint, no channel-change effect. */
  | { type: "PAGE_REFRESHED"; pages: TeletextPage[]; num: string }
  | { type: "PAGE_NOT_FOUND"; num: string }
  | { type: "DIGIT_ENTERED"; digit: string }
  | { type: "PAGE_REQUESTED"; num: string }
  | { type: "FASTEXT_PRESSED"; key: 0 | 1 | 2 | 3 }
  | { type: "INDEX_PRESSED" }
  | { type: "HOLD_PRESSED" }
  | { type: "REVEAL_PRESSED" }
  | { type: "SUBPAGE_TICK" }
  | { type: "FLASH_TICK" }
  | { type: "LANG_CHANGED"; lang: "en" | "hu" | "ru" }
  | { type: "DECISION_META"; num: string; meta: DecisionMeta | null }
  | { type: "DECISION_KEY"; actionId: string; key: FastextColourKey }
  | { type: "DECISION_RESULT"; result: "ok" | "error"; text: string };

// ---------------------------------------------------------------------------
// Event bus
// ---------------------------------------------------------------------------

export type EventHandler<E extends TvEvent = TvEvent> = (event: E) => void;

export class TvStateBus {
  private readonly _state: TvState;
  private readonly _handlers: Map<string, Array<EventHandler>> = new Map();

  constructor(state: TvState) {
    this._state = state;
  }

  get state(): TvState {
    return this._state;
  }

  /**
   * Subscribe to a specific event type.
   * Returns an unsubscribe function.
   */
  on<T extends TvEvent["type"]>(
    type: T,
    handler: EventHandler<Extract<TvEvent, { type: T }>>
  ): () => void {
    if (!this._handlers.has(type)) {
      this._handlers.set(type, []);
    }
    const arr = this._handlers.get(type);
    if (arr) {
      arr.push(handler as EventHandler);
    }
    return () => {
      const h = this._handlers.get(type);
      if (h) {
        const idx = h.indexOf(handler as EventHandler);
        if (idx !== -1) h.splice(idx, 1);
      }
    };
  }

  /** Subscribe to all events. */
  onAny(handler: EventHandler): () => void {
    const key = "__any__";
    if (!this._handlers.has(key)) {
      this._handlers.set(key, []);
    }
    const arr = this._handlers.get(key);
    if (arr) arr.push(handler);
    return () => {
      const h = this._handlers.get(key);
      if (h) {
        const idx = h.indexOf(handler);
        if (idx !== -1) h.splice(idx, 1);
      }
    };
  }

  /** Emit an event to all matching subscribers. */
  emit(event: TvEvent): void {
    // Specific handlers
    const specific = this._handlers.get(event.type);
    if (specific) {
      for (const h of [...specific]) {
        h(event);
      }
    }
    // Any-handlers
    const any = this._handlers.get("__any__");
    if (any) {
      for (const h of [...any]) {
        h(event);
      }
    }
  }
}
