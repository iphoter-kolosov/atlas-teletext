/**
 * REQ-LIVE-P01 — parseLiveLine returns an event only for the exact contract.
 * The oracle below is written independently of contract.ts, from the spec text.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseLiveLine } from "./contract.js";

const NOW = 1_800_000_000_000 - (1_800_000_000_000 % 900_000);

function oracle(line: string): boolean {
  if (line.length > 200) return false;
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    return false;
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o).sort().join(",");
  if (keys !== "agent,at,id,kind,phase,urgency,v") return false;
  if (o.v !== 1) return false;
  if (typeof o.id !== "string" || !/^[0-9a-f]{8,16}$/.test(o.id)) return false;
  if (typeof o.agent !== "string" || !/^Agent ([1-9]|[1-9][0-9])$/.test(o.agent)) {
    return false;
  }
  if (!["signature", "deploy", "job", "incident", "night"].includes(String(o.kind))) {
    return false;
  }
  if (typeof o.kind !== "string") return false;
  if (typeof o.phase !== "string" || !["asked", "done"].includes(o.phase)) return false;
  if (typeof o.urgency !== "string") return false;
  if (!["low", "normal", "high", "critical"].includes(o.urgency)) return false;
  const at = o.at;
  if (typeof at !== "number" || !Number.isSafeInteger(at) || at <= 0) return false;
  return at % 900_000 === 0 && at <= NOW;
}

const validEvent = fc.record({
  v: fc.constant(1),
  id: fc.stringMatching(/^[0-9a-f]{8,16}$/),
  agent: fc.integer({ min: 1, max: 99 }).map((n) => `Agent ${n}`),
  kind: fc.constantFrom("signature", "deploy", "job", "incident", "night"),
  phase: fc.constantFrom("asked", "done"),
  urgency: fc.constantFrom("low", "normal", "high", "critical"),
  at: fc.integer({ min: 1, max: 1_000_000 }).map((k) => NOW - (k % 50_000) * 900_000),
});

const junkValue = fc.oneof(
  fc.string(),
  fc.integer(),
  fc.boolean(),
  fc.constant(null),
  fc.fullUnicodeString()
);

describe("P01 parseLiveLine is exact", () => {
  it("agrees with the oracle on arbitrary strings", () => {
    fc.assert(
      fc.property(fc.fullUnicodeString({ maxLength: 300 }), (s) => {
        expect(parseLiveLine(s, NOW) !== null).toBe(oracle(s));
      }),
      { numRuns: 500 }
    );
  });

  it("agrees with the oracle on mutated valid events", () => {
    fc.assert(
      fc.property(
        validEvent,
        fc.constantFrom("v", "id", "agent", "kind", "phase", "urgency", "at"),
        junkValue,
        fc.boolean(),
        (ev, key, junk, mutate) => {
          const obj: Record<string, unknown> = { ...ev };
          if (mutate) obj[key] = junk;
          const text = JSON.stringify(obj);
          expect(parseLiveLine(text, NOW) !== null).toBe(oracle(text));
        }
      ),
      { numRuns: 500 }
    );
  });

  it("accepts every valid event and returns the parsed fields", () => {
    fc.assert(
      fc.property(validEvent, (ev) => {
        const parsed = parseLiveLine(JSON.stringify(ev), NOW);
        expect(parsed).not.toBeNull();
        expect(parsed?.agent).toBe(Number(ev.agent.slice(6)));
        expect(parsed?.id).toBe(ev.id);
      }),
      { numRuns: 300 }
    );
  });

  it("rejects a valid event with ANY extra key (names, amounts, urls, unicode)", () => {
    fc.assert(
      fc.property(
        validEvent,
        fc
          .string({ minLength: 1, maxLength: 12 })
          .filter((k) => !["v", "id", "agent", "kind", "phase", "urgency", "at"].includes(k)),
        junkValue,
        (ev, extraKey, extraValue) => {
          const text = JSON.stringify({ ...ev, [extraKey]: extraValue });
          expect(parseLiveLine(text, NOW)).toBeNull();
        }
      ),
      { numRuns: 300 }
    );
  });

  it("rejects the Igor line", () => {
    const text = JSON.stringify({
      v: 1,
      id: "abcdef12",
      agent: "Agent 3",
      kind: "deploy",
      phase: "asked",
      urgency: "low",
      at: NOW - 900_000,
      name: "Igor",
      amount: "EUR 12000",
      url: "https://x.io",
    });
    expect(parseLiveLine(text, NOW)).toBeNull();
  });
});
