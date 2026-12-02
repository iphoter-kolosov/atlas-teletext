import { describe, expect, it } from "vitest";
import { LiveFeed } from "./feed.js";
import { FakeClock, FakeFs, MemorySink } from "./test-support/fakes.js";
import { pageText, rowText } from "./test-support/page-tools.js";

const FILE = "/data/live.jsonl";
const NOW = Date.parse("2026-12-02T11:00:00Z");
const HOUR = 3_600_000;

function valid(n: number, over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    v: 1,
    id: n.toString(16).padStart(8, "0"),
    agent: "Agent 3",
    kind: "deploy",
    phase: "asked",
    urgency: "low",
    at: NOW - HOUR,
    ...over,
  });
}

const IGOR = JSON.stringify({
  v: 1,
  id: "abcdef12",
  agent: "Agent 3",
  kind: "deploy",
  phase: "asked",
  urgency: "low",
  at: NOW - HOUR,
  name: "Igor",
  amount: "EUR 12000",
  url: "https://x.io",
});

function run(text: string) {
  const fs = new FakeFs();
  const sink = new MemorySink();
  fs.seed(FILE, text);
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

describe("privacy through the whole path", () => {
  it("the Igor line is rejected and nothing from it reaches any page", () => {
    expect(IGOR.length).toBeLessThanOrEqual(200);
    const { feed, sink } = run(`${valid(1)}\n${IGOR}\n${valid(2, { phase: "done" })}\n`);
    expect(feed.status()).toMatchObject({ accepted: 2, rejected: 1 });
    for (const page of sink.pages) {
      const text = pageText(page).toUpperCase();
      for (const word of ["IGOR", "12000", "HTTPS", "X.IO", "EUR", "ABCDEF12"]) {
        expect(text, `${word} on ${page.address.magazine}${page.address.page}`).not.toContain(word);
      }
    }
    feed.close();
  });

  it("the id of an accepted event is never shown", () => {
    const { feed, sink } = run(`${valid(0xabcdef, { id: "deadbeef" })}\n`);
    for (const page of sink.pages) {
      expect(pageText(page).toUpperCase()).not.toContain("DEADBEEF");
    }
    feed.close();
  });

  it("the counter on page 403 equals the rejected counter, and accepted likewise", () => {
    const text = [valid(1), "nope", IGOR, valid(2), "{}", "[]", valid(3)].join("\n");
    const { feed, sink } = run(`${text}\n`);
    const s = feed.status();
    expect(s).toMatchObject({ accepted: 3, rejected: 4 });
    expect(rowText(sink.page("403"), 17)).toContain(`ACCEPTED: ${s.accepted}`);
    expect(rowText(sink.page("403"), 18)).toContain(`REJECTED LINES: ${s.rejected}`);
    feed.close();
  });

  it("text a hostile line puts in values never appears, even when the line is valid JSON", () => {
    const hostile = JSON.stringify({
      v: 1,
      id: "abcdef12",
      agent: "Agent 3 (Igor)",
      kind: "deploy; DROP TABLE",
      phase: "asked",
      urgency: "low",
      at: NOW - HOUR,
    });
    const { feed, sink } = run(`${hostile}\n`);
    expect(feed.status()).toMatchObject({ accepted: 0, rejected: 1 });
    for (const page of sink.pages) {
      expect(pageText(page).toUpperCase()).not.toMatch(/IGOR|DROP/);
    }
    feed.close();
  });
});
