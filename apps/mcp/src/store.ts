/**
 * SQLite store — a single local file via the built-in node:sqlite module
 * (Node 22, `DatabaseSync`). Chosen over better-sqlite3 to avoid a native build
 * that fails on some hosts (architect's instruction). Synchronous and
 * transactional, so the one-time seal used-set update is atomic.
 *
 * Resettable by deleting the file (REQ-STO-001). Tests use `:memory:`.
 *
 * Run with `node --experimental-sqlite` on Node 22 LTS.
 */

import { DatabaseSync } from "node:sqlite";

export type ChannelKind = "main" | "anon";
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
  PRIMARY KEY (channelId, actionId)
);
CREATE TABLE IF NOT EXISTS used_seals (
  channelId TEXT NOT NULL,
  actionId TEXT NOT NULL,
  usedAt INTEGER NOT NULL,
  PRIMARY KEY (channelId, actionId)
);
`;

export class Store {
  private readonly db: DatabaseSync;

  constructor(path = ":memory:") {
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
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
      .all(channelId, num) as StoredPage[];
    return rows;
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
         (channelId, actionId, kind, amount, currency, recipient, pageVersion, expiry, mac, keyId, state, chosenKey, decidedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      );
  }

  getAction(channelId: string, actionId: string): StoredAction | null {
    const row = this.db
      .prepare("SELECT * FROM actions WHERE channelId = ? AND actionId = ?")
      .get(channelId, actionId) as StoredAction | undefined;
    return row ?? null;
  }

  /** Test/seed helper: overwrite a stored action's amount to simulate a mutation. */
  setActionAmount(channelId: string, actionId: string, amount: number | null): void {
    this.db
      .prepare("UPDATE actions SET amount = ? WHERE channelId = ? AND actionId = ?")
      .run(amount, channelId, actionId);
  }

  recordDecision(
    channelId: string,
    actionId: string,
    chosenKey: string,
    decidedAt: number,
  ): void {
    this.db
      .prepare(
        "UPDATE actions SET state = 'decided', chosenKey = ?, decidedAt = ? WHERE channelId = ? AND actionId = ?",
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

  isSealUsed(channelId: string, actionId: string): boolean {
    const row = this.db
      .prepare("SELECT 1 AS x FROM used_seals WHERE channelId = ? AND actionId = ?")
      .get(channelId, actionId);
    return row !== undefined;
  }

  usedSet(channelId: string): Set<string> {
    const rows = this.db
      .prepare("SELECT actionId FROM used_seals WHERE channelId = ?")
      .all(channelId) as { actionId: string }[];
    return new Set(rows.map((r) => r.actionId));
  }
}
