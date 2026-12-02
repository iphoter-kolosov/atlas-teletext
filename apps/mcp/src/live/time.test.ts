import { describe, expect, it } from "vitest";
import { budapestDayStart, budapestHour, formatHHMM, isNight } from "./time.js";

const utc = (s: string): number => Date.parse(s);

describe("Europe/Budapest time", () => {
  it("winter is UTC+1", () => {
    expect(formatHHMM(utc("2026-12-02T10:30:00Z"))).toBe("11:30");
  });

  it("summer is UTC+2", () => {
    expect(formatHHMM(utc("2026-07-01T10:30:00Z"))).toBe("12:30");
  });

  it("midnight is 00:00, not 24:00", () => {
    expect(formatHHMM(utc("2026-12-01T23:00:00Z"))).toBe("00:00");
    expect(budapestHour(utc("2026-12-01T23:00:00Z"))).toBe(0);
  });

  it("day start in winter", () => {
    expect(budapestDayStart(utc("2026-12-02T10:30:00Z"))).toBe(utc("2026-12-01T23:00:00Z"));
  });

  it("day start in summer", () => {
    expect(budapestDayStart(utc("2026-07-01T10:30:00Z"))).toBe(utc("2026-06-30T22:00:00Z"));
  });

  it("day start on the spring switch day (2026-03-29)", () => {
    expect(budapestDayStart(utc("2026-03-29T12:00:00Z"))).toBe(utc("2026-03-28T23:00:00Z"));
  });

  it("day start on the autumn switch day (2026-10-25)", () => {
    expect(budapestDayStart(utc("2026-10-25T12:00:00Z"))).toBe(utc("2026-10-24T22:00:00Z"));
  });

  it("day start of the exact midnight instant is itself", () => {
    const m = utc("2026-12-01T23:00:00Z");
    expect(budapestDayStart(m)).toBe(m);
    expect(budapestDayStart(m - 1)).toBe(utc("2026-11-30T23:00:00Z"));
  });

  it("night is 22:00 to 07:00", () => {
    expect(isNight(utc("2026-12-02T20:59:00Z"))).toBe(false); // 21:59
    expect(isNight(utc("2026-12-02T21:00:00Z"))).toBe(true); // 22:00
    expect(isNight(utc("2026-12-02T05:59:00Z"))).toBe(true); // 06:59
    expect(isNight(utc("2026-12-02T06:00:00Z"))).toBe(false); // 07:00
  });
});
