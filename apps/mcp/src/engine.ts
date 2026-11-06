/**
 * engine.ts — the three operations behind the MCP tools and the TV HTTP API,
 * as plain functions over a shared context (store + channels + config). Contract
 * tests call these directly against an in-memory store, so they are fast and need
 * no network. server.ts wires them onto the stdio and streamable-HTTP transports;
 * http.ts wraps them for the TV.
 */

import {
  type Interrupt,
  type UrgencyPolicy,
  buildIndexPage,
  layoutMagazines,
  mergeByDedupeKey,
  orderQueue,
  runDesk,
  validateEvent,
} from "@atlas/editor";
import { type SealableAction, isBroken, seal, shortCode, verify } from "@atlas/seal";
import { PageBuilder, type TeletextPage, encodeTti, formatPageAddress } from "@atlas/teletext";
import { Channels, type ResolvedChannel } from "./channels.js";
import type { Config } from "./config.js";
import { validatePageInput } from "./contract.js";
import { type Result, fail, ok } from "./errors.js";
import { Store } from "./store.js";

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
  readonly sessionId?: string;
  readonly now: number;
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

  // Lay the decision onto its 1xx page via the editor.
  const queued = orderQueue(mergeByDedupeKey([valid.value]));
  const pages = layoutMagazines(queued);
  const decisionPage = pages[0];
  if (!decisionPage) {
    return fail({ code: "SCHEMA_INVALID", reason: "decision produced no page", field: "options" });
  }
  const num = formatPageAddress(decisionPage.address);

  const tti = encodeTti(decisionPage);
  const limits = engine.channels.checkPageLimits(channel, num, 1, tti);
  if (!limits.ok) return limits;

  storePage(engine, channel, num, decisionPage, ctx.now);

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
  });

  return ok({ num, sealCode: shortCode(s) });
}

// ---------------------------------------------------------------------------
// read_decision
// ---------------------------------------------------------------------------

export type DecisionState =
  | { state: "unknown" }
  | { state: "pending" }
  | { state: "decided"; key: string; decidedAt: number }
  | { state: "expired" }
  | { state: "broken"; reason: string };

export function readDecision(engine: Engine, actionId: string, ctx: CallContext): DecisionState {
  const channel = engine.channels.resolve(ctx, ctx.now);
  const stored = engine.store.getAction(channel.id, actionId);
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
  const broken = isBroken(action, presented, channel.serverKey, channel.keyId, ctx.now);
  if (broken === "SEAL_EXPIRED") return { state: "expired" };
  if (broken !== null) return { state: "broken", reason: broken };
  return { state: "pending" };
}

// ---------------------------------------------------------------------------
// decision key press (TV HTTP POST /api/decisions/:id)
// ---------------------------------------------------------------------------

export interface DecisionPressResult {
  readonly status: number;
  readonly body: { state: string; key?: string; reason?: string };
}

export function pressDecisionKey(
  engine: Engine,
  actionId: string,
  key: string,
  ctx: CallContext,
): DecisionPressResult {
  const channel = engine.channels.resolve(ctx, ctx.now);
  const stored = engine.store.getAction(channel.id, actionId);
  if (!stored) return { status: 404, body: { state: "unknown" } };

  const action = toAction(stored);
  const presented = {
    actionId: stored.actionId,
    pageVersion: stored.pageVersion,
    expiry: stored.expiry,
    mac: stored.mac,
    keyId: stored.keyId,
  };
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
  return { status: 200, body: { state: "decided", key } };
}

// ---------------------------------------------------------------------------
// page read (TV HTTP GET /api/pages/:num)
// ---------------------------------------------------------------------------

export function readPageTti(engine: Engine, num: string, ctx: CallContext): string | null {
  engine.channels.sweep(ctx.now);
  const channel = engine.channels.resolve(ctx, ctx.now);
  const subpages = engine.store.getPageSubpages(channel.id, num);
  if (subpages.length === 0) return null;
  return subpages.map((p) => p.tti).join("");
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
 * Seed the store with pages in the main channel (the TV reads it locally without
 * a token), so the stand never starts empty.
 */
export function seedPages(engine: Engine, pages: readonly TeletextPage[], now: number): void {
  const channel = engine.channels.resolve({ token: engine.config.mainChannelToken }, now);
  for (const page of pages) {
    const num = formatPageAddress(page.address);
    storePage(engine, channel, num, page, now);
  }
}

/**
 * Store a sealed action in the main channel (so a key press on a seeded decision
 * page verifies against a real seal).
 */
export function seedAction(
  engine: Engine,
  action: SealableAction,
  s: ReturnType<typeof seal>,
  now: number,
): void {
  const channel = engine.channels.resolve({ token: engine.config.mainChannelToken }, now);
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
  });
}

/**
 * Build the three demo seed pages: 100 (index) and 101 (a decision) through the
 * editor, and 150 (build status) built directly. Returns the sealed demo action
 * so the caller can store it, letting a key press on 101 succeed.
 */
export function demoSeedPages(
  now: number,
  mainKey: Uint8Array,
  mainKeyId: string,
): { pages: TeletextPage[]; action: SealableAction; seal: ReturnType<typeof seal> } {
  const policy: UrgencyPolicy = {
    maxInterruptionsPerDay: 1,
    interruptThreshold: "critical",
    minGapMs: 60_000,
    dayStart: now,
    priorInterrupts: [],
  };
  const action: SealableAction = {
    actionId: "seed-pay",
    kind: "money",
    amount: 12000,
    currency: "EUR",
    recipient: "ACME Ltd",
    pageVersion: 1,
    expiry: now + 2 * 3_600_000,
  };
  const event = {
    id: "seed-pay",
    agent: "payments-bot",
    kind: "decision",
    title: "Sign payment EUR 12000",
    body: "ACME Ltd invoice 4471",
    urgency: "high",
    deadline: action.expiry,
    dedupeKey: "seed-pay",
    receivedAt: now,
    decision: {
      actionId: "seed-pay",
      prompt: "Sign payment",
      options: [
        { key: "red", label: "Sign" },
        { key: "green", label: "Later" },
        { key: "yellow", label: "Skip" },
      ],
    },
  };
  const result = runDesk([event], policy, now);
  const base: TeletextPage[] = result.ok
    ? [...result.value.pages]
    : [buildIndexPage({ rows: [] })];
  const pages = [...base, build150Page()];
  return { pages, action, seal: seal(action, mainKey, mainKeyId) };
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
    [16, " sandbox   PENDING"],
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
