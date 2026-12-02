/** REQ-LIVE-P03 and P04 — counters add up; chunking and truncation. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LiveFeed } from "./feed.js";
import { FakeClock, FakeFs, MemorySink } from "./test-support/fakes.js";

const FILE = "/data/live.jsonl";
const NOW = Date.parse("2026-12-02T11:00:00Z");
const SLOT = 900_000;

const validLine = fc
  .record({
    id: fc.integer({ min: 0, max: 20 }).map((n) => n.toString(16).padStart(8, "0")),
    agent: fc.integer({ min: 1, max: 99 }).map((n) => `Agent ${n}`),
    kind: fc.constantFrom("signature", "deploy", "job", "incident", "night"),
    phase: fc.constantFrom("asked", "done"),
    urgency: fc.constantFrom("low", "normal", "high", "critical"),
    at: fc.integer({ min: 0, max: 200 }).map((k) => NOW - k * SLOT),
  })
  .map((r) => JSON.stringify({ v: 1, ...r }));

const anyLine = fc.oneof(
  { weight: 3, arbitrary: validLine },
  { weight: 2, arbitrary: fc.string({ maxLength: 260 }).map((s) => s.replace(/\n/g, " ")) },
  { weight: 1, arbitrary: fc.constant("") },
  { weight: 1, arbitrary: fc.constant("x".repeat(250)) }
);

function make() {
  const fs = new FakeFs();
  const sink = new MemorySink();
  const feed = new LiveFeed({
    file: FILE,
    sink,
    clock: new FakeClock(NOW),
    fs,
    log: () => undefined,
  });
  return { fs, sink, feed };
}

/** Lines the contract counts: non-empty after removing one trailing \r. */
function nonEmpty(lines: string[]): number {
  return lines.filter((l) => (l.endsWith("\r") ? l.slice(0, -1) : l).length > 0).length;
}

function sortedSnapshot(feed: LiveFeed): string {
  return JSON.stringify(
    feed
      .snapshot()
      .map((e) => JSON.stringify(e))
      .sort()
  );
}

describe("P03 counters", () => {
  it("accepted + rejected equals the non-empty lines read", () => {
    fc.assert(
      fc.property(fc.array(anyLine, { maxLength: 50 }), (lines) => {
        const { fs, feed } = make();
        fs.seed(FILE, `${lines.join("\n")}\n`);
        feed.start();
        const s = feed.status();
        expect(s.accepted + s.rejected).toBe(nonEmpty(lines));
        feed.close();
      }),
      { numRuns: 200 }
    );
  });
});

describe("P04 chunking and truncation", () => {
  it("appending in arbitrary byte chunks equals one write", () => {
    fc.assert(
      fc.property(
        fc.array(anyLine, { maxLength: 30 }),
        fc.array(fc.nat({ max: 5000 }), { maxLength: 12 }),
        (lines, cuts) => {
          const bytes = Buffer.from(`${lines.join("\n")}\n`, "utf8");

          const whole = make();
          whole.fs.seed(FILE, bytes);
          whole.feed.start();

          const parts = make();
          parts.fs.seed(FILE, "");
          parts.feed.start();
          const points = [...new Set(cuts.map((c) => c % (bytes.length + 1)))].sort(
            (a, b) => a - b
          );
          let from = 0;
          for (const p of [...points, bytes.length]) {
            if (p > from) parts.fs.append(FILE, bytes.subarray(from, p));
            from = Math.max(from, p);
          }

          expect(parts.feed.status().accepted).toBe(whole.feed.status().accepted);
          expect(parts.feed.status().rejected).toBe(whole.feed.status().rejected);
          expect(sortedSnapshot(parts.feed)).toBe(sortedSnapshot(whole.feed));
          whole.feed.close();
          parts.feed.close();
        }
      ),
      { numRuns: 150 }
    );
  });

  it("the pages are identical however the bytes arrive", () => {
    fc.assert(
      fc.property(fc.array(validLine, { maxLength: 20 }), fc.nat({ max: 3000 }), (lines, cut) => {
        const bytes = Buffer.from(`${lines.join("\n")}\n`, "utf8");
        const point = cut % (bytes.length + 1);

        const whole = make();
        whole.fs.seed(FILE, bytes);
        whole.feed.start();

        const parts = make();
        parts.fs.seed(FILE, "");
        parts.feed.start();
        parts.fs.append(FILE, bytes.subarray(0, point));
        parts.fs.append(FILE, bytes.subarray(point));

        for (const num of ["400", "401", "402", "403", "100"]) {
          expect(parts.sink.page(num).rows.map((r) => r.cells)).toEqual(
            whole.sink.page(num).rows.map((r) => r.cells)
          );
        }
        whole.feed.close();
        parts.feed.close();
      }),
      { numRuns: 60 }
    );
  });

  it("truncation resets, and re-appending the same bytes restores the same state", () => {
    fc.assert(
      fc.property(fc.array(anyLine, { maxLength: 30 }), (lines) => {
        const text = `${lines.join("\n")}\n`;
        const { fs, feed } = make();
        fs.seed(FILE, text);
        feed.start();
        const before = { ...feed.status(), version: 0 };
        const snap = sortedSnapshot(feed);

        fs.truncate(FILE, 0);
        expect(feed.status()).toMatchObject({ accepted: 0, rejected: 0 });
        expect(feed.snapshot()).toEqual([]);

        fs.append(FILE, text);
        expect({ ...feed.status(), version: 0 }).toEqual(before);
        expect(sortedSnapshot(feed)).toBe(snap);
        feed.close();
      }),
      { numRuns: 100 }
    );
  });
});
