/** REQ-LIVE-014 — real files, real fs.watch: off air, then on air without a restart. */
import { appendFileSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { defaultConfig } from "../config.js";
import { readPageTti } from "../engine.js";
import { type Stand, startStand } from "../server.js";
import type { LiveStatus } from "./feed.js";

let stand: Stand | undefined;
let dir: string | undefined;

afterEach(async () => {
  await stand?.close();
  stand = undefined;
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

const AT = Math.floor((Date.now() - 3_600_000) / 900_000) * 900_000;
const line = (n: number): string =>
  JSON.stringify({
    v: 1,
    id: n.toString(16).padStart(8, "0"),
    agent: "Agent 3",
    kind: "signature",
    phase: "asked",
    urgency: "high",
    at: AT,
  });

/** Resolve with the first status that satisfies `pred`, or fail after `ms`. */
function waitFor(s: Stand, pred: (st: LiveStatus) => boolean, ms = 5000): Promise<LiveStatus> {
  return new Promise((resolve, reject) => {
    const check = (st: LiveStatus): void => {
      if (pred(st)) {
        off();
        clearTimeout(timer);
        resolve(st);
      }
    };
    const off = s.live.subscribe(check, () => reject(new Error("feed closed")));
    const timer = setTimeout(() => {
      off();
      reject(
        new Error(`no matching live status within ${ms} ms: ${JSON.stringify(s.live.status())}`)
      );
    }, ms);
    check(s.live.status());
  });
}

function page(s: Stand, num: string): string {
  const tti = readPageTti(s.engine, num, { now: Date.now() });
  if (tti === null) throw new Error(`page ${num} missing`);
  return tti;
}

describe("Atlas Live on a real file", () => {
  it("goes on air when the file appears, follows appends, and resets on truncation", async () => {
    dir = mkdtempSync(join(tmpdir(), "atlas-live-"));
    const file = join(dir, "events.jsonl");
    stand = await startStand({
      config: { ...defaultConfig({}), liveEventsFile: file },
      port: 0,
      host: "127.0.0.1",
    });
    expect(stand.live.status().onAir).toBe(false);
    expect(page(stand, "100")).toContain("Atlas Live (off air)");

    writeFileSync(file, `${line(1)}\n`);
    await waitFor(stand, (s) => s.onAir && s.accepted === 1);
    expect(page(stand, "100")).toContain("Atlas Live (on air)");

    appendFileSync(file, `${line(2)}\nnot json\n`);
    await waitFor(stand, (s) => s.accepted === 2 && s.rejected === 1);

    truncateSync(file, 0);
    await waitFor(stand, (s) => s.onAir && s.accepted === 0 && s.rejected === 0);
  }, 20_000);
});
