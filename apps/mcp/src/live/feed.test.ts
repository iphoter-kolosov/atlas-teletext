import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { LineSplitter, LiveFeed, OVERSIZE } from "./feed.js";
import { FakeClock, FakeFs, MemorySink } from "./test-support/fakes.js";
import { pageText, rowText } from "./test-support/page-tools.js";

const FILE = "/data/live.jsonl";
const NOW = Date.parse("2026-12-02T11:00:00Z");
const HOUR = 3_600_000;
const MIN = 60_000;

function line(n: number, at: number, over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    v: 1,
    id: n.toString(16).padStart(8, "0"),
    agent: "Agent 3",
    kind: "deploy",
    phase: "asked",
    urgency: "normal",
    at,
    ...over,
  });
}

/** `file: undefined` means LIVE_EVENTS_FILE is unset (an options object, so it is not defaulted). */
function setup(opts: { file: string | undefined } = { file: FILE }) {
  const fs = new FakeFs();
  const clock = new FakeClock(NOW);
  const sink = new MemorySink();
  const logs: string[] = [];
  const feed = new LiveFeed({ file: opts.file, sink, clock, fs, log: (m) => logs.push(m) });
  return { fs, clock, sink, feed, logs };
}

describe("LiveFeed: off air", () => {
  it("is off air when no file is configured, and still publishes 400-403 and 100", () => {
    const { feed, sink, fs } = setup({ file: undefined });
    feed.start();
    expect(fs.watcherCount()).toBe(0);
    expect(feed.status()).toEqual({ onAir: false, accepted: 0, rejected: 0, version: 1 });
    expect(rowText(sink.page("400"), 0)).toContain("OFF AIR");
    expect(rowText(sink.page("400"), 5)).toContain("DIAL 300");
    expect(rowText(sink.page("401"), 1)).toContain("DECISIONS WAITING: 0");
    expect(rowText(sink.page("403"), 18)).toContain("REJECTED LINES: 0");
    expect(rowText(sink.page("100"), 4)).toContain("400  Atlas Live (off air)");
    feed.close();
  });

  it("is off air when the file is missing, then goes on air when it appears", () => {
    const { feed, sink, fs } = setup();
    feed.start();
    expect(feed.status().onAir).toBe(false);
    fs.write(FILE, `${line(1, NOW - HOUR)}\n`);
    expect(feed.status()).toMatchObject({ onAir: true, accepted: 1, rejected: 0 });
    expect(rowText(sink.page("400"), 0)).toContain("ON AIR");
    expect(rowText(sink.page("100"), 4)).toContain("400  Atlas Live (on air)");
    feed.close();
  });

  it("goes off air and resets when the file disappears", () => {
    const { feed, fs, sink } = setup();
    fs.seed(FILE, `${line(1, NOW - HOUR)}\n`);
    feed.start();
    expect(feed.status().onAir).toBe(true);
    fs.remove(FILE);
    expect(feed.status()).toMatchObject({ onAir: false, accepted: 0, rejected: 0 });
    expect(rowText(sink.page("400"), 0)).toContain("OFF AIR");
    feed.close();
  });
});

describe("LiveFeed: reading", () => {
  it("reads the file once at start and keeps only the last 24 hours", () => {
    const { feed, fs } = setup();
    const lines = [
      line(1, NOW - HOUR),
      line(2, NOW - 25 * HOUR), // valid, but older than 24 h
      "not json",
      line(3, NOW - 2 * HOUR),
      "",
    ];
    fs.seed(FILE, `${lines.join("\n")}\n`);
    feed.start();
    expect(feed.status()).toMatchObject({ accepted: 3, rejected: 1 });
    expect(feed.snapshot().map((e) => e.id)).toEqual([
      (1).toString(16).padStart(8, "0"),
      (3).toString(16).padStart(8, "0"),
    ]);
    feed.close();
  });

  it("reads only the new bytes after an append", () => {
    const { feed, fs } = setup();
    const readSpy = vi.spyOn(fs, "read");
    fs.seed(FILE, `${line(1, NOW - HOUR)}\n`);
    feed.start();
    const first = `${line(1, NOW - HOUR)}\n`.length;
    fs.append(FILE, `${line(2, NOW - HOUR)}\n`);
    const last = readSpy.mock.calls[readSpy.mock.calls.length - 1];
    expect(last?.[1]).toBe(first);
    expect(feed.status().accepted).toBe(2);
    feed.close();
  });

  it("keeps a partial trailing line until its newline arrives", () => {
    const { feed, fs } = setup();
    fs.seed(FILE, "");
    feed.start();
    const full = line(1, NOW - HOUR);
    fs.append(FILE, full.slice(0, 40));
    expect(feed.status()).toMatchObject({ accepted: 0, rejected: 0 });
    fs.append(FILE, full.slice(40));
    expect(feed.status()).toMatchObject({ accepted: 0, rejected: 0 });
    fs.append(FILE, "\n");
    expect(feed.status()).toMatchObject({ accepted: 1, rejected: 0 });
    feed.close();
  });

  it("treats CRLF like LF", () => {
    const { feed, fs } = setup();
    fs.seed(FILE, `${line(1, NOW - HOUR)}\r\n${line(2, NOW - HOUR)}\r\n`);
    feed.start();
    expect(feed.status()).toMatchObject({ accepted: 2, rejected: 0 });
    feed.close();
  });

  it("does not split a multi-byte character across reads", () => {
    const { feed, fs } = setup();
    fs.seed(FILE, "");
    feed.start();
    const bytes = Buffer.from("é\n", "utf8"); // 0xC3 0xA9 0x0A
    fs.append(FILE, bytes.subarray(0, 1));
    fs.append(FILE, bytes.subarray(1));
    expect(feed.status()).toMatchObject({ accepted: 0, rejected: 1 });
    feed.close();
  });

  it("counts an oversize line once, however it arrives", () => {
    const { feed, fs } = setup();
    fs.seed(FILE, "");
    feed.start();
    const huge = "x".repeat(5000);
    fs.append(FILE, huge.slice(0, 1000));
    fs.append(FILE, huge.slice(1000));
    fs.append(FILE, `\n${line(1, NOW - HOUR)}\n`);
    expect(feed.status()).toMatchObject({ accepted: 1, rejected: 1 });
    feed.close();
  });

  it("truncation re-reads from 0 and resets events and counters", () => {
    const { feed, fs } = setup();
    fs.seed(FILE, `${line(1, NOW - HOUR)}\n${line(2, NOW - HOUR)}\n`);
    feed.start();
    expect(feed.status().accepted).toBe(2);
    fs.truncate(FILE, 0);
    expect(feed.status()).toMatchObject({ onAir: true, accepted: 0, rejected: 0 });
    expect(feed.snapshot()).toEqual([]);
    fs.append(FILE, `${line(3, NOW - HOUR)}\n`);
    expect(feed.status().accepted).toBe(1);
    feed.close();
  });

  it("a replaced file (new inode, even if longer) is re-read from 0", () => {
    const { feed, fs } = setup();
    fs.seed(FILE, `${line(1, NOW - HOUR)}\n`);
    feed.start();
    fs.write(FILE, `${line(5, NOW - HOUR)}\n${line(6, NOW - HOUR)}\n${line(7, NOW - HOUR)}\n`);
    expect(feed.status().accepted).toBe(3);
    expect(feed.snapshot().map((e) => e.id)).not.toContain((1).toString(16).padStart(8, "0"));
    feed.close();
  });

  it("never logs the content of a rejected line", () => {
    const { feed, fs, logs } = setup();
    fs.seed(FILE, '{"name":"Igor","amount":"EUR 12000"}\n');
    feed.start();
    expect(feed.status().rejected).toBe(1);
    expect(logs.join(" ")).not.toMatch(/Igor|12000/);
    feed.close();
  });

  it("logs a fixed message, not content, when reading fails", () => {
    const { feed, fs, logs } = setup();
    fs.seed(FILE, `${line(1, NOW - HOUR)}\n`);
    feed.start();
    vi.spyOn(fs, "read").mockImplementation(() => {
      throw Object.assign(new Error("secret path"), { code: "EIO" });
    });
    fs.append(FILE, `${line(2, NOW - HOUR)}\n`);
    expect(logs.some((l) => l.includes("EIO"))).toBe(true);
    expect(logs.join(" ")).not.toContain("secret path");
    feed.close();
  });
});

describe("LiveFeed: pages follow events", () => {
  it("regenerates the pages on every accepted event", () => {
    const { feed, fs, sink } = setup();
    fs.seed(FILE, "");
    feed.start();
    const puts = sink.puts;
    fs.append(FILE, `${line(1, NOW - HOUR, { agent: "Agent 12", phase: "done" })}\n`);
    expect(sink.puts).toBe(puts + 1);
    expect(pageText(sink.page("400"))).toContain("AGENT 12 DEPLOY DONE");
    fs.append(FILE, `${line(2, NOW - HOUR)}\n`);
    expect(sink.puts).toBe(puts + 2);
    feed.close();
  });

  it("the rejected counter on 403 follows the feed", () => {
    const { feed, fs, sink } = setup();
    fs.seed(FILE, "");
    feed.start();
    fs.append(FILE, "bad\nworse\n");
    expect(rowText(sink.page("403"), 18)).toContain("REJECTED LINES: 2");
    feed.close();
  });

  it("does not republish when nothing changed", () => {
    const { feed, fs, sink } = setup();
    fs.seed(FILE, `${line(1, NOW - HOUR)}\n`);
    feed.start();
    const puts = sink.puts;
    fs.notify(FILE);
    fs.notify("/data/other.txt");
    expect(sink.puts).toBe(puts);
    feed.close();
  });
});

describe("LiveFeed: time and shutdown", () => {
  it("has exactly one timer, to the next 15-minute boundary", () => {
    const { feed, clock } = setup();
    clock.t = NOW + 4 * MIN;
    feed.start();
    expect(clock.pending()).toEqual([{ at: NOW + 15 * MIN }]);
    feed.close();
  });

  it("re-renders on the boundary and re-arms the timer", () => {
    const { feed, clock, sink, fs } = setup();
    fs.seed(FILE, `${line(1, NOW - HOUR, { urgency: "high" })}\n`);
    feed.start();
    const puts = sink.puts;
    clock.advance(15 * MIN);
    expect(sink.puts).toBe(puts + 1);
    expect(clock.pending()).toEqual([{ at: NOW + 30 * MIN }]);
    feed.close();
  });

  it("an ask turns overdue on the boundary after its deadline", () => {
    const { feed, clock, sink, fs } = setup();
    // high urgency: deadline = at + 1 h = NOW + 15 min.
    fs.seed(FILE, `${line(1, NOW - 45 * MIN, { urgency: "high" })}\n`);
    feed.start();
    expect(sink.page("401").rows[4]?.cells[1]).not.toBe(0x08);
    clock.advance(15 * MIN);
    expect(sink.page("401").rows[4]?.cells[1]).toBe(0x08);
    feed.close();
  });

  it("drops events older than 24 h as time passes", () => {
    const { feed, clock, fs } = setup();
    fs.seed(FILE, `${line(1, NOW - 24 * HOUR)}\n`);
    feed.start();
    expect(feed.snapshot()).toHaveLength(1);
    clock.advance(15 * MIN);
    expect(feed.snapshot()).toHaveLength(0);
    feed.close();
  });

  it("close() stops watchers and timers and tells subscribers", () => {
    const { feed, clock, fs } = setup();
    fs.seed(FILE, `${line(1, NOW - HOUR)}\n`);
    feed.start();
    expect(fs.watcherCount()).toBe(2); // directory and file
    const closed = vi.fn();
    feed.subscribe(() => undefined, closed);
    feed.close();
    expect(fs.watcherCount()).toBe(0);
    expect(clock.pending()).toEqual([]);
    expect(closed).toHaveBeenCalledTimes(1);
    fs.append(FILE, `${line(2, NOW - HOUR)}\n`);
    expect(feed.status().accepted).toBe(1);
  });

  it("notifies subscribers with the status on every change", () => {
    const { feed, fs } = setup();
    fs.seed(FILE, "");
    feed.start();
    const seen: number[] = [];
    const off = feed.subscribe(
      (s) => seen.push(s.accepted),
      () => undefined
    );
    fs.append(FILE, `${line(1, NOW - HOUR)}\n`);
    fs.append(FILE, `${line(2, NOW - HOUR)}\n`);
    off();
    fs.append(FILE, `${line(3, NOW - HOUR)}\n`);
    expect(seen).toEqual([1, 2]);
    feed.close();
  });

  it("refuses to start twice", () => {
    const { feed } = setup();
    feed.start();
    expect(() => feed.start()).toThrow();
    feed.close();
  });

  it("does not poll: the source has no setInterval", () => {
    const src = readFileSync(fileURLToPath(new URL("./feed.ts", import.meta.url)), "utf8");
    expect(src).not.toContain("setInterval");
  });
});

describe("LineSplitter", () => {
  it("splits across chunks and keeps the partial line", () => {
    const s = new LineSplitter();
    expect(s.push("ab\ncd")).toEqual(["ab"]);
    expect(s.push("ef\ng")).toEqual(["cdef"]);
    expect(s.push("\n")).toEqual(["g"]);
  });

  it("flags a line longer than the cap", () => {
    const s = new LineSplitter();
    expect(s.push("x".repeat(1000))).toEqual([]);
    expect(s.push("y".repeat(1000))).toEqual([]);
    expect(s.push("\nok\n")).toEqual([OVERSIZE, "ok"]);
  });
});
