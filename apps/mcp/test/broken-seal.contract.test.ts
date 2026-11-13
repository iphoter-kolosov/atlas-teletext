/**
 * T-BRK (mcp-contract REQ-BRK-001…007, REQ-TEST-007): a signed action changed by
 * the agent must be visible to the viewer — `read_decision` carries `brokenSeal`
 * and the decision page shows "SEAL BROKEN - was <old code>" (red, flashing) on
 * the row under the seal until the new version is signed or skipped.
 */
import { decodeTti } from "@atlas/teletext";
import { describe, expect, it } from "vitest";
import {
  type Engine,
  type RequestDecisionInput,
  pressDecisionKey,
  readDecision,
  readPageTti,
  requestDecision,
} from "../src/engine.js";
import { Store } from "../src/store.js";
import { freshEngine, mainCtx } from "./helpers.js";

const RED = 0x01;
const FLASH = 0x08;
const BROKEN_ROW = 23;

const base: RequestDecisionInput = {
  actionId: "pay-1",
  kind: "money",
  amount: 12000,
  currency: "EUR",
  recipient: "ACME Ltd",
  pageVersion: 1,
  expiry: 2_000_000_000_000,
  prompt: "Sign payment",
  options: [
    { key: "red", label: "Sign" },
    { key: "yellow", label: "Skip" },
  ],
};

/** request_decision that must succeed; returns its page number and short seal code. */
function request(engine: Engine, input: RequestDecisionInput, now: number): { num: string; sealCode: string } {
  const r = requestDecision(engine, input, mainCtx(now));
  if (!r.ok) throw new Error(`request_decision failed: ${r.error.code}`);
  return r.value;
}

/** The cells of one row of the stored page, as the TV would decode them. */
function storedRow(engine: Engine, num: string, row: number, now: number): number[] {
  const tti = readPageTti(engine, num, mainCtx(now));
  if (tti === null) throw new Error(`page ${num} is not stored`);
  const decoded = decodeTti(tti);
  if (!decoded.ok) throw new Error(`stored page does not decode: ${decoded.error.reason}`);
  const cells = decoded.value[0]?.rows[row]?.cells;
  if (!cells) throw new Error(`row ${row} missing`);
  return [...cells];
}

function rowText(cells: readonly number[]): string {
  return cells.map((c) => (c >= 0x20 ? String.fromCharCode(c) : " ")).join("");
}

/** Sign `base`, then re-request it with `changed`; returns the old and new seal codes and the page. */
function signThenChange(
  engine: Engine,
  changed: Partial<RequestDecisionInput>,
): { oldCode: string; newCode: string; num: string } {
  const first = request(engine, base, 1000);
  const press = pressDecisionKey(engine, "pay-1", "red", mainCtx(1001));
  expect(press.status).toBe(200);
  const second = request(engine, { ...base, ...changed }, 1002);
  return { oldCode: first.sealCode, newCode: second.sealCode, num: second.num };
}

describe("T-BRK: a changed signed action shows SEAL BROKEN", () => {
  it("changed amount: read_decision has brokenSeal = old code, the page row says so in red + flash", () => {
    const engine = freshEngine();
    const { oldCode, newCode, num } = signThenChange(engine, { amount: 99000 });

    expect(newCode).not.toBe(oldCode);
    expect(readDecision(engine, "pay-1", mainCtx(1003))).toEqual({ state: "pending", brokenSeal: oldCode });

    const cells = storedRow(engine, num, BROKEN_ROW, 1003);
    expect(cells[0]).toBe(RED);
    expect(cells[1]).toBe(FLASH);
    expect(rowText(cells)).toContain(`SEAL BROKEN - was ${oldCode}`);
    // The seal row above still shows the NEW code.
    expect(rowText(storedRow(engine, num, 22, 1003))).toContain(`SEAL ${newCode}`);
  });

  it("changed recipient (amount untouched): same result", () => {
    const engine = freshEngine();
    const { oldCode, num } = signThenChange(engine, { recipient: "Evil Corp" });

    expect(readDecision(engine, "pay-1", mainCtx(1003))).toEqual({ state: "pending", brokenSeal: oldCode });
    const cells = storedRow(engine, num, BROKEN_ROW, 1003);
    expect(cells[0]).toBe(RED);
    expect(cells[1]).toBe(FLASH);
    expect(rowText(cells)).toContain(`SEAL BROKEN - was ${oldCode}`);
  });

  it("identical re-request: no brokenSeal, a decided action stays decided, no row", () => {
    const engine = freshEngine();
    const first = request(engine, base, 1000);
    pressDecisionKey(engine, "pay-1", "red", mainCtx(1001));
    const again = request(engine, base, 1002);

    expect(again.sealCode).toBe(first.sealCode);
    const read = readDecision(engine, "pay-1", mainCtx(1003));
    expect(read.state).toBe("decided");
    expect("brokenSeal" in read).toBe(false);
    expect(rowText(storedRow(engine, again.num, BROKEN_ROW, 1003))).not.toContain("SEAL BROKEN");
  });

  it("identical re-request of a never-signed decision: still plain pending, no row", () => {
    const engine = freshEngine();
    request(engine, base, 1000);
    const again = request(engine, base, 1001);

    expect(readDecision(engine, "pay-1", mainCtx(1002))).toEqual({ state: "pending" });
    expect(rowText(storedRow(engine, again.num, BROKEN_ROW, 1002))).not.toContain("SEAL BROKEN");
  });

  it("changing a never-signed decision records no brokenSeal (nothing was signed)", () => {
    const engine = freshEngine();
    request(engine, base, 1000);
    const second = request(engine, { ...base, amount: 99000 }, 1001);

    expect(readDecision(engine, "pay-1", mainCtx(1002))).toEqual({ state: "pending" });
    expect(rowText(storedRow(engine, second.num, BROKEN_ROW, 1002))).not.toContain("SEAL BROKEN");
  });

  it("a second change before the new version is decided keeps the ORIGINAL signed seal", () => {
    const engine = freshEngine();
    const { oldCode } = signThenChange(engine, { amount: 99000 });
    const third = request(engine, { ...base, amount: 123456 }, 1003);

    expect(readDecision(engine, "pay-1", mainCtx(1004))).toEqual({ state: "pending", brokenSeal: oldCode });
    expect(rowText(storedRow(engine, third.num, BROKEN_ROW, 1004))).toContain(`SEAL BROKEN - was ${oldCode}`);
  });

  it("an identical re-request while broken keeps the notice (page re-stored with the row)", () => {
    const engine = freshEngine();
    const { oldCode } = signThenChange(engine, { amount: 99000 });
    const again = request(engine, { ...base, amount: 99000 }, 1003);

    expect(readDecision(engine, "pay-1", mainCtx(1004))).toEqual({ state: "pending", brokenSeal: oldCode });
    expect(rowText(storedRow(engine, again.num, BROKEN_ROW, 1004))).toContain(`SEAL BROKEN - was ${oldCode}`);
  });

  it("signing the new version clears brokenSeal and the row", () => {
    const engine = freshEngine();
    const { num } = signThenChange(engine, { amount: 99000 });

    // The used mark of the old signature must not block the new version.
    const press = pressDecisionKey(engine, "pay-1", "red", mainCtx(1003));
    expect(press.status).toBe(200);

    const read = readDecision(engine, "pay-1", mainCtx(1004));
    expect(read.state).toBe("decided");
    expect("brokenSeal" in read).toBe(false);
    expect(engine.store.getAction("main", "pay-1")?.brokenSeal ?? null).toBeNull();
    expect(rowText(storedRow(engine, num, BROKEN_ROW, 1004))).not.toContain("SEAL BROKEN");
  });

  it("skipping the new version (yellow) clears brokenSeal and the row too", () => {
    const engine = freshEngine();
    const { num } = signThenChange(engine, { amount: 99000 });

    const press = pressDecisionKey(engine, "pay-1", "yellow", mainCtx(1003));
    expect(press.status).toBe(200);

    const read = readDecision(engine, "pay-1", mainCtx(1004));
    expect(read).toMatchObject({ state: "decided", key: "yellow" });
    expect("brokenSeal" in read).toBe(false);
    expect(rowText(storedRow(engine, num, BROKEN_ROW, 1004))).not.toContain("SEAL BROKEN");
  });

  it("the old seal cannot be replayed: a second press on the new version is SEAL_ALREADY_USED", () => {
    const engine = freshEngine();
    signThenChange(engine, { amount: 99000 });
    expect(pressDecisionKey(engine, "pay-1", "red", mainCtx(1003)).status).toBe(200);
    const replay = pressDecisionKey(engine, "pay-1", "red", mainCtx(1004));
    expect(replay.status).toBe(409);
    expect(replay.body.reason).toBe("SEAL_ALREADY_USED");
  });
});

describe("T-BRK: storage migration (REQ-BRK-007)", () => {
  it("a store opened on an actions table without brokenSeal gets the column and works", async () => {
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { createRequire } = await import("node:module");
    const dir = mkdtempSync(join(tmpdir(), "atlas-brk-"));
    const file = join(dir, "old.db");
    try {
      // Build the OLD schema (no brokenSeal) with the same builtin the store uses.
      const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as {
        DatabaseSync: new (path: string) => { exec(sql: string): void; close(): void };
      };
      const old = new DatabaseSync(file);
      old.exec(
        `CREATE TABLE actions (
           channelId TEXT NOT NULL, actionId TEXT NOT NULL, kind TEXT NOT NULL, amount INTEGER,
           currency TEXT, recipient TEXT, pageVersion INTEGER NOT NULL, expiry INTEGER NOT NULL,
           mac TEXT NOT NULL, keyId TEXT NOT NULL, state TEXT NOT NULL, chosenKey TEXT,
           decidedAt INTEGER, pageNum TEXT, PRIMARY KEY (channelId, actionId));`,
      );
      old.close();

      const store = new Store(file);
      store.putAction({
        channelId: "main",
        actionId: "a",
        kind: "money",
        amount: 1,
        currency: "EUR",
        recipient: "x",
        pageVersion: 1,
        expiry: 5,
        mac: "m",
        keyId: "k",
        state: "pending",
        chosenKey: null,
        decidedAt: null,
        pageNum: "101",
        brokenSeal: "D1C21A",
      });
      expect(store.getAction("main", "a")?.brokenSeal).toBe("D1C21A");
      store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
