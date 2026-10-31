/**
 * Unit tests for attributes.ts (task T-ATTR-01).
 */
import { describe, expect, it } from "vitest";
import { ATTR } from "./attributes.js";

describe("ATTR constants", () => {
  it("every exported constant is in the range 0x01–0x1F", () => {
    for (const [key, value] of Object.entries(ATTR)) {
      expect(value, `ATTR.${key} = ${value}`).toBeGreaterThanOrEqual(0x01);
      expect(value, `ATTR.${key} = ${value}`).toBeLessThanOrEqual(0x1f);
    }
  });

  it("does not contain the Level 2.5+ code 0x00 (alpha black)", () => {
    const values = Object.values(ATTR);
    expect(values).not.toContain(0x00);
  });

  it("does not contain the Level 2.5+ code 0x0E (double width)", () => {
    const values = Object.values(ATTR);
    expect(values).not.toContain(0x0e);
  });

  it("does not contain the Level 2.5+ code 0x0F (double size)", () => {
    const values = Object.values(ATTR);
    expect(values).not.toContain(0x0f);
  });

  it("does not contain the Level 2.5+ code 0x10 (mosaic black)", () => {
    const values = Object.values(ATTR);
    expect(values).not.toContain(0x10);
  });

  it("has correct values for alpha colour attributes", () => {
    expect(ATTR.ALPHA_RED).toBe(0x01);
    expect(ATTR.ALPHA_GREEN).toBe(0x02);
    expect(ATTR.ALPHA_YELLOW).toBe(0x03);
    expect(ATTR.ALPHA_BLUE).toBe(0x04);
    expect(ATTR.ALPHA_MAGENTA).toBe(0x05);
    expect(ATTR.ALPHA_CYAN).toBe(0x06);
    expect(ATTR.ALPHA_WHITE).toBe(0x07);
  });

  it("has correct values for mosaic colour attributes", () => {
    expect(ATTR.MOSAIC_RED).toBe(0x11);
    expect(ATTR.MOSAIC_GREEN).toBe(0x12);
    expect(ATTR.MOSAIC_YELLOW).toBe(0x13);
    expect(ATTR.MOSAIC_BLUE).toBe(0x14);
    expect(ATTR.MOSAIC_MAGENTA).toBe(0x15);
    expect(ATTR.MOSAIC_CYAN).toBe(0x16);
    expect(ATTR.MOSAIC_WHITE).toBe(0x17);
  });

  it("has correct values for other attributes", () => {
    expect(ATTR.FLASH).toBe(0x08);
    expect(ATTR.STEADY).toBe(0x09);
    expect(ATTR.END_BOX).toBe(0x0a);
    expect(ATTR.START_BOX).toBe(0x0b);
    expect(ATTR.NORMAL_HEIGHT).toBe(0x0c);
    expect(ATTR.DOUBLE_HEIGHT).toBe(0x0d);
    expect(ATTR.CONCEAL).toBe(0x18);
    expect(ATTR.CONTIGUOUS_MOSAICS).toBe(0x19);
    expect(ATTR.SEPARATED_MOSAICS).toBe(0x1a);
    expect(ATTR.ESC_SWITCH_G0).toBe(0x1b);
    expect(ATTR.BLACK_BACKGROUND).toBe(0x1c);
    expect(ATTR.NEW_BACKGROUND).toBe(0x1d);
    expect(ATTR.HOLD_MOSAICS).toBe(0x1e);
    expect(ATTR.RELEASE_MOSAICS).toBe(0x1f);
  });
});
