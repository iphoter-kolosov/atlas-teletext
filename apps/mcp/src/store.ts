/**
 * SQLite store — a single local file via the built-in node:sqlite module
 * (Node 22, `DatabaseSync`). Chosen over better-sqlite3 to avoid a native build
 * that fails on some hosts (architect's instruction). Synchronous and
 * transactional, so the one-time seal used-set update is atomic.
 *
 * Resettable by deleting the file (REQ-STO-001). Tests use `:memory:`.
 *
 * Run with `node --experimental-sqlite` on Node 22 LTS.
 *
 * Loading note: vite 5 (inside vitest 2) strips the `node:` prefix off
 * `node:sqlite` because it does not know the module, which breaks a static
 * `import … from "node:sqlite"` under the test runner. We therefore load the
 * module at runtime through `createRequire`, which bypasses vite's module graph
 * entirely, and keep only an `import type` (erased at compile time) for types.
 * This is a smaller, more contained change than bumping the whole package to
 * vitest 3 / vite 6 just so the bundler recognises the builtin.
 */

import { createRequire } from "node:module";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

// Runtime-only load of the builtin, invisible to vite's static resolver.
const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite") as {
  DatabaseSync: new (path: string) => DatabaseSyncType;
};

export type ChannelKind = "main" | "anon" | "showcase";
export type ActionState = "pending" | "decided" | "expired" | "broken";

export interface StoredPage {
  readonly channelId: string;
  readonly num: string;
  readonly subpage: number;
  readonly tti: string;
  readonly expiry: number | null;
}

export interface StoredAction {
  channelId: string;
  actionId: string;
  kind: string;
  amount: number | null;
  currency: string | null;
  recipient: string | null;
  pageVersion: number;
  expiry: number;
  mac: string;
  keyId: string;
  state: ActionState;
  chosenKey: string | null;
  decidedAt: number | null;
  /**
   * The page number this decision is laid onto (e.g. "101"), so the TV can map a
   * displayed page back to its action. Optional on input (older callers and test
   * fixtures may omit it); stored as null when absent.
   */
  pageNum?: string | null;
  /**
   * Short seal code (6 hex) of the previously SIGNED version that the current
   * pending version replaced (mcp-contract REQ-BRK-001). Null/absent when no
   * signed action was changed under the viewer.
   */
  brokenSeal?: string | null;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS channels (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  createdAt INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pages (
  channelId TEXT NOT NULL,
  num TEXT NOT NULL,
  subpage INTEGER NOT NULL,
  tti TEXT NOT NULL,
  expiry INTEGER,
  PRIMARY KEY (channelId, num, subpage)
);
CREATE TABLE IF NOT EXISTS actions (
  channelId TEXT NOT NULL,
  actionId TEXT NOT NULL,
  kind TEXT NOT NULL,
  amount INTEGER,
  currency TEXT,
  recipient TEXT,
  pageVersion INTEGER NOT NULL,
  expiry INTEGER NOT NULL,
  mac TEXT NOT NULL,
  keyId TEXT NOT NULL,
  state TEXT NOT NULL,
  chosenKey TEXT,
  decidedAt INTEGER,
  pageNum TEXT,
  brokenSeal TEXT,
  PRIMARY KEY (channelId, actionId)
);
CREATE TABLE IF NOT EXISTS used_seals (
  channelId TEXT NOT NULL,
  actionId TEXT NOT NULL,
  usedAt INTEGER NOT NULL,
  PRIMARY KEY (channelId, actionId)
);
`;

/** A raw SQLite row: unknown values keyed by column name. */
type Row = Record<string, unknown>;

function asString(v: unknown, col: string): string {
  if (typeof v !== "string") {
    throw new TypeError(`store: column '${col}' expected string, got ${typeof v}`);
  }
  return v;
}

function asNumber(v: unknown, col: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new TypeError(`store: column '${col}' expected number, got ${String(v)}`);
  }
  return v;
}

function asNullableNumber(v: unknown, col: string): number | null {
  if (v === null) return null;
  return asNumber(v, col);
}

function asNullableString(v: unknown, col: string): string | null {
  if (v === null) return null;
  return asString(v, col);
}

/** Map one raw row to a StoredPage, validating every column (no blind cast). */
function toStoredPage(row: Row): StoredPage {
  return {
    channelId: asString(row["channelId"], "channelId"),
    num: asString(row["num"], "num"),
    subpage: asNumber(row["subpage"], "subpage"),
    tti: asString(row["tti"], "tti"),
    expiry: asNullableNumber(row["expiry"], "expiry"),
  };
}

const ACTION_STATES: readonly ActionState[] = ["pending", "decided", "expired", "broken"];

/** Map one raw row to a StoredAction, validating every column (no blind cast). */
function toStoredAction(row: Row): StoredAction {
  const state = asString(row["state"], "state");
  if (!ACTION_STATES.includes(state as ActionState)) {
    throw new TypeError(`store: column 'state' has unknown value '${state}'`);
  }
  return {
    channelId: asString(row["channelId"], "channelId"),
    actionId: asString(row["actionId"], "actionId"),
    kind: asString(row["kind"], "kind"),
    amount: asNullableNumber(row["amount"], "amount"),
    currency: asNullableString(row["currency"], "currency"),
    recipient: asNullableString(row["recipient"], "recipient"),
    pageVersion: asNumber(row["pageVersion"], "pageVersion"),
    expiry: asNumber(row["expiry"], "expiry"),
    mac: asString(row["mac"], "mac"),
    keyId: asString(row["keyId"], "keyId"),
    state: state as ActionState,
    chosenKey: asNullableString(row["chosenKey"], "chosenKey"),
    decidedAt: asNullableNumber(row["decidedAt"], "decidedAt"),
    pageNum: asNullableString(row["pageNum"], "pageNum"),
    brokenSeal: asNullableString(row["brokenSeal"], "brokenSeal"),
  };
}

export class Store {
  private readonly db: DatabaseSyncType;

  constructor(path = ":memory:") {
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
    this.migrate();
  }

  /**
   * Bring a database file created by an older build up to the current schema
   * (REQ-BRK-007). `CREATE TABLE IF NOT EXISTS` never alters an existing table,
   * so a file written before `brokenSeal` existed would fail every INSERT.
   */
  private migrate(): void {
    const cols = this.db.prepare("PRAGMA table_info(actions)").all() as Row[];
    const names = new Set(cols.map((c) => asString(c["name"], "name")));
    if (!names.has("brokenSeal")) {
      this.db.exec("ALTER TABLE actions ADD COLUMN brokenSeal TEXT");
    }
  }

  close(): void {
    this.db.close();
  }

  // -- channels -----------------------------------------------------------

  ensureChannel(id: string, kind: ChannelKind, now: number): void {
    this.db
      .prepare("INSERT OR IGNORE INTO channels (id, kind, createdAt) VALUES (?, ?, ?)")
      .run(id, kind, now);
  }

  channelKind(id: string): ChannelKind | null {
    const row = this.db.prepare("SELECT kind FROM channels WHERE id = ?").get(id) as
      | { kind: ChannelKind }
      | undefined;
    return row ? row.kind : null;
  }

  // -- pages --------------------------------------------------------------

  putPage(page: StoredPage): void {
    this.db
      .prepare(
        "INSERT OR REPLACE INTO pages (channelId, num, subpage, tti, expiry) VALUES (?, ?, ?, ?, ?)",
      )
      .run(page.channelId, page.num, page.subpage, page.tti, page.expiry);
  }

  /** All subpages of a page in a channel, ordered by subpage. */
  getPageSubpages(channelId: string, num: string): StoredPage[] {
    const rows = this.db
      .prepare(
        "SELECT channelId, num, subpage, tti, expiry FROM pages WHERE channelId = ? AND num = ? ORDER BY subpage ASC",
      )
      .all(channelId, num) as Row[];
    return rows.map(toStoredPage);
  }

  countPages(channelId: string): number {
    const row = this.db
      .prepare("SELECT COUNT(DISTINCT num) AS n FROM pages WHERE channelId = ?")
      .get(channelId) as { n: number };
    return row.n;
  }

  /** Delete pages past their expiry; returns the number removed. */
  sweepExpiredPages(now: number): number {
    const res = this.db
      .prepare("DELETE FROM pages WHERE expiry IS NOT NULL AND expiry < ?")
      .run(now);
    return Number(res.changes);
  }

  // -- actions ------------------------------------------------------------

  putAction(a: StoredAction): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO actions
         (channelId, actionId, kind, amount, currency, recipient, pageVersion, expiry, mac, keyId, state, chosenKey, decidedAt, pageNum, brokenSeal)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        a.channelId,
        a.actionId,
        a.kind,
        a.amount,
        a.currency,
        a.recipient,
        a.pageVersion,
        a.expiry,
        a.mac,
        a.keyId,
        a.state,
        a.chosenKey,
        a.decidedAt,
        a.pageNum ?? null,
        a.brokenSeal ?? null,
      );
  }

  getAction(channelId: string, actionId: string): StoredAction | null {
    const row = this.db
      .prepare("SELECT * FROM actions WHERE channelId = ? AND actionId = ?")
      .get(channelId, actionId) as Row | undefined;
    return row ? toStoredAction(row) : null;
  }

  /**
   * The most recent action laid onto a given page number in a channel. Decisions
   * are 1:1 with their page in normal flow; if several share a page the newest
   * (highest expiry, then actionId) wins so the TV always posts the live one.
   */
  getActionByPage(channelId: string, num: string): StoredAction | null {
    const row = this.db
      .prepare(
        "SELECT * FROM actions WHERE channelId = ? AND pageNum = ? ORDER BY expiry DESC, actionId DESC LIMIT 1",
      )
      .get(channelId, num) as Row | undefined;
    return row ? toStoredAction(row) : null;
  }

  /** Test/seed helper: overwrite a stored action's amount to simulate a mutation. */
  setActionAmount(channelId: string, actionId: string, amount: number | null): void {
    this.db
      .prepare("UPDATE actions SET amount = ? WHERE channelId = ? AND actionId = ?")
      .run(amount, channelId, actionId);
  }

  /**
   * Record the human's decision. Any decision (sign or skip) also clears a
   * recorded `brokenSeal`: the new version has been seen and answered (REQ-BRK-005).
   */
  recordDecision(
    channelId: string,
    actionId: string,
    chosenKey: string,
    decidedAt: number,
  ): void {
    this.db
      .prepare(
        "UPDATE actions SET state = 'decided', chosenKey = ?, decidedAt = ?, brokenSeal = NULL WHERE channelId = ? AND actionId = ?",
      )
      .run(chosenKey, decidedAt, channelId, actionId);
  }

  // -- used seals (one-time verification) ---------------------------------

  /**
   * Atomically mark a seal used. Returns true if this is the first use, false if
   * it was already used (the INSERT is rejected by the primary key).
   */
  markSealUsed(channelId: string, actionId: string, usedAt: number): boolean {
    const res = this.db
      .prepare("INSERT OR IGNORE INTO used_seals (channelId, actionId, usedAt) VALUES (?, ?, ?)")
      .run(channelId, actionId, usedAt);
    return Number(res.changes) === 1;
  }

  /**
   * Forget the used mark of an action. Called only when `request_decision` stores
   * a NEW version (different seal) of the action, so that version can be decided;
   * the old seal can no longer verify because its mac no longer matches (REQ-BRK-001).
   */
  clearSealUsed(channelId: string, actionId: string): void {
    this.db
      .prepare("DELETE FROM used_seals WHERE channelId = ? AND actionId = ?")
      .run(channelId, actionId);
  }

  isSealUsed(channelId: string, actionId: string): boolean {
    const row = this.db
      .prepare("SELECT 1 AS x FROM used_seals WHERE channelId = ? AND actionId = ?")
      .get(channelId, actionId);
    return row !== undefined;
  }

  usedSet(channelId: string): Set<string> {
    const rows = this.db
      .prepare("SELECT actionId FROM used_seals WHERE channelId = ?")
      .all(channelId) as Row[];
    return new Set(rows.map((r) => asString(r["actionId"], "actionId")));
  }
}
