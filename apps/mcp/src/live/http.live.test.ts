/** REQ-LIVE-027/028 — /api/live and /api/live/stream on the real stand. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { defaultConfig } from "../config.js";
import { type Stand, startStand } from "../server.js";

const stands: Stand[] = [];
const dirs: string[] = [];

afterEach(async () => {
  for (const s of stands.splice(0)) await s.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tempFile(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), "atlas-live-"));
  dirs.push(dir);
  const file = join(dir, "events.jsonl");
  writeFileSync(file, content);
  return file;
}

async function boot(liveEventsFile?: string): Promise<Stand> {
  const config = { ...defaultConfig({}), ...(liveEventsFile ? { liveEventsFile } : {}) };
  const stand = await startStand({ config, port: 0, host: "127.0.0.1" });
  stands.push(stand);
  return stand;
}

const AT = Math.floor((Date.now() - 3_600_000) / 900_000) * 900_000;
const good = JSON.stringify({
  v: 1,
  id: "abcdef12",
  agent: "Agent 3",
  kind: "deploy",
  phase: "asked",
  urgency: "low",
  at: AT,
});

/** Read SSE `data:` events from a response until `count` have arrived. */
async function readEvents(res: Response, count: number): Promise<unknown[]> {
  const reader = (res.body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const out: unknown[] = [];
  while (out.length < count) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx = buf.indexOf("\n\n");
    while (idx !== -1) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      if (block.startsWith("data: ")) out.push(JSON.parse(block.slice(6)));
      idx = buf.indexOf("\n\n");
    }
  }
  await reader.cancel();
  return out;
}

describe("GET /api/live", () => {
  it("reports off air with zero counters when no file is configured", async () => {
    const stand = await boot();
    const res = await fetch(`${stand.url}/api/live`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(["onAir", "accepted", "rejected", "version"]);
    expect(body).toMatchObject({ onAir: false, accepted: 0, rejected: 0 });
  });

  it("reports on air with the counters of the file", async () => {
    const stand = await boot(tempFile(`${good}\nnot json\n`));
    const body = (await (await fetch(`${stand.url}/api/live`)).json()) as Record<string, unknown>;
    expect(body).toMatchObject({ onAir: true, accepted: 1, rejected: 1 });
    expect(typeof body.version).toBe("number");
  });

  it("serves pages 400-403 to an anonymous visitor", async () => {
    const stand = await boot(tempFile(`${good}\n`));
    for (const num of ["400", "401", "402", "403", "100"]) {
      const res = await fetch(`${stand.url}/api/pages/${num}`);
      expect(res.status, `page ${num}`).toBe(200);
    }
    const p400 = await (await fetch(`${stand.url}/api/pages/400`)).text();
    expect(p400).toContain("PN,40000");
  });
});

describe("GET /api/live/stream", () => {
  it("sends the status on connect and on every change", async () => {
    const stand = await boot(tempFile(`${good}\n`));
    const res = await fetch(`${stand.url}/api/live/stream`);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const events = readEvents(res, 2);
    // A change: append a line to the watched file.
    const { appendFileSync } = await import("node:fs");
    const file = `${dirs[0] ?? ""}/events.jsonl`;
    await new Promise((r) => setTimeout(r, 100));
    appendFileSync(file, "junk\n");
    const [first, second] = (await events) as Record<string, unknown>[];
    expect(first).toMatchObject({ onAir: true, accepted: 1, rejected: 0 });
    expect(second).toMatchObject({ onAir: true, accepted: 1, rejected: 1 });
    expect(Number(second?.version)).toBeGreaterThan(Number(first?.version));
  }, 15_000);

  it("ends the stream when the stand closes", async () => {
    const stand = await boot();
    const res = await fetch(`${stand.url}/api/live/stream`);
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    await reader.read(); // the initial status
    await stand.close();
    stands.splice(stands.indexOf(stand), 1);
    let done = false;
    for (let i = 0; i < 10 && !done; i++) done = (await reader.read()).done;
    expect(done).toBe(true);
  }, 15_000);
});
