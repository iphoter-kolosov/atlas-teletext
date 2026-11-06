import { describe, expect, it } from "vitest";
import { publishPage, readPageTti } from "../src/engine.js";
import { mainCtx, freshEngine } from "./helpers.js";

describe("publish_page", () => {
  it("stores a valid page and returns { num, subpages }", () => {
    const engine = freshEngine();
    const r = publishPage(engine, { num: "200", rows: [{ row: 1, cells: ["Money"] }] }, mainCtx(1));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.num).toBe("200");
      expect(r.value.subpages).toBe(1);
    }
    expect(readPageTti(engine, "200", mainCtx(1))).not.toBeNull();
  });

  it("returns SCHEMA_INVALID for a bad field", () => {
    const engine = freshEngine();
    const r = publishPage(engine, { num: "200" }, mainCtx(1));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("SCHEMA_INVALID");
  });

  it("returns ROW_OVERFLOW with over count", () => {
    const engine = freshEngine();
    const r = publishPage(engine, { num: "200", rows: [{ row: 1, cells: ["x".repeat(45)] }] }, mainCtx(1));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("ROW_OVERFLOW");
      expect(r.error.over).toBe(5);
    }
  });

  it("returns CHAR_NOT_G0 with the offending character", () => {
    const engine = freshEngine();
    const r = publishPage(engine, { num: "200", rows: [{ row: 1, cells: ["a\u00e9"] }] }, mainCtx(1));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("CHAR_NOT_G0");
      expect(r.error.char).toBe("\u00e9");
    }
  });
});
