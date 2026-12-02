/**
 * REQ-LIVE-P02 — for any lines fed to a LiveFeed, every rendered page keeps to
 * 40-cell rows, G0 text, and the template vocabulary.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LiveFeed } from "./feed.js";
import { vocabulary } from "./phrases.js";
import { FakeClock, FakeFs, MemorySink } from "./test-support/fakes.js";
import { pageText, pageWords, rowText } from "./test-support/page-tools.js";

const FILE = "/data/live.jsonl";
const NOW = Date.parse("2026-12-02T11:00:00Z");
const SLOT = 900_000;
const KINDS = ["signature", "deploy", "job", "incident", "night"] as const;

const validLine = fc
  .record({
    id: fc.integer({ min: 0, max: 30 }).map((n) => n.toString(16).padStart(8, "0")),
    agent: fc.integer({ min: 1, max: 99 }).map((n) => `Agent ${n}`),
    kind: fc.constantFrom(...KINDS),
    phase: fc.constantFrom("asked", "done"),
    urgency: fc.constantFrom("low", "normal", "high", "critical"),
    at: fc.integer({ min: 0, max: 200 }).map((k) => NOW - k * SLOT),
  })
  .map((r) => JSON.stringify({ v: 1, ...r }));

const hostileLine = fc
  .record({
    name: fc.constantFrom("Igor", "Maria", "x@y.io"),
    amount: fc.constantFrom("EUR 12000", "USD 5", "0.01 BTC"),
    url: fc.constantFrom("https://x.io", "ftp://secret.example/path"),
    drop: fc.boolean(),
  })
  .map((x) =>
    JSON.stringify({
      v: 1,
      id: "abcdef12",
      agent: "Agent 3",
      kind: "deploy",
      phase: "asked",
      urgency: "low",
      at: NOW - SLOT,
      ...(x.drop ? {} : { name: x.name }),
      amount: x.amount,
      url: x.url,
    })
  );

const junkLine = fc
  .oneof(fc.fullUnicodeString({ maxLength: 120 }), fc.string({ maxLength: 300 }))
  .map((s) => s.replace(/\n/g, " "));

const anyLine = fc.oneof(
  { weight: 4, arbitrary: validLine },
  { weight: 2, arbitrary: hostileLine },
  { weight: 2, arbitrary: junkLine }
);

function feedLines(lines: string[]) {
  const fs = new FakeFs();
  const sink = new MemorySink();
  fs.seed(FILE, `${lines.join("\n")}\n`);
  const feed = new LiveFeed({
    file: FILE,
    sink,
    clock: new FakeClock(NOW),
    fs,
    log: () => undefined,
  });
  feed.start();
  return { feed, sink };
}

describe("P02 nothing leaks to a page", () => {
  it("rows ≤ 40 cells, 7-bit cells, words inside the template vocabulary", () => {
    const vocab = vocabulary();
    fc.assert(
      fc.property(fc.array(anyLine, { maxLength: 40 }), (lines) => {
        const { feed, sink } = feedLines(lines);
        expect(sink.pages.length).toBe(5);
        for (const page of sink.pages) {
          expect(page.rows).toHaveLength(25);
          for (const row of page.rows) {
            expect(row.cells).toHaveLength(40);
            for (const c of row.cells) expect(c >= 0 && c <= 0x7f).toBe(true);
          }
          for (const w of pageWords(page)) expect(vocab.has(w), w).toBe(true);
        }
        feed.close();
      }),
      { numRuns: 150 }
    );
  });

  it("no hostile value ever appears on any page", () => {
    fc.assert(
      fc.property(fc.array(anyLine, { maxLength: 30 }), (lines) => {
        const { feed, sink } = feedLines(lines);
        for (const page of sink.pages) {
          const text = pageText(page).toUpperCase();
          for (const bad of ["IGOR", "MARIA", "12000", "HTTPS", "X.IO", "SECRET", "BTC", "FTP"]) {
            expect(text).not.toContain(bad);
          }
        }
        feed.close();
      }),
      { numRuns: 150 }
    );
  });

  it("the counters on page 403 equal the feed's counters", () => {
    fc.assert(
      fc.property(fc.array(anyLine, { maxLength: 30 }), (lines) => {
        const { feed, sink } = feedLines(lines);
        const s = feed.status();
        expect(rowText(sink.page("403"), 17)).toContain(`ACCEPTED: ${s.accepted}`);
        expect(rowText(sink.page("403"), 18)).toContain(`REJECTED LINES: ${s.rejected}`);
        feed.close();
      }),
      { numRuns: 100 }
    );
  });
});
