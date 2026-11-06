import { describe, expect, it } from "vitest";
import { BOUND_FIELDS } from "./action.js";

describe("BOUND_FIELDS", () => {
  it("has exactly the seven bound keys and no others", () => {
    expect([...BOUND_FIELDS].sort()).toEqual(
      ["actionId", "amount", "currency", "expiry", "kind", "pageVersion", "recipient"].sort(),
    );
    expect(BOUND_FIELDS).toHaveLength(7);
    expect(new Set(BOUND_FIELDS).size).toBe(7);
  });
});
