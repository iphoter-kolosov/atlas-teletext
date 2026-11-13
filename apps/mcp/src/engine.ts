/**
 * engine.ts — the three operations behind the MCP tools and the TV HTTP API,
 * as plain functions over a shared context (store + channels + config). Contract
 * tests call these directly against an in-memory store, so they are fast and need
 * no network. server.ts wires them onto the stdio and streamable-HTTP transports;
 * http.ts wraps them for the TV.
 */

import {
  type Interrupt,
  buildIndexPage,
  layoutMagazines,
  mergeByDedupeKey,
  orderQueue,
  validateEvent,
} from "@atlas/editor";
import { buildSandboxPages } from "@atlas/sandbox";
import { type SealableAction, isBroken, seal, shortCode, verify } from "@atlas/seal";
import {
  ABSENT_LINK,
  ALPHA_COLOUR_CODE,
  ATTR,
  type FastextLink,
  PageBuilder,
  type TeletextPage,
  type TeletextRow,
  decodeTti,
  encodeTti,
  formatPageAddress,
  makePageAddress,
} from "@atlas/teletext";
import { Channels, type ResolvedChannel } from "./channels.js";
import type { Config } from "./config.js";
import { validatePageInput } from "./contract.js";
import { type Result, fail, ok } from "./errors.js";
import { type StoredAction, Store } from "./store.js";

export interface Engine {
  readonly store: Store;
  readonly channels: Channels;
  readonly config: Config;
}

export function createEngine(config: Config, dbPath = ":memory:"): Engine {
  const store = new Store(dbPath);
  const channels = new Channels(config, store);
  return { store, channels, config };
}

export interface CallContext {
  readonly token?: string;
  /** The visitor's channel key (header `x-atlas-channel` / MCP `?channel=`). */
  readonly channelKey?: string;
  readonly sessionId?: string;
  readonly now: number;
}

/** Row on a decision page where the short seal code is stamped for display. */
const SEAL_ROW = 22;

/** Row under the seal row where "SEAL BROKEN - was <code>" is stamped (REQ-BRK-004). */
const BROKEN_SEAL_ROW = SEAL_ROW + 1;

/** Text every broken-seal row starts with (after the two attribute cells). */
const BROKEN_SEAL_PREFIX = "SEAL BROKEN - was ";

/**
 * Return a copy of `page` with "SEAL hhhhhh" stamped (yellow) on the seal row, so
 * the human can see the code the seal is bound to (product.md mechanic 2). Pure:
 * the input page is not mutated. Display only — verification uses the full mac.
 */
function stampSealCode(page: TeletextPage, sealCode: string): TeletextPage {
  const label = `SEAL ${sealCode}`.slice(0, 39);
  const cells: number[] = new Array(40).fill(0x20);
  cells[0] = ALPHA_COLOUR_CODE.yellow; // one-cell colour attribute
  for (let i = 0; i < label.length && i + 1 < 40; i++) {
    cells[i + 1] = label.charCodeAt(i);
  }
  const stampedRow: TeletextRow = { cells, isDoubleHeightShadow: false };
  const rows = page.rows.map((r, i) => (i === SEAL_ROW ? stampedRow : r));
  return { ...page, rows };
}

/**
 * Return a copy of `page` with "SEAL BROKEN - was <previous code>" on the row under
 * the seal row, red and flashing (REQ-BRK-004). Cell 0 = alpha red, cell 1 = flash
 * (both Set-After spacing attributes, so the text from cell 2 on is red and
 * flashing), text from cell 2. Pure.
 */
function stampBrokenSeal(page: TeletextPage, previousCode: string): TeletextPage {
  const label = `${BROKEN_SEAL_PREFIX}${previousCode}`.slice(0, 38);
  const cells: number[] = new Array(40).fill(0x20);
  cells[0] = ALPHA_COLOUR_CODE.red;
  cells[1] = ATTR.FLASH;
  for (let i = 0; i < label.length; i++) {
    cells[i + 2] = label.charCodeAt(i);
  }
  const row: TeletextRow = { cells, isDoubleHeightShadow: false };
  const rows = page.rows.map((r, i) => (i === BROKEN_SEAL_ROW ? row : r));
  return { ...page, rows };
}

/** True when `row` is exactly the broken-seal row written by `stampBrokenSeal`. */
function isBrokenSealRow(row: TeletextRow): boolean {
  if (row.cells[0] !== ALPHA_COLOUR_CODE.red || row.cells[1] !== ATTR.FLASH) return false;
  const text = String.fromCharCode(...row.cells.slice(2, 2 + BROKEN_SEAL_PREFIX.length));
  return text === BROKEN_SEAL_PREFIX;
}

/**
 * Rewrite the stored decision page without its broken-seal row (REQ-BRK-005).
 * Only a row that IS the broken-seal row is blanked; anything else on that row is
 * left alone. A stored page that does not decode is an invariant violation (we
 * wrote it), so it throws rather than being skipped silently.
 */
function clearBrokenSealRow(engine: Engine, channelId: string, num: string): void {
  for (const sub of engine.store.getPageSubpages(channelId, num)) {
    const decoded = decodeTti(sub.tti);
    if (!decoded.ok) {
      throw new Error(`stored page ${num} does not decode: ${decoded.error.reason}`);
    }
    const page = decoded.value[0];
    if (!page) throw new Error(`stored page ${num} decoded to no page`);
    const blank: TeletextRow = { cells: new Array(40).fill(0x20), isDoubleHeightShadow: false };
    const rows = page.rows.map((r, i) => (i === BROKEN_SEAL_ROW && isBrokenSealRow(r) ? blank : r));
    engine.store.putPage({
      channelId,
      num: sub.num,
      subpage: sub.subpage,
      tti: encodeTti({ ...page, rows }),
      expiry: sub.expiry,
    });
  }
}

/**
 * Return a copy of `page` with a header on row 0: "<num>  DECISIONS" in green,
 * matching the showcase 101 seed page. The editor's magazine layout starts at
 * row 1 and leaves row 0 blank, so a live `request_decision` page rendered through
 * the layout had no header (the architect's defect). This gives it the same header
 * row as the showcase, by page number, without touching the editor. Pure.
 */
function withDecisionHeader(page: TeletextPage): TeletextPage {
  const num = formatPageAddress(page.address);
  const label = `${num}  DECISIONS`.slice(0, 39);
  const cells: number[] = new Array(40).fill(0x20);
  cells[0] = ALPHA_COLOUR_CODE.green; // one-cell colour attribute
  for (let i = 0; i < label.length && i + 1 < 40; i++) {
    cells[i + 1] = label.charCodeAt(i);
  }
  const headerRow: TeletextRow = { cells, isDoubleHeightShadow: false };
  const rows = page.rows.map((r, i) => (i === 0 ? headerRow : r));
  return { ...page, rows };
}

// ---------------------------------------------------------------------------
// publish_page
// ---------------------------------------------------------------------------

export interface PublishPageOutput {
  readonly num: string;
  readonly subpages: number;
}

export function publishPage(engine: Engine, input: unknown, ctx: CallContext): Result<PublishPageOutput> {
  const channel = engine.channels.resolve(ctx, ctx.now);
  const rate = engine.channels.checkRate(channel.id, ctx.now);
  if (!rate.ok) return rate;

  const validated = validatePageInput(input);
  if (!validated.ok) return validated;

  const tti = encodeTti(validated.value.page);
  const num = validated.value.num;

  const limits = engine.channels.checkPageLimits(channel, num, 1, tti);
  if (!limits.ok) return limits;

  storePage(engine, channel, num, validated.value.page, ctx.now);
  return ok({ num, subpages: 1 });
}

function storePage(
  engine: Engine,
  channel: ResolvedChannel,
  num: string,
  page: TeletextPage,
  now: number,
): void {
  engine.store.putPage({
    channelId: channel.id,
    num,
    subpage: page.address.subpage,
    tti: encodeTti(page),
    expiry: engine.channels.expiryFor(channel, now),
  });
}

// ---------------------------------------------------------------------------
// request_decision
// ---------------------------------------------------------------------------

export interface RequestDecisionInput {
  readonly actionId: string;
  readonly kind: string;
  readonly amount: number | null;
  readonly currency: string | null;
  readonly recipient: string | null;
  readonly pageVersion: number;
  readonly expiry: number;
  readonly prompt: string;
  readonly options: readonly { key: string; label: string }[];
}

export interface RequestDecisionOutput {
  readonly num: string;
  readonly sealCode: string;
}

export function requestDecision(
  engine: Engine,
  input: RequestDecisionInput,
  ctx: CallContext,
): Result<RequestDecisionOutput> {
  const channel = engine.channels.resolve(ctx, ctx.now);
  const rate = engine.channels.checkRate(channel.id, ctx.now);
  if (!rate.ok) return rate;

  // Shape the decision as an editor event and validate it (≤ 4 distinct colour keys).
  const event = {
    id: input.actionId,
    agent: "mcp",
    kind: "decision",
    title: input.prompt,
    body: input.amount !== null ? `${input.currency ?? ""} ${input.amount}`.trim() : "",
    urgency: "high",
    deadline: input.expiry,
    dedupeKey: input.actionId,
    receivedAt: ctx.now,
    decision: { actionId: input.actionId, prompt: input.prompt, options: input.options },
  };
  const valid = validateEvent(event);
  if (!valid.ok) {
    return fail({ code: "SCHEMA_INVALID", reason: valid.error.reason, field: "options" });
  }

  const action: SealableAction = {
    actionId: input.actionId,
    kind: input.kind,
    amount: input.amount,
    currency: input.currency,
    recipient: input.recipient,
    pageVersion: input.pageVersion,
    expiry: input.expiry,
  };
  const s = seal(action, channel.serverKey, channel.keyId);
  const code = shortCode(s);

  // Was this action requested before? If the seal differs, the agent changed a
  // bound field after the human may have signed it (REQ-BRK-001/002/006).
  const prev = engine.store.getAction(channel.id, input.actionId);
  const sameVersion = prev !== null && prev.mac === s.mac;
  let brokenSeal: string | null = null;
  if (prev !== null) {
    if (sameVersion) {
      brokenSeal = prev.brokenSeal ?? null; // identical re-request: nothing new broke
    } else if (prev.state === "decided") {
      brokenSeal = shortCode(sealOf(prev)); // a SIGNED version was changed under the viewer
    } else {
      brokenSeal = prev.brokenSeal ?? null; // keep the last signed seal until this one is decided
    }
  }

  // Lay the decision onto its 1xx page via the editor.
  const queued = orderQueue(mergeByDedupeKey([valid.value]));
  const pages = layoutMagazines(queued);
  const laidOut = pages[0];
  if (!laidOut) {
    return fail({ code: "SCHEMA_INVALID", reason: "decision produced no page", field: "options" });
  }
  // The editor's magazine layout starts at row 1 and leaves row 0 blank; a live
  // decision page must carry the same header row as the showcase 101 (the
  // architect found live request_decision pages had no header). Add it before the
  // seal stamp so the page reads "<num>  DECISIONS" on row 0 like the seed page.
  const withHeader = withDecisionHeader(laidOut);
  // Stamp the seal code so the decision page shows what the seal is bound to.
  const sealed = stampSealCode(withHeader, code);
  // A signed version was changed: say so, in red, flashing, under the seal code.
  const decisionPage = brokenSeal !== null ? stampBrokenSeal(sealed, brokenSeal) : sealed;
  const num = formatPageAddress(decisionPage.address);

  const tti = encodeTti(decisionPage);
  const limits = engine.channels.checkPageLimits(channel, num, 1, tti);
  if (!limits.ok) return limits;

  storePage(engine, channel, num, decisionPage, ctx.now);

  // Identical re-request: the stored action (decided or pending) stays exactly as
  // it is. Resetting a signed action to pending here would also strand it, because
  // its used mark would stay and the same seal could never be pressed again.
  if (prev !== null && sameVersion) {
    return ok({ num, sealCode: code });
  }

  // A NEW version replaces the old one: its seal has not been used, so the human
  // can decide it. The old seal can no longer verify (its mac does not match).
  if (prev !== null) engine.store.clearSealUsed(channel.id, input.actionId);

  engine.store.putAction({
    channelId: channel.id,
    actionId: action.actionId,
    kind: action.kind,
    amount: action.amount,
    currency: action.currency,
    recipient: action.recipient,
    pageVersion: action.pageVersion,
    expiry: action.expiry,
    mac: s.mac,
    keyId: s.keyId,
    state: "pending",
    chosenKey: null,
    decidedAt: null,
    pageNum: num,
    brokenSeal,
  });

  return ok({ num, sealCode: code });
}

// ---------------------------------------------------------------------------
// read_decision
// ---------------------------------------------------------------------------

export type DecisionState =
  | { state: "unknown" }
  /** `brokenSeal`: short code of the signed version this pending one replaced. */
  | { state: "pending"; brokenSeal?: string }
  | { state: "decided"; key: string; decidedAt: number }
  | { state: "expired" }
  | { state: "broken"; reason: string };

export function readDecision(engine: Engine, actionId: string, ctx: CallContext): DecisionState {
  const channel = engine.channels.resolve(ctx, ctx.now);
  // Own channel first; for an anonymous visitor fall back to the showcase so a
  // seeded decision is readable before they have pressed a key (REQ-SAFE-010).
  let stored = engine.store.getAction(channel.id, actionId);
  let serverKey = channel.serverKey;
  let keyId = channel.keyId;
  if (!stored && channel.kind === "anon") {
    const show = engine.channels.showcase(ctx.now);
    stored = engine.store.getAction(show.id, actionId);
    serverKey = show.serverKey;
    keyId = show.keyId;
  }
  if (!stored) return { state: "unknown" };

  if (stored.state === "decided" && stored.chosenKey && stored.decidedAt !== null) {
    return { state: "decided", key: stored.chosenKey, decidedAt: stored.decidedAt };
  }

  const action = toAction(stored);
  const presented = {
    actionId: stored.actionId,
    pageVersion: stored.pageVersion,
    expiry: stored.expiry,
    mac: stored.mac,
    keyId: stored.keyId,
  };
  const broken = isBroken(action, presented, serverKey, keyId, ctx.now);
  if (broken === "SEAL_EXPIRED") return { state: "expired" };
  if (broken !== null) return { state: "broken", reason: broken };
  if (stored.brokenSeal) return { state: "pending", brokenSeal: stored.brokenSeal };
  return { state: "pending" };
}

// ---------------------------------------------------------------------------
// decision metadata for a page (TV HTTP GET /api/decisions/:num)
// ---------------------------------------------------------------------------

export interface DecisionMeta {
  readonly actionId: string;
  readonly sealCode: string;
  /** Current state as reported by read_decision. */
  readonly state: DecisionState["state"];
  /** The chosen colour key, when already decided. */
  readonly chosenKey: string | null;
}

/**
 * Metadata the TV needs to post a decision for a displayed page: the actionId to
 * POST, the short seal code shown on the page, and the current state. Returns null
 * when the page carries no decision, so the TV treats it as an ordinary page.
 *
 * For an anonymous visitor the lookup is own channel first, then the showcase, so
 * a seeded decision page carries its metadata even before a visitor has copied it
 * into their own channel (REQ-SAFE-010).
 */
export function readDecisionMeta(engine: Engine, num: string, ctx: CallContext): DecisionMeta | null {
  const channel = engine.channels.resolve(ctx, ctx.now);
  let stored = engine.store.getActionByPage(channel.id, num);
  if (!stored && channel.kind === "anon") {
    const show = engine.channels.showcase(ctx.now);
    stored = engine.store.getActionByPage(show.id, num);
  }
  if (!stored) return null;

  const code = shortCode({
    actionId: stored.actionId,
    pageVersion: stored.pageVersion,
    expiry: stored.expiry,
    mac: stored.mac,
    keyId: stored.keyId,
  });
  const state = readDecision(engine, stored.actionId, ctx);
  return {
    actionId: stored.actionId,
    sealCode: code,
    state: state.state,
    chosenKey: stored.chosenKey,
  };
}

// ---------------------------------------------------------------------------
// decision key press (TV HTTP POST /api/decisions/:id)
// ---------------------------------------------------------------------------

export interface DecisionPressResult {
  readonly status: number;
  readonly body: { state: string; key?: string; reason?: string };
}

/** Sentinel key that triggers the tamper demo (changes the amount, kills the seal). */
export const TAMPER_KEY = "tamper";

/**
 * Copy a showcase decision into the visitor's own channel so a press decides on
 * their private copy, never on the shared showcase state (REQ-SAFE-012). The demo
 * seal key is the same for showcase and anon channels, so the copied mac verifies
 * in the visitor's channel. Idempotent: an existing copy is left untouched.
 */
function copyShowcaseActionIfNeeded(
  engine: Engine,
  channel: ResolvedChannel,
  actionId: string,
  now: number,
): StoredAction | null {
  const own = engine.store.getAction(channel.id, actionId);
  if (own) return own;
  if (channel.kind !== "anon") return null;
  const show = engine.channels.showcase(now);
  const src = engine.store.getAction(show.id, actionId);
  if (!src) return null;
  const copy: StoredAction = {
    ...src,
    channelId: channel.id,
    state: "pending",
    chosenKey: null,
    decidedAt: null,
  };
  engine.store.putAction(copy);
  // Also copy the decision page so the visitor's channel can render it standalone.
  for (const sub of engine.store.getPageSubpages(show.id, src.pageNum ?? "")) {
    engine.store.putPage({
      channelId: channel.id,
      num: sub.num,
      subpage: sub.subpage,
      tti: sub.tti,
      expiry: engine.channels.expiryFor(channel, now),
    });
  }
  return copy;
}

export function pressDecisionKey(
  engine: Engine,
  actionId: string,
  key: string,
  ctx: CallContext,
): DecisionPressResult {
  const channel = engine.channels.resolve(ctx, ctx.now);

  // A showcase decision is copied into the visitor's channel on first touch, so
  // the press (and any tamper) acts on a private copy; other visitors still see
  // the showcase page undecided (REQ-SAFE-012).
  let stored = copyShowcaseActionIfNeeded(engine, channel, actionId, ctx.now);
  if (!stored) stored = engine.store.getAction(channel.id, actionId);
  if (!stored) return { status: 404, body: { state: "unknown" } };

  // Tamper demo (REQ-SAFE-013): change the amount on the visitor's own copy, then
  // re-verify so the old seal dies with SEAL_FIELD_CHANGED. Nothing is recorded.
  if (key === TAMPER_KEY) {
    engine.store.setActionAmount(channel.id, actionId, (stored.amount ?? 0) + 1);
    const tampered = engine.store.getAction(channel.id, actionId);
    if (!tampered) return { status: 404, body: { state: "unknown" } };
    const action = toAction(tampered);
    const presented = sealOf(stored); // the ORIGINAL seal, bound to the old amount
    const broken = isBroken(action, presented, channel.serverKey, channel.keyId, ctx.now);
    return {
      status: 400,
      body: { state: "rejected", reason: broken ?? "SEAL_FIELD_CHANGED" },
    };
  }

  const action = toAction(stored);
  const presented = sealOf(stored);
  const usedSet = engine.store.usedSet(channel.id);
  const result = verify(action, presented, channel.serverKey, channel.keyId, ctx.now, usedSet);

  if (!result.ok) {
    const map: Record<string, number> = {
      SEAL_ALREADY_USED: 409,
      SEAL_EXPIRED: 410,
      SEAL_WRONG_KEY: 400,
      SEAL_FIELD_CHANGED: 400,
    };
    return {
      status: map[result.reason] ?? 400,
      body: { state: "rejected", reason: result.reason },
    };
  }

  // Atomically record one-time use, then the decision. If the atomic insert loses
  // a race (already used), report replay and record nothing further.
  const first = engine.store.markSealUsed(channel.id, actionId, ctx.now);
  if (!first) {
    return { status: 409, body: { state: "rejected", reason: "SEAL_ALREADY_USED" } };
  }
  engine.store.recordDecision(channel.id, actionId, key, ctx.now);
  // The new version is answered (signed or skipped): the broken-seal notice goes
  // too (REQ-BRK-005). recordDecision already cleared the stored brokenSeal.
  if (stored.brokenSeal && stored.pageNum) {
    clearBrokenSealRow(engine, channel.id, stored.pageNum);
  }
  return { status: 200, body: { state: "decided", key } };
}

function sealOf(stored: StoredAction) {
  return {
    actionId: stored.actionId,
    pageVersion: stored.pageVersion,
    expiry: stored.expiry,
    mac: stored.mac,
    keyId: stored.keyId,
  };
}

// ---------------------------------------------------------------------------
// page read (TV HTTP GET /api/pages/:num)
// ---------------------------------------------------------------------------

/**
 * The literal placeholder written on page 199 at seed time. It is replaced with
 * the visitor's own channel key when the page is READ for that visitor (not at
 * seed time), because page 199 is served from the shared showcase to everyone.
 */
const CHANNEL_KEY_PLACEHOLDER = "KEY";

/**
 * Substitute the visitor's channel key into the page-199 "KEY" placeholder at read
 * time (REQ-MCP-008). The showcase holds one page 199 with the literal placeholder;
 * each visitor sees their own key. Only applied to page 199 and only when the
 * visitor presented a well-formed channel key, so the OL rows stay ≤ 40 cells.
 */
function substituteChannelKey(num: string, tti: string, ctx: CallContext): string {
  if (num !== "199") return tti;
  const key = ctx.channelKey;
  if (key === undefined || key.length === 0) return tti;
  // Keys are 4–6 chars; the placeholder is 3; the longest 199 row holding it is
  // " teletext.ihor.work/mcp?channel=KEY" (35) → 38 with a 6-char key, still ≤ 40.
  return tti.split(CHANNEL_KEY_PLACEHOLDER).join(key);
}

export function readPageTti(engine: Engine, num: string, ctx: CallContext): string | null {
  engine.channels.sweep(ctx.now);
  const channel = engine.channels.resolve(ctx, ctx.now);
  let subpages = engine.store.getPageSubpages(channel.id, num);
  // Anonymous visitor: own channel first, then the read-only showcase channel
  // (REQ-SAFE-010), so the seed pages 100/101/150/199/300/301/302 are always visible.
  if (subpages.length === 0 && channel.kind === "anon") {
    const show = engine.channels.showcase(ctx.now);
    subpages = engine.store.getPageSubpages(show.id, num);
  }
  if (subpages.length === 0) return null;
  const tti = subpages.map((p) => p.tti).join("");
  return substituteChannelKey(num, tti, ctx);
}

function toAction(stored: {
  actionId: string;
  kind: string;
  amount: number | null;
  currency: string | null;
  recipient: string | null;
  pageVersion: number;
  expiry: number;
}): SealableAction {
  return {
    actionId: stored.actionId,
    kind: stored.kind,
    amount: stored.amount,
    currency: stored.currency,
    recipient: stored.recipient,
    pageVersion: stored.pageVersion,
    expiry: stored.expiry,
  };
}

// ---------------------------------------------------------------------------
// seeding
// ---------------------------------------------------------------------------

/**
 * Seed the store with pages in the read-only showcase channel. Anyone may read
 * the showcase (anon visitors fall back to it), nobody may write to it through
 * the API (REQ-SAFE-009/010), so the stand never starts empty for a public
 * visitor with no token.
 */
export function seedPages(engine: Engine, pages: readonly TeletextPage[], now: number): void {
  const channel = engine.channels.showcase(now);
  for (const page of pages) {
    const num = formatPageAddress(page.address);
    engine.store.putPage({
      channelId: channel.id,
      num,
      subpage: page.address.subpage,
      tti: encodeTti(page),
      expiry: null,
    });
  }
}

/**
 * Store a sealed action in the showcase channel (so a key press on a seeded
 * decision page copies it into the visitor's channel and verifies against a real
 * seal). `pageNum` links the action to the page the TV displays.
 */
export function seedAction(
  engine: Engine,
  action: SealableAction,
  s: ReturnType<typeof seal>,
  now: number,
  pageNum: string | null = null,
): void {
  const channel = engine.channels.showcase(now);
  engine.store.putAction({
    channelId: channel.id,
    actionId: action.actionId,
    kind: action.kind,
    amount: action.amount,
    currency: action.currency,
    recipient: action.recipient,
    pageVersion: action.pageVersion,
    expiry: action.expiry,
    mac: s.mac,
    keyId: s.keyId,
    state: "pending",
    chosenKey: null,
    decidedAt: null,
    pageNum,
  });
}

/** Index link (slot 5) → page 100, so a seeded page can always get home. */
function indexBackLink(): FastextLink[] {
  const links: FastextLink[] = Array.from({ length: 6 }, () => ABSENT_LINK);
  const l100 = makePageAddress(1, 0x00, 0);
  if (l100.ok) links[5] = { present: true, address: l100.value };
  return links;
}

/**
 * Build page 100 (the showcase index) directly, listing EVERY showcase page so
 * the judge can dial any of them: 101, 150, 199 and the sandbox pages 300/301/302
 * (REQ-SB-016). Built from an explicit row list rather than the desk's queued
 * summary, which only knew about 101.
 */
function buildShowcaseIndexPage(): TeletextPage {
  return buildIndexPage({
    rows: [
      { page: "101", label: "Decisions waiting", waiting: 1 },
      { page: "150", label: "Build status", waiting: 0 },
      { page: "199", label: "Connect your agent", waiting: 0 },
      { page: "300", label: "A day in the sandbox", waiting: 0 },
      { page: "301", label: "Before / after", waiting: 0 },
      { page: "302", label: "Real week", waiting: 0 },
    ],
  });
}

/**
 * Build page 101 "waiting for your decision" directly, with a proper header row
 * (row 0) and a DOUBLE-HEIGHT title — both of which the editor's magazine layout
 * had dropped. Kept inside 24 usable rows of 40 cells. The seal row and the
 * decision metadata are added by the caller / `seedAction`, exactly as before.
 */
function build101Page(title: string, body: string): TeletextPage {
  const builder = new PageBuilder(1, 0x01, 0); // 101
  builder.cycleTime(15);

  // Row 0: the header the architect found missing.
  builder.row(0);
  mustOk(builder.rawCell(ALPHA_COLOUR_CODE.green));
  mustOk(builder.text("101  DECISIONS"));

  // Row 1: double-height title (row 2 becomes its shadow and is left blank).
  builder.row(1);
  mustOk(builder.rawCell(ALPHA_COLOUR_CODE.cyan));
  mustOk(builder.doubleHeight());
  mustOk(builder.text(sanitiseG0(title).slice(0, 37)));

  // Row 4: body (row 3 kept clear as breathing room under the double-height title).
  builder.row(4);
  mustOk(builder.rawCell(ALPHA_COLOUR_CODE.white));
  mustOk(builder.text(sanitiseG0(body).slice(0, 39)));

  // Row 24: Fastext prompt for the coloured keys.
  builder.row(24);
  mustOk(builder.rawCell(ALPHA_COLOUR_CODE.red));
  mustOk(builder.text("Sign "));
  mustOk(builder.rawCell(ALPHA_COLOUR_CODE.green));
  mustOk(builder.text("Later "));
  mustOk(builder.rawCell(ALPHA_COLOUR_CODE.yellow));
  mustOk(builder.text("Skip "));

  mustOk(builder.fastextLinks(indexBackLink()));
  return builder.build();
}

/** Keep only printable G0 codes (0x20–0x7F); replace others with a space. */
function sanitiseG0(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    out += c >= 0x20 && c <= 0x7f ? text[i] : " ";
  }
  return out;
}

/**
 * Build the demo seed pages: 100 (index of every showcase page), 101 (a decision
 * with a restored header + double-height title), 150 (build status), 199 ("Connect
 * your agent", brace-free) and the sandbox pages 300/301/302 (the replay runs here,
 * at seed time, not on a timer — REQ-SB-015). The 101 decision is sealed with the
 * DEMO key (so it lives in the showcase and a visitor's copy verifies), stamped
 * with its seal code, and its page number reported so the caller can seed the link.
 */
export function demoSeedPages(
  now: number,
  demoKey: Uint8Array,
  demoKeyId: string,
): {
  pages: TeletextPage[];
  action: SealableAction;
  seal: ReturnType<typeof seal>;
  pageNum: string;
} {
  const action: SealableAction = {
    actionId: "seed-pay",
    kind: "money",
    amount: 12000,
    currency: "EUR",
    recipient: "ACME Ltd",
    pageVersion: 1,
    expiry: now + 2 * 3_600_000,
  };
  const s = seal(action, demoKey, demoKeyId);

  const decisionNum = "101";
  // Page 101 built directly (header + double-height title restored), then stamped
  // with the seal code on the seal row, just like the desk page was.
  const page101 = stampSealCode(
    build101Page("Sign payment EUR 12000", "ACME Ltd invoice 4471"),
    shortCode(s),
  );

  // Sandbox pages 300/301/302 from the replay, run now (not on a timer).
  const sandboxPages = buildSandboxPages();

  const pages: TeletextPage[] = [
    buildShowcaseIndexPage(),
    page101,
    build150Page(),
    build199Page(),
    ...sandboxPages,
  ];
  return { pages, action, seal: s, pageNum: decisionNum };
}

/** Build the page-150 "build status" page directly (not an editor event page). */
export function build150Page(): TeletextPage {
  const builder = new PageBuilder(1, 0x50, 0); // 150
  builder.cycleTime(30);
  builder.row(0);
  mustOk(builder.text("150  BUILD STATUS"));
  const lines: [number, string][] = [
    [2, "BUILD STATUS"],
    [4, "Last updated: today"],
    [6, "PACKAGES"],
    [8, " teletext  PASS"],
    [9, " editor    PASS"],
    [10, " seal      PASS"],
    [12, "APPS"],
    [14, " tv        IN PROGRESS"],
    [15, " mcp       PASS"],
    [16, " sandbox   PASS"],
  ];
  for (const [row, text] of lines) {
    builder.row(row);
    mustOk(builder.text(text.slice(0, 40)));
  }
  return builder.build();
}

/**
 * Build page 199 "Connect your agent": the public MCP address and the config a
 * judge pastes into their own Kiro. Written WITHOUT curly braces or quotes: in the
 * English G0 set 0x7B/0x7D render as the 1/4 and 3/4 signs, so a `{ ... }` block is
 * unreadable (the architect's defect). The word `KEY` is a placeholder that
 * `readPageTti` replaces with the visitor's own channel key at read time. Every row
 * is ≤ 40 cells so it is a valid Level 1 page (REQ-MCP-008).
 */
export function build199Page(): TeletextPage {
  const builder = new PageBuilder(1, 0x99, 0); // 199
  builder.cycleTime(30);
  builder.row(0);
  mustOk(builder.text("199  CONNECT YOUR AGENT"));
  const lines: [number, string][] = [
    [2, "CONNECT YOUR AGENT"],
    [4, "Your channel is shown on page 100."],
    [5, "Point your agent at the URL below"],
    [6, "with your channel key, then publish."],
    [8, "MCP (streamable HTTP):"],
    [9, " teletext.ihor.work/mcp?channel=KEY"],
    [11, "Kiro MCP config (no braces needed):"],
    [12, " name       atlas"],
    [13, " transport  http"],
    [14, " url"],
    [15, "  https://teletext.ihor.work/mcp"],
    [16, "  ?channel=KEY"],
    [18, "Pages you publish appear on this TV."],
    [19, "Sandbox only: no real money moves."],
  ];
  for (const [row, text] of lines) {
    builder.row(row);
    mustOk(builder.text(text.slice(0, 40)));
  }
  return builder.build();
}

function mustOk<T>(
  r: { ok: true; value: T } | { ok: false; error: { code: string; reason: string } },
): T {
  if (!r.ok) throw new Error(`teletext builder error ${r.error.code}: ${r.error.reason}`);
  return r.value;
}

export type { Interrupt, SealableAction };
