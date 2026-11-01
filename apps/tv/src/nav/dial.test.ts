/**
 * Unit tests for the 3-digit dial state machine.
 */
import { describe, expect, it } from "vitest";
import { dialDigit, dialReset } from "./dial.js";

describe("dial state machine", () => {
  it("starts with empty buffer", () => {
    const state = dialReset();
    expect(state.buffer).toBe("");
  });

  it("buffers first digit", () => {
    const state = dialReset();
    const out = dialDigit(state, "1");
    expect(out.type).toBe("buffered");
    if (out.type === "buffered") expect(out.buffer).toBe("1");
  });

  it("buffers second digit", () => {
    const state = { buffer: "1" };
    const out = dialDigit(state, "0");
    expect(out.type).toBe("buffered");
    if (out.type === "buffered") expect(out.buffer).toBe("10");
  });

  it("emits complete on third digit", () => {
    const state = { buffer: "10" };
    const out = dialDigit(state, "1");
    expect(out.type).toBe("complete");
    if (out.type === "complete") expect(out.pageNum).toBe("101");
  });

  it("ignores non-digit input", () => {
    const state = { buffer: "1" };
    const outLetter = dialDigit(state, "x");
    expect(outLetter.type).toBe("ignored");
    const outEmpty = dialDigit(state, "");
    expect(outEmpty.type).toBe("ignored");
    const outSpace = dialDigit(state, " ");
    expect(outSpace.type).toBe("ignored");
  });

  it("reset clears buffer", () => {
    const reset = dialReset();
    expect(reset.buffer).toBe("");
  });

  it("complete output has 3-character pageNum", () => {
    const out = dialDigit({ buffer: "99" }, "9");
    expect(out.type).toBe("complete");
    if (out.type === "complete") {
      expect(out.pageNum).toHaveLength(3);
      expect(out.pageNum).toBe("999");
    }
  });

  it("page 000 is valid (decoded as 000)", () => {
    const out = dialDigit({ buffer: "00" }, "0");
    expect(out.type).toBe("complete");
    if (out.type === "complete") expect(out.pageNum).toBe("000");
  });
});
