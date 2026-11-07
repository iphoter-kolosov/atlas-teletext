import type { AgentEvent, UrgencyPolicy } from "@atlas/editor";
import { encodeTti } from "@atlas/teletext";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { replay } from "./replay.js";
import type { RealWeek, ReplayScript } from "./script.js";
import { checkPageContract, isG0Only } from "./test-support/page-contract.js";

const DAY_START = 1790000000000;
const KINDS = ["decision", "money", "overnight", "people", "shop", "system"] as const;
const URGENCIES = ["low", "normal", "high", "critical"] as const;

/** An arbitrary valid AgentEvent whose receivedAt falls inside the scripted day. */
const eventArb = (index: number): fc.Arbitrary<AgentEvent> =>
  fc.record({
    kind: fc.constantFrom(...KINDS),
    urgency: fc.constantFrom(...URGENCIES),
    hour: fc.integer({ min: 0, max: 23 }),
    minute: fc.integer({ min: 0, max: 59 }),
    hasDecision: fc.boolean(),
  }).map(({ kind, urgency, hour, minute, hasDecision }) => {
    const base: AgentEvent = {
      id: `e${index}`,
      agent: "bot",
      kind,
      title: `Event ${index}`,
      body: `Body of event ${index}`,
      urgency,
      deadline: null,
      dedupeKey: `k${index}`,
      receivedAt: DAY_START + hour * 3_600_000 + minute * 60_000,
    };
    if (hasDecision || kind === "decision") {
      return {
        ...base,
        decision: {
          actionId: `a${index}`,
          prompt: "Decide",
          options: [
            { key: "red" as const, label: "Yes" },
            { key: "green" as const, label: "No" },
          ],
        },
      };
    }
    return base;
  });

const scriptArb: fc.Arbitrary<ReplayScript> = fc
  .array(fc.integer({ min: 0, max: 1000 }), { minLength: 1, maxLength: 40 })
  .chain((indices) =>
    fc
      .tuple(...indices.map((_, i) => eventArb(i)))
      .map((events) => {
        const policy: UrgencyPolicy = {
          maxInterruptionsPerDay: 6,
          interruptThreshold: "high",
          minGapMs: 1_800_000,
          dayStart: DAY_START,
          priorInterrupts: [],
        };
        const script: ReplayScript = {
          fictional: true,
          label: "prop day",
          dayStart: DAY_START,
          now: DAY_START + 24 * 3_600_000,
          policy,
          events,
        };
        return script;
      }),
  );

const realWeek: RealWeek = {
  source: "property test totals",
  days: [
    {
      day: "2026-10-24",
      signatureRequests: 10,
      byKind: { deploy: 8 },
      maxRepeatsOfOneAction: 3,
      humanHandCalls: 2,
      secretAsks: 1,
      emptyAgentAsks: 7,
    },
  ],
};

describe("replay properties", () => {
  it("after <= before for any script (REQ-SB-008)", () => {
    fc.assert(
      fc.property(scriptArb, (script) => {
        const r = replay(script, realWeek);
        expect(r.after).toBeLessThanOrEqual(r.before);
      }),
    );
  });

  it("same script -> identical bytes twice (REQ-SB-006)", () => {
    fc.assert(
      fc.property(scriptArb, (script) => {
        const a = replay(script, realWeek).pages.map(encodeTti);
        const b = replay(script, realWeek).pages.map(encodeTti);
        expect(a).toEqual(b);
      }),
    );
  });

  it("every page passes the contract and is G0-only (REQ-SB-014)", () => {
    fc.assert(
      fc.property(scriptArb, (script) => {
        for (const page of replay(script, realWeek).pages) {
          const res = checkPageContract(page);
          expect(res.ok, res.reason).toBe(true);
          expect(isG0Only(page)).toBe(true);
        }
      }),
    );
  });

  it("held-back reasons are only budget/gap/threshold (REQ-SB-009)", () => {
    fc.assert(
      fc.property(scriptArb, (script) => {
        const r = replay(script, realWeek);
        for (const h of r.heldBack) {
          expect(["BUDGET_EXHAUSTED", "GAP_NOT_ELAPSED", "BELOW_THRESHOLD"]).toContain(h.reason);
        }
      }),
    );
  });
});
