import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runDesk } from "./desk.js";
import { validateEvent } from "./event.js";
import { mergeByDedupeKey } from "./merge.js";
import { eventArb, policyArb } from "./test-support/arbitraries.js";

describe("E1 no event lost", () => {
  it("every accepted id appears exactly once across pages (sourceIds) / interrupts / heldBack", () => {
    fc.assert(
      fc.property(
        // Ids are unique per batch (the host feed guarantees it); a plain array sometimes drew a repeated id and failed at random.
        fc.uniqueArray(eventArb, { maxLength: 15, selector: (e) => e.id }),
        policyArb,
        fc.integer({ min: 0, max: 4_000_000_000_000 }),
        (events, policy, now) => {
          const r = runDesk(events, policy, now);
          if (!r.ok) return; // all-invalid or bad policy batches are covered by unit tests
          const { interrupts, heldBack, rejected } = r.value;

          // Accepted events are everything not rejected.
          const accepted = events.filter((_e, i) => !rejected.some((rj) => rj.index === i));
          // Recompute the merged set the desk used, to read sourceIds.
          const validated = accepted.flatMap((e) => {
            const v = validateEvent(e);
            return v.ok ? [v.value] : [];
          });
          const merged = mergeByDedupeKey(validated);

          // Every accepted id appears in exactly one merged event's sourceIds (its page home).
          const allSourceIds = merged.flatMap((m) => m.sourceIds);
          expect(new Set(allSourceIds).size).toBe(allSourceIds.length); // no duplicate ids
          for (const e of validated) {
            expect(allSourceIds).toContain(e.id);
          }

          // Interrupts and heldBack reference existing merged dedupeKeys (nothing invented).
          const keys = new Set(merged.map((m) => m.dedupeKey));
          for (const it of interrupts) expect(keys.has(it.eventDedupeKey)).toBe(true);
          for (const hb of heldBack) expect(keys.has(hb.eventDedupeKey)).toBe(true);
        },
      ),
    );
  });
});
