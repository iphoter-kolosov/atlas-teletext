/**
 * Unit tests for address.ts (task T-ADDR-01).
 */
import { describe, expect, it } from "vitest";
import { formatPageAddress, makePageAddress } from "./address.js";

describe("makePageAddress", () => {
  it("succeeds for magazine 1, page 0x00, subpage 0", () => {
    const result = makePageAddress(1, 0x00, 0);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.magazine).toBe(1);
      expect(result.value.page).toBe(0x00);
      expect(result.value.subpage).toBe(0);
    }
  });

  it("succeeds for magazine 8, page 0xFF, subpage 99", () => {
    const result = makePageAddress(8, 0xff, 99);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.magazine).toBe(8);
      expect(result.value.page).toBe(0xff);
      expect(result.value.subpage).toBe(99);
    }
  });

  it("returns INVALID_MAGAZINE for magazine 0", () => {
    const result = makePageAddress(0, 0, 0);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INVALID_MAGAZINE");
    }
  });

  it("returns INVALID_MAGAZINE for magazine 9", () => {
    const result = makePageAddress(9, 0, 0);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INVALID_MAGAZINE");
    }
  });

  it("returns INVALID_PAGE for page 0x100", () => {
    const result = makePageAddress(1, 0x100, 0);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INVALID_PAGE");
    }
  });

  it("returns INVALID_SUBPAGE for subpage 100", () => {
    const result = makePageAddress(1, 0, 100);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INVALID_SUBPAGE");
    }
  });

  it("returns INVALID_MAGAZINE for negative magazine", () => {
    const result = makePageAddress(-1, 0, 0);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INVALID_MAGAZINE");
    }
  });

  it("returns INVALID_PAGE for negative page", () => {
    const result = makePageAddress(1, -1, 0);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INVALID_PAGE");
    }
  });

  it("returns INVALID_SUBPAGE for negative subpage", () => {
    const result = makePageAddress(1, 0, -1);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("INVALID_SUBPAGE");
    }
  });
});

describe("formatPageAddress", () => {
  it("formats magazine 1, page 0x00 as '100'", () => {
    const result = makePageAddress(1, 0x00, 0);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(formatPageAddress(result.value)).toBe("100");
    }
  });

  it("formats magazine 8, page 0xFF as '8FF'", () => {
    const result = makePageAddress(8, 0xff, 0);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(formatPageAddress(result.value)).toBe("8FF");
    }
  });

  it("formats magazine 2, page 0x0A as '20A'", () => {
    const result = makePageAddress(2, 0x0a, 0);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(formatPageAddress(result.value)).toBe("20A");
    }
  });
});
