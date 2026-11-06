/**
 * fast-check arbitraries for editor property tests. Non-test module so each
 * property suite imports a single shared definition (lesson from teletext-format:
 * a shared non-test module so each describe registers once).
 */

import fc from "fast-check";
import type { AgentEvent, ColourKey, DecisionRequest, Kind, Urgency } from "../event.js";
import type { UrgencyPolicy } from "../policy.js";

const KINDS: readonly Kind[] = [
  "decision",
  "money",
  "overnight",
  "people",
  "shop",
  "system",
];
const URGENCIES: readonly Urgency[] = ["low", "normal", "high", "critical"];
const COLOURS: readonly ColourKey[] = ["red", "green", "yellow", "cyan"];

/** Printable G0 text (0x20–0x7E), kept short so blocks fit on pages. */
const g0Text = (min: number, max: number): fc.Arbitrary<string> =>
  fc
    .array(
      fc.integer({ min: 0x20, max: 0x7e }).map((c) => String.fromCharCode(c)),
      { minLength: min, maxLength: max },
    )
    .map((cs) => cs.join(""));

const decisionArb: fc.Arbitrary<DecisionRequest> = fc
  .uniqueArray(fc.constantFrom(...COLOURS), { minLength: 1, maxLength: 4 })
  .chain((keys) =>
    fc.record({
      actionId: fc.string({ minLength: 1, maxLength: 12 }),
      prompt: g0Text(1, 20),
      options: fc.constant(keys.map((key) => ({ key, label: key.slice(0, 6) }))),
    }),
  );

export const eventArb: fc.Arbitrary<AgentEvent> = fc.record({
  id: fc.string({ minLength: 1, maxLength: 10 }),
  agent: fc.string({ minLength: 1, maxLength: 10 }),
  kind: fc.constantFrom(...KINDS),
  title: g0Text(1, 30),
  body: g0Text(0, 60),
  urgency: fc.constantFrom(...URGENCIES),
  deadline: fc.option(fc.integer({ min: 0, max: 4_000_000_000_000 }), { nil: null }),
  dedupeKey: fc.string({ minLength: 1, maxLength: 8 }),
  receivedAt: fc.integer({ min: 0, max: 4_000_000_000_000 }),
  decision: fc.option(decisionArb, { nil: undefined }),
}) as fc.Arbitrary<AgentEvent>;

/** A distinct dedupeKey per event so every id lands in its own merged event when desired. */
export const uniqueEventsArb: fc.Arbitrary<AgentEvent[]> = fc
  .array(eventArb, { minLength: 0, maxLength: 12 })
  .map((events) =>
    events.map((e, i) => ({ ...e, id: `${e.id}-${i}`, dedupeKey: `${e.dedupeKey}-${i}` })),
  );

export const policyArb: fc.Arbitrary<UrgencyPolicy> = fc.record({
  maxInterruptionsPerDay: fc.integer({ min: 0, max: 5 }),
  interruptThreshold: fc.constantFrom(...URGENCIES),
  minGapMs: fc.integer({ min: 0, max: 1_000_000 }),
  dayStart: fc.integer({ min: 0, max: 4_000_000_000_000 }),
  priorInterrupts: fc.array(fc.integer({ min: 0, max: 4_000_000_000_000 }), { maxLength: 3 }),
});
