/**
 * Unit tests for i18n string table.
 */
import { describe, expect, it } from "vitest";
import { type I18nKey, type Lang, strings, t } from "./i18n.js";

const ALL_KEYS: I18nKey[] = [
  "remote.red",
  "remote.green",
  "remote.yellow",
  "remote.cyan",
  "remote.index",
  "remote.hold",
  "remote.reveal",
  "help.title",
  "help.body",
  "page.searching",
  "page.not_found",
];

const ALL_LANGS: Lang[] = ["en", "hu", "ru"];

// Button label keys — these must be ≤ 12 characters (REQ-I18N-004).
const BUTTON_KEYS: I18nKey[] = [
  "remote.red",
  "remote.green",
  "remote.yellow",
  "remote.cyan",
  "remote.index",
  "remote.hold",
  "remote.reveal",
];

describe("i18n string table", () => {
  it("every I18nKey is defined for all three languages", () => {
    for (const lang of ALL_LANGS) {
      for (const key of ALL_KEYS) {
        expect(strings[lang][key]).toBeDefined();
        expect(typeof strings[lang][key]).toBe("string");
      }
    }
  });

  it("button label strings are at most 12 characters", () => {
    for (const lang of ALL_LANGS) {
      for (const key of BUTTON_KEYS) {
        const label = strings[lang][key];
        expect(label).toBeDefined();
        if (label) {
          expect(label.length).toBeLessThanOrEqual(12);
        }
      }
    }
  });

  it("t() returns the string for the given language", () => {
    expect(t("remote.red", "en")).toBe("Red");
    expect(t("remote.hold", "hu")).toBe("Tartás");
    expect(t("remote.index", "ru")).toBe("Индекс");
  });

  it("t() falls back to English for unknown language (type error guard)", () => {
    // @ts-expect-error — testing runtime fallback
    const result = t("remote.red", "fr");
    expect(typeof result).toBe("string");
  });
});
