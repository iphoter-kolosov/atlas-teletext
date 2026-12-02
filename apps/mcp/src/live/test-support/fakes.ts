/** Fake file system, clock and page sink for LiveFeed tests. Not shipped. */

import { dirname } from "node:path";
import type { TeletextPage } from "@atlas/teletext";
import type { LiveClock, LiveFs } from "../feed.js";
import type { PageSink } from "../pages.js";

interface FakeFile {
  bytes: Buffer;
  ino: number;
}

export class FakeFs implements LiveFs {
  private readonly files = new Map<string, FakeFile>();
  private readonly watchers = new Set<{ path: string; cb: () => void }>();
  private nextIno = 1;

  stat(path: string): { size: number; ino: number } | null {
    const f = this.files.get(path);
    return f ? { size: f.bytes.length, ino: f.ino } : null;
  }

  read(path: string, position: number, length: number): Uint8Array {
    const f = this.files.get(path);
    if (!f) throw new Error("ENOENT");
    return f.bytes.subarray(position, position + length);
  }

  watch(path: string, onChange: () => void): { close(): void } {
    const w = { path, cb: onChange };
    this.watchers.add(w);
    return {
      close: () => {
        this.watchers.delete(w);
      },
    };
  }

  watcherCount(): number {
    return this.watchers.size;
  }

  /** Create or replace the file (new inode) and notify. */
  write(path: string, data: string | Buffer): void {
    this.files.set(path, { bytes: Buffer.from(data), ino: this.nextIno++ });
    this.notify(path);
  }

  /** Put content without notifying (the file exists before the feed starts). */
  seed(path: string, data: string | Buffer): void {
    this.files.set(path, { bytes: Buffer.from(data), ino: this.nextIno++ });
  }

  append(path: string, data: string | Buffer): void {
    const f = this.files.get(path);
    if (!f) throw new Error("ENOENT");
    f.bytes = Buffer.concat([f.bytes, Buffer.from(data)]);
    this.notify(path);
  }

  truncate(path: string, size: number): void {
    const f = this.files.get(path);
    if (!f) throw new Error("ENOENT");
    f.bytes = f.bytes.subarray(0, size);
    this.notify(path);
  }

  remove(path: string): void {
    this.files.delete(path);
    this.notify(path);
  }

  notify(path: string): void {
    for (const w of [...this.watchers]) {
      if (w.path === path || w.path === dirname(path)) w.cb();
    }
  }
}

export class FakeClock implements LiveClock {
  t: number;
  private nextId = 1;
  private timers: { id: number; at: number; fn: () => void }[] = [];

  constructor(start: number) {
    this.t = start;
  }

  now(): number {
    return this.t;
  }

  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.timers.push({ id, at: this.t + ms, fn });
    return id;
  }

  clearTimeout(handle: unknown): void {
    this.timers = this.timers.filter((x) => x.id !== handle);
  }

  pending(): { at: number }[] {
    return this.timers.map((x) => ({ at: x.at }));
  }

  /** Move time forward and run the timers that fall due, in order. */
  advance(ms: number): void {
    const target = this.t + ms;
    for (;;) {
      const due = this.timers.filter((x) => x.at <= target).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.timers = this.timers.filter((x) => x.id !== due.id);
      this.t = due.at;
      due.fn();
    }
    this.t = target;
  }
}

export class MemorySink implements PageSink {
  pages: readonly TeletextPage[] = [];
  puts = 0;

  put(pages: readonly TeletextPage[]): void {
    this.pages = pages;
    this.puts += 1;
  }

  page(num: string): TeletextPage {
    const found = this.pages.find(
      (p) => `${p.address.magazine}${p.address.page.toString(16).padStart(2, "0")}` === num
    );
    if (!found) throw new Error(`page ${num} was not published`);
    return found;
  }
}
