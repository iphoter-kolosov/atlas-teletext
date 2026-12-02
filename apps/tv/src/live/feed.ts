/**
 * Live feed: Server-Sent Events from /api/live/stream (tv-ui REQ-SHOW-009, REQ-SHOW-011). No polling.
 *
 * Every message sets the lamp; a new `version` while page 100 or 400–403 is displayed asks the app to
 * fetch that page again. The browser's EventSource reconnects by itself; between a stream error and the
 * next message the state is unknown, so the lamp goes dark.
 */
import { LIVE_STREAM_URL, parseLiveMessage, shouldRefresh } from "./live.js";

/** The slice of EventSource the feed needs; tests pass a fake. */
export interface LiveSource {
  onMessage(callback: (data: string) => void): void;
  onError(callback: () => void): void;
  close(): void;
}

export type SourceFactory = (url: string) => LiveSource;

/** Adapter around the browser EventSource. */
export function browserSource(url: string): LiveSource {
  const source = new EventSource(url);
  return {
    onMessage(callback) {
      source.addEventListener("message", (event: MessageEvent) => callback(String(event.data)));
    },
    onError(callback) {
      source.addEventListener("error", () => callback());
    },
    close() {
      source.close();
    },
  };
}

export interface FeedDeps {
  readonly open: SourceFactory;
  readonly lamp: { set(onAir: boolean): void };
  /** Number of the page on screen, or null before the first page. */
  readonly currentPageNum: () => string | null;
  /** Fetch this page again and repaint it without the channel effect. */
  readonly refresh: (num: string) => void;
  /** Version seen by the first GET /api/live, or null when that failed. */
  readonly initialVersion: number | null;
  /** One line for the console when a message is unusable. */
  readonly warn: (message: string) => void;
}

export class LiveFeed {
  private readonly _deps: FeedDeps;
  private _source: LiveSource | null = null;
  private _lastVersion: number | null;

  constructor(deps: FeedDeps) {
    this._deps = deps;
    this._lastVersion = deps.initialVersion;
  }

  /** Open the stream once. A second call does nothing. */
  start(): void {
    if (this._source !== null) return;
    const source = this._deps.open(LIVE_STREAM_URL);
    this._source = source;
    source.onMessage((data) => this._onMessage(data));
    source.onError(() => this._deps.lamp.set(false));
  }

  stop(): void {
    this._source?.close();
    this._source = null;
  }

  private _onMessage(data: string): void {
    const message = parseLiveMessage(data);
    if (!message.ok) {
      this._deps.warn(`live stream: ignored message (${message.reason})`);
      return;
    }
    const { status } = message;
    this._deps.lamp.set(status.onAir);

    const num = this._deps.currentPageNum();
    const refresh = num !== null && shouldRefresh(num, this._lastVersion, status.version);
    this._lastVersion = status.version;
    if (refresh) this._deps.refresh(num);
  }
}
