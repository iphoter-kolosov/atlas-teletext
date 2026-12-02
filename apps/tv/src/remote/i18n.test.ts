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
  "key.red",
  "key.green",
  "key.yellow",
  "key.cyan",
  "key.index",
  "key.reveal",
  "key.hold",
  "key.digit",
  "lang.ru",
  "lang.en",
  "lang.hu",
  "live.on",
  "live.off",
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

// Show mode (REQ-SHOW-014, REQ-SHOW-010): the labels of the icon keys and of the lamp.
const SHOW_KEYS: I18nKey[] = [
  "key.red",
  "key.green",
  "key.yellow",
  "key.cyan",
  "key.index",
  "key.reveal",
  "key.hold",
  "key.digit",
  "live.on",
  "live.off",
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

describe("show mode labels (REQ-SHOW-010, REQ-SHOW-014)", () => {
  it("every show label exists, is non-empty and has no leading or trailing space in EN, RU and HU", () => {
    for (const lang of ALL_LANGS) {
      for (const key of SHOW_KEYS) {
        const label = t(key, lang);
        expect(label.length).toBeGreaterThan(0);
        expect(label).toBe(label.trim());
      }
    }
  });

  it("the three languages differ for every show label except the language names", () => {
    for (const key of SHOW_KEYS) {
      const set = new Set(ALL_LANGS.map((l) => t(key, l)));
      expect(set.size).toBe(3);
    }
  });

  it("the digit word and the lamp states are the expected ones", () => {
    expect(t("key.digit", "en")).toBe("Digit");
    expect(t("live.on", "en")).toBe("On air");
    expect(t("live.off", "en")).toBe("Off air");
    expect(t("live.on", "ru")).toBe("В эфире");
    expect(t("live.on", "hu")).toBe("Adásban");
  });

  it("the language names are the same in every interface language", () => {
    for (const lang of ALL_LANGS) {
      expect(t("lang.ru", lang)).toBe("Русский");
      expect(t("lang.en", lang)).toBe("English");
      expect(t("lang.hu", lang)).toBe("Magyar");
    }
  });
});
