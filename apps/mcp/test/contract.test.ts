import { describe, expect, it } from "vitest";
import { validatePageInput } from "../src/contract.js";

describe("validatePageInput — schema stage", () => {
  it("rejects a missing/typed-wrong field with SCHEMA_INVALID and a field path", () => {
    const r = validatePageInput({ num: 200, rows: [] });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("SCHEMA_INVALID");
      expect(r.error.field).toBe("num");
    }
  });

  it("rejects a bad page number format", () => {
    const r = validatePageInput({ num: "ZZZ", rows: [] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("SCHEMA_INVALID");
  });
});

describe("validatePageInput — teletext stage (self-correcting errors)", () => {
  it("a 45-cell row → ROW_OVERFLOW row=n over=5", () => {
    const r = validatePageInput({ num: "200", rows: [{ row: 5, cells: ["x".repeat(45)] }] });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("ROW_OVERFLOW");
      expect(r.error.row).toBe(5);
      expect(r.error.over).toBe(5);
    }
  });

  it("a non-G0 character → CHAR_NOT_G0 with row, col and char", () => {
    const r = validatePageInput({ num: "200", rows: [{ row: 3, cells: ["ab\u00e9cd"] }] });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("CHAR_NOT_G0");
      expect(r.error.row).toBe(3);
      expect(r.error.col).toBe(2);
      expect(r.error.char).toBe("\u00e9");
    }
  });

  it("a valid page builds and reports its page number", () => {
    const r = validatePageInput({
      num: "200",
      rows: [{ row: 1, cells: [{ attr: "alphaCyan" }, "Money"] }],
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.num).toBe("200");
  });

  it("an invalid fastext link passes through the teletext reason code", () => {
    const r = validatePageInput({
      num: "200",
      rows: [{ row: 1, cells: ["hi"] }],
      fastextLinks: [
        { present: true, address: { magazine: 99, page: 0 } },
        { present: false },
        { present: false },
        { present: false },
        { present: false },
        { present: false },
      ],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("FASTEXT_LINK_INVALID");
  });
});
