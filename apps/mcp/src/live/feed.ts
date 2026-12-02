/**
 * feed.ts — LiveFeed: the event-driven reader of LIVE_EVENTS_FILE (REQ-LIVE-007..014).
 *
 * No polling. `fs.watch` on the file and on its directory trigger `refresh()`,
 * which reads only the bytes after the remembered offset. One timer to the next
 * 15-minute boundary re-renders as time passes. The clock and the file system are
 * injected, so tests need neither real time nor real disk.
 *
 * A rejected line is only counted. Its content is never stored or logged: the
 * logger below is only ever called with fixed messages and error codes.
 */

import { closeSync, openSync, readSync, statSync, watch } from "node:fs";
import { dirname } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { LIVE_MAX_LINE, LIVE_ROUND_MS, type LiveEvent, parseLiveLine } from "./contract.js";
import { type PageSink, buildLiveIndexPage, buildLivePages } from "./pages.js";
import { buildLiveView } from "./view.js";

/** Events older than this leave the model (REQ-LIVE-007). */
export const LIVE_WINDOW_MS = 24 * 3_600_000;
const CHUNK = 65_536;
/** Longest buffered partial line: 200 characters, a possible `\r`, and one more. */
const MAX_BUFFER = LIVE_MAX_LINE + 2;

// ---------------------------------------------------------------------------
// injected dependencies
// ---------------------------------------------------------------------------

export interface LiveFs {
  /** Size and inode of the file, or null when it does not exist. */
  stat(path: string): { size: number; ino: number } | null;
  /** Up to `length` bytes starting at `position`. */
  read(path: string, position: number, length: number): Uint8Array;
  /** Call `onChange` on any change of the file or directory. */
  watch(path: string, onChange: () => void): { close(): void };
}

export interface LiveClock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

function errorCode(e: unknown): string {
  if (typeof e === "object" && e !== null && "code" in e && typeof e.code === "string") {
    return e.code;
  }
  return e instanceof Error ? e.name : "UNKNOWN";
}

export const nodeLiveFs: LiveFs = {
  stat(path) {
    try {
      const s = statSync(path);
      return { size: s.size, ino: s.ino };
    } catch (e) {
      const code = errorCode(e);
      if (code === "ENOENT" || code === "ENOTDIR") return null;
      throw e;
    }
  },
  read(path, position, length) {
    const fd = openSync(path, "r");
    try {
      const buf = Buffer.alloc(length);
      const n = readSync(fd, buf, 0, length, position);
      return buf.subarray(0, n);
    } finally {
      closeSync(fd);
    }
  },
  watch(path, onChange) {
    const watcher = watch(path, { persistent: false }, () => onChange());
    // A watched file that disappears raises 'error' on some platforms; refresh() will see it.
    watcher.on("error", () => onChange());
    return watcher;
  },
};

export const realClock: LiveClock = {
  now: () => Date.now(),
  setTimeout(fn, ms) {
    const handle = setTimeout(fn, ms);
    handle.unref();
    return handle;
  },
  clearTimeout(handle) {
    clearTimeout(handle as NodeJS.Timeout);
  },
};

// ---------------------------------------------------------------------------
// line splitter
// ---------------------------------------------------------------------------

/** Marks a line that grew past the buffer cap; counted once as rejected. */
export const OVERSIZE = Symbol("oversize");

/**
 * Splits text into lines at `\n`, across chunks. Keeps a partial trailing line
 * until its newline arrives, and never buffers more than MAX_BUFFER characters.
 */
export class LineSplitter {
  private buf = "";
  private overflow = false;

  push(text: string): (string | typeof OVERSIZE)[] {
    const out: (string | typeof OVERSIZE)[] = [];
    let start = 0;
    for (;;) {
      const nl = text.indexOf("\n", start);
      if (nl === -1) {
        this.append(text.slice(start));
        return out;
      }
      this.append(text.slice(start, nl));
      out.push(this.overflow ? OVERSIZE : this.buf);
      this.buf = "";
      this.overflow = false;
      start = nl + 1;
    }
  }

  private append(s: string): void {
    if (this.overflow) return;
    if (this.buf.length + s.length > MAX_BUFFER) {
      this.overflow = true;
      this.buf = "";
    } else {
      this.buf += s;
    }
  }
}

// ---------------------------------------------------------------------------
// LiveFeed
// ---------------------------------------------------------------------------

export interface LiveStatus {
  readonly onAir: boolean;
  readonly accepted: number;
  readonly rejected: number;
  readonly version: number;
}

export interface LiveFeedOptions {
  /** LIVE_EVENTS_FILE, or undefined for off air. */
  readonly file: string | undefined;
  readonly sink: PageSink;
  readonly clock?: LiveClock;
  readonly fs?: LiveFs;
  /** Fixed messages and error codes only; never line content. */
  readonly log?: (message: string) => void;
}

interface Subscriber {
  readonly listener: (status: LiveStatus) => void;
  readonly onClose: () => void;
}

export class LiveFeed {
  private readonly file: string | undefined;
  private readonly sink: PageSink;
  private readonly clock: LiveClock;
  private readonly fs: LiveFs;
  private readonly log: (message: string) => void;

  private readonly events = new Map<string, LiveEvent>();
  private readonly subscribers = new Set<Subscriber>();
  private splitter = new LineSplitter();
  private decoder = new StringDecoder("utf8");
  private present = false;
  private ino: number | null = null;
  private offset = 0;
  private accepted = 0;
  private rejected = 0;
  private version = 0;

  private started = false;
  private closed = false;
  private fileWatcher: { close(): void } | null = null;
  private dirWatcher: { close(): void } | null = null;
  private timer: unknown = null;

  constructor(options: LiveFeedOptions) {
    this.file = options.file;
    this.sink = options.sink;
    this.clock = options.clock ?? realClock;
    this.fs = options.fs ?? nodeLiveFs;
    this.log = options.log ?? ((m) => process.stderr.write(`${m}\n`));
  }

  status(): LiveStatus {
    return {
      onAir: this.present,
      accepted: this.accepted,
      rejected: this.rejected,
      version: this.version,
    };
  }

  /** The events currently held (copy). */
  snapshot(): LiveEvent[] {
    return [...this.events.values()];
  }

  /** `listener` runs on every change; `onClose` when the feed closes. */
  subscribe(listener: (status: LiveStatus) => void, onClose: () => void): () => void {
    const sub: Subscriber = { listener, onClose };
    this.subscribers.add(sub);
    return () => {
      this.subscribers.delete(sub);
    };
  }

  start(): void {
    if (this.started) throw new Error("LiveFeed already started");
    this.started = true;
    if (this.file !== undefined) {
      this.guard("watch directory", () => {
        this.dirWatcher = this.fs.watch(dirname(this.file as string), () => this.onWatch());
      });
    }
    this.guard("initial read", () => this.refresh(true));
    this.armTimer();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.fileWatcher?.close();
    this.dirWatcher?.close();
    this.fileWatcher = null;
    this.dirWatcher = null;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    for (const sub of this.subscribers) sub.onClose();
    this.subscribers.clear();
  }

  // -- internals -----------------------------------------------------------

  private onWatch(): void {
    if (this.closed) return;
    this.guard("refresh", () => this.refresh(false));
  }

  private guard(what: string, fn: () => void): void {
    try {
      fn();
    } catch (e) {
      this.log(`live feed: ${what} failed (${errorCode(e)})`);
    }
  }

  private reset(): void {
    this.offset = 0;
    this.splitter = new LineSplitter();
    this.decoder = new StringDecoder("utf8");
    this.events.clear();
    this.accepted = 0;
    this.rejected = 0;
  }

  private refresh(force: boolean): void {
    const file = this.file;
    if (file === undefined) {
      if (force) this.publish();
      return;
    }
    let changed = false;
    const st = this.fs.stat(file);
    if (st === null) {
      if (this.present) {
        this.present = false;
        this.ino = null;
        this.reset();
        changed = true;
      }
      this.detachFileWatch();
    } else {
      if (!this.present) {
        this.present = true;
        changed = true;
      }
      const replaced = this.ino !== null && st.ino !== this.ino;
      if (replaced || st.size < this.offset) {
        this.reset();
        changed = true;
      }
      if (replaced) this.detachFileWatch();
      this.ino = st.ino;
      this.attachFileWatch(file);
      if (st.size > this.offset && this.readNew(file, st.size)) changed = true;
    }
    if (changed || force) this.publish();
  }

  private attachFileWatch(file: string): void {
    if (this.fileWatcher !== null) return;
    this.guard("watch file", () => {
      this.fileWatcher = this.fs.watch(file, () => this.onWatch());
    });
  }

  private detachFileWatch(): void {
    this.fileWatcher?.close();
    this.fileWatcher = null;
  }

  /** Read [offset, size). Returns true when a counter changed. */
  private readNew(file: string, size: number): boolean {
    const now = this.clock.now();
    const before = this.accepted + this.rejected;
    while (this.offset < size) {
      const bytes = this.fs.read(file, this.offset, Math.min(CHUNK, size - this.offset));
      if (bytes.length === 0) break;
      this.offset += bytes.length;
      for (const item of this.splitter.push(this.decoder.write(Buffer.from(bytes)))) {
        this.ingest(item, now);
      }
    }
    return this.accepted + this.rejected !== before;
  }

  private ingest(item: string | typeof OVERSIZE, now: number): void {
    if (item === OVERSIZE) {
      this.rejected += 1;
      return;
    }
    const line = item.endsWith("\r") ? item.slice(0, -1) : item;
    if (line.length === 0) return;
    const event = parseLiveLine(line, now);
    if (event === null) {
      this.rejected += 1;
      return;
    }
    this.accepted += 1;
    if (event.at >= now - LIVE_WINDOW_MS) {
      this.events.set(
        `${event.id}|${event.phase}|${event.agent}|${event.kind}|${event.urgency}|${event.at}`,
        event
      );
    }
  }

  private prune(now: number): void {
    for (const [key, event] of this.events) {
      if (event.at < now - LIVE_WINDOW_MS) this.events.delete(key);
    }
  }

  private publish(): void {
    const now = this.clock.now();
    this.prune(now);
    this.version += 1;
    const view = buildLiveView({
      events: [...this.events.values()],
      onAir: this.present,
      accepted: this.accepted,
      rejected: this.rejected,
      now,
    });
    this.sink.put([...buildLivePages(view), buildLiveIndexPage(view.onAir)], now);
    const status = this.status();
    for (const sub of this.subscribers) sub.listener(status);
  }

  private armTimer(): void {
    if (this.closed) return;
    const now = this.clock.now();
    const next = (Math.floor(now / LIVE_ROUND_MS) + 1) * LIVE_ROUND_MS;
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      if (this.closed) return;
      this.guard("re-render", () => this.publish());
      this.armTimer();
    }, next - now);
  }
}
