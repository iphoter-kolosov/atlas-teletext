import { ABSENT_LINK, makeEmptyRow, makePageAddress } from "@atlas/teletext";
import type { TeletextPage } from "@atlas/teletext";
/**
 * Unit tests for the on-screen remote DOM controller.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Navigator } from "../nav/navigator.js";
import { TvStateBus, initialState } from "../state/tv-state.js";
import { type Lang, t } from "./i18n.js";
import { createRemote } from "./remote.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeContainer(): HTMLElement {
  return document.createElement("div");
}

function makePageWithLinks(
  links: Array<
    { present: true; mag: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8; page: number } | { present: false }
  >
): TeletextPage {
  const addrResult = makePageAddress(1, 0, 0);
  if (!addrResult.ok) throw new Error("bad address");
  const fastextLinks = links.map((l) => {
    if (!l.present) return ABSENT_LINK;
    const r = makePageAddress(l.mag, l.page, 0);
    if (!r.ok) return ABSENT_LINK;
    return { present: true as const, address: r.value };
  });
  while (fastextLinks.length < 6) fastextLinks.push(ABSENT_LINK);
  return {
    address: addrResult.value,
    rows: Array.from({ length: 25 }, () => makeEmptyRow()),
    fastextLinks,
    cycleTime: 8,
    pageStatus: 0x8000,
    subcode: 0,
    region: 0,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Remote", () => {
  it("clicking digit buttons emits DIGIT_ENTERED events in order", () => {
    const bus = new TvStateBus(initialState());
    const container = makeContainer();
    createRemote(container, bus, "en");

    const digits: string[] = [];
    bus.on("DIGIT_ENTERED", (e) => digits.push(e.digit));

    const btn1 = container.querySelector<HTMLButtonElement>("button[aria-label='Digit 1']");
    const btn0 = container.querySelector<HTMLButtonElement>("button[aria-label='Digit 0']");
    btn1?.click();
    btn0?.click();
    btn1?.click();

    expect(digits).toEqual(["1", "0", "1"]);
  });

  it("clicking three digits with Navigator wired emits PAGE_REQUESTED once", () => {
    const bus = new TvStateBus(initialState());
    const container = makeContainer();
    createRemote(container, bus, "en");

    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {}))
    );
    const _nav = new Navigator(bus);

    const pages: string[] = [];
    bus.on("PAGE_REQUESTED", (e) => pages.push(e.num));

    const btn1 = container.querySelector<HTMLButtonElement>("button[aria-label='Digit 1']");
    const btn0 = container.querySelector<HTMLButtonElement>("button[aria-label='Digit 0']");
    btn1?.click();
    btn0?.click();
    btn1?.click();

    expect(pages).toEqual(["101"]);
  });

  it("disabled Fastext button does not emit FASTEXT_PRESSED when clicked", () => {
    const bus = new TvStateBus(initialState());
    const container = makeContainer();
    const remote = createRemote(container, bus, "en");

    const page = makePageWithLinks([
      { present: false },
      { present: false },
      { present: false },
      { present: false },
    ]);
    remote.updateFastext(page);

    const pressed: number[] = [];
    bus.on("FASTEXT_PRESSED", (e) => pressed.push(e.key));

    const redBtn = container.querySelector<HTMLButtonElement>("button[data-key='red']");
    expect(redBtn?.disabled).toBe(true);
    redBtn?.click();
    expect(pressed).toHaveLength(0);
  });

  it("on a page with a pending decision red/green/yellow are enabled without links, cyan is not (REQ-SHOW-024)", () => {
    const bus = new TvStateBus(initialState());
    const container = makeContainer();
    const remote = createRemote(container, bus, "en");
    const page = makePageWithLinks([
      { present: false },
      { present: false },
      { present: false },
      { present: false },
    ]);
    remote.updateFastext(page, true);
    const pressed: number[] = [];
    bus.on("FASTEXT_PRESSED", (e) => pressed.push(e.key));
    const btn = (c: string) =>
      container.querySelector<HTMLButtonElement>(`button[data-key='${c}']`);
    expect(btn("red")?.disabled).toBe(false);
    expect(btn("green")?.disabled).toBe(false);
    expect(btn("yellow")?.disabled).toBe(false);
    expect(btn("cyan")?.disabled).toBe(true);
    btn("red")?.click();
    expect(pressed).toEqual([0]);
    remote.updateFastext(page, false);
    expect(btn("red")?.disabled).toBe(true);
  });

  it("enabled Fastext button emits FASTEXT_PRESSED when clicked", () => {
    const bus = new TvStateBus(initialState());
    const container = makeContainer();
    const remote = createRemote(container, bus, "en");

    const page = makePageWithLinks([
      { present: true, mag: 2, page: 0 },
      { present: false },
      { present: false },
      { present: false },
    ]);
    remote.updateFastext(page);

    const pressed: number[] = [];
    bus.on("FASTEXT_PRESSED", (e) => pressed.push(e.key));

    const redBtn = container.querySelector<HTMLButtonElement>("button[data-key='red']");
    expect(redBtn?.disabled).toBe(false);
    redBtn?.click();
    expect(pressed).toEqual([0]);
  });

  it("language switcher emits LANG_CHANGED", () => {
    const bus = new TvStateBus(initialState());
    const container = makeContainer();
    createRemote(container, bus, "en");

    const langs: string[] = [];
    bus.on("LANG_CHANGED", (e) => langs.push(e.lang));

    const ruBtn = container.querySelector<HTMLButtonElement>("button[data-lang='ru']");
    ruBtn?.click();
    expect(langs).toEqual(["ru"]);
  });

  it("icon keys emit INDEX_PRESSED, REVEAL_PRESSED, HOLD_PRESSED", () => {
    const bus = new TvStateBus(initialState());
    const container = makeContainer();
    createRemote(container, bus, "en");

    const seen: string[] = [];
    bus.onAny((e) => seen.push(e.type));
    for (const key of ["index", "reveal", "hold"]) {
      container.querySelector<HTMLButtonElement>(`button[data-key='${key}']`)?.click();
    }
    expect(seen).toEqual(["INDEX_PRESSED", "REVEAL_PRESSED", "HOLD_PRESSED"]);
  });

  it("updateLang rewrites the aria-label and title of the hold key (HU)", () => {
    const bus = new TvStateBus(initialState());
    const container = makeContainer();
    const remote = createRemote(container, bus, "en");

    remote.updateLang("hu");

    const holdBtn = container.querySelector<HTMLButtonElement>("button[data-key='hold']");
    expect(holdBtn?.getAttribute("aria-label")).toBe(t("key.hold", "hu"));
    expect(holdBtn?.getAttribute("title")).toBe("Oldal megtartása");
  });

  // -------------------------------------------------------------------------
  // Show mode: icons and colours, labels from i18n (REQ-SHOW-013, REQ-SHOW-014)
  // -------------------------------------------------------------------------

  it("Fastext keys have no text, the four colour classes, and an i18n aria-label + title", () => {
    const bus = new TvStateBus(initialState());
    const container = makeContainer();
    createRemote(container, bus, "en");

    const expected: Array<[string, string]> = [
      ["red", "Red key"],
      ["green", "Green key"],
      ["yellow", "Yellow key"],
      ["cyan", "Cyan key"],
    ];
    for (const [colour, label] of expected) {
      const btn = container.querySelector<HTMLButtonElement>(`button[data-key='${colour}']`);
      expect(btn).not.toBeNull();
      expect(btn?.textContent).toBe("");
      expect(btn?.classList.contains(`fastext-key--${colour}`)).toBe(true);
      expect(btn?.getAttribute("aria-label")).toBe(label);
      expect(btn?.getAttribute("title")).toBe(label);
    }
  });

  it("the Fastext keys stay in the order red, green, yellow, cyan", () => {
    const container = makeContainer();
    createRemote(container, new TvStateBus(initialState()), "en");
    const order = [...container.querySelectorAll<HTMLButtonElement>(".remote__fastext button")].map(
      (b) => b.dataset.key
    );
    expect(order).toEqual(["red", "green", "yellow", "cyan"]);
  });

  it("digit keys 1–9 and 0 exist, in the order 1…9 then 0, and read 'Digit n'", () => {
    const container = makeContainer();
    createRemote(container, new TvStateBus(initialState()), "en");
    const digits = [...container.querySelectorAll<HTMLButtonElement>(".digit-key")];
    expect(digits.map((b) => b.textContent)).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "0",
    ]);
    for (const b of digits) {
      expect(b.getAttribute("aria-label")).toBe(`Digit ${b.textContent}`);
      expect(b.getAttribute("title")).toBe(`Digit ${b.textContent}`);
    }
  });

  it("the keypad has 0 centred: the last row is spacer, 0, spacer", () => {
    const container = makeContainer();
    createRemote(container, new TvStateBus(initialState()), "en");
    const rows = container.querySelectorAll(".remote__digit-row");
    expect(rows).toHaveLength(4);
    const last = [...(rows[3]?.children ?? [])];
    expect(last.map((c) => c.className)).toEqual([
      "remote__digit-spacer",
      "digit-key",
      "remote__digit-spacer",
    ]);
    expect(last[1]?.textContent).toBe("0");
  });

  it("icon keys show drawings, not words: SVG for INDEX and HOLD, '?' for REVEAL", () => {
    const container = makeContainer();
    createRemote(container, new TvStateBus(initialState()), "en");
    const index = container.querySelector("button[data-key='index']");
    const hold = container.querySelector("button[data-key='hold']");
    const reveal = container.querySelector("button[data-key='reveal']");
    expect(index?.querySelector("svg")).not.toBeNull();
    expect(hold?.querySelector("svg")).not.toBeNull();
    expect(index?.textContent).toBe("");
    expect(hold?.textContent).toBe("");
    expect(reveal?.querySelector("svg")).toBeNull();
    expect(reveal?.textContent).toBe("?");
  });

  it("every key has a non-empty aria-label and title in EN, RU and HU, and they change with the language", () => {
    const langs: Lang[] = ["en", "ru", "hu"];
    const container = makeContainer();
    const remote = createRemote(container, new TvStateBus(initialState()), "en");
    const keys = [...container.querySelectorAll<HTMLButtonElement>("button")];
    expect(keys.length).toBe(4 + 10 + 3 + 3); // Fastext, digits, icon keys, language buttons
    const seen = new Map<HTMLButtonElement, Set<string>>();
    for (const lang of langs) {
      remote.updateLang(lang);
      for (const key of keys) {
        const label = key.getAttribute("aria-label");
        expect(label, `${key.outerHTML} in ${lang}`).toBeTruthy();
        expect(key.getAttribute("title")).toBe(label);
        const set = seen.get(key) ?? new Set<string>();
        set.add(label ?? "");
        seen.set(key, set);
      }
    }
    // Words differ between languages for every key except the language buttons and the digits' numbers.
    const hold = container.querySelector<HTMLButtonElement>("button[data-key='hold']");
    expect(hold ? seen.get(hold)?.size : 0).toBe(3);
  });

  // -------------------------------------------------------------------------
  // Language switcher: current language hidden, other two shown (REQ-I18N-003)
  // -------------------------------------------------------------------------

  it("lang=en: RU and HU buttons visible, EN button hidden", () => {
    const bus = new TvStateBus(initialState());
    const container = makeContainer();
    createRemote(container, bus, "en");

    const ruBtn = container.querySelector<HTMLButtonElement>("button[data-lang='ru']");
    const enBtn = container.querySelector<HTMLButtonElement>("button[data-lang='en']");
    const huBtn = container.querySelector<HTMLButtonElement>("button[data-lang='hu']");

    expect(ruBtn?.style.display).not.toBe("none");
    expect(enBtn?.style.display).toBe("none");
    expect(huBtn?.style.display).not.toBe("none");
    // Labels are short uppercase codes, not native names
    expect(ruBtn?.textContent).toBe("RU");
    expect(huBtn?.textContent).toBe("HU");
  });

  it("lang=ru: EN and HU buttons visible, RU button hidden", () => {
    const bus = new TvStateBus(initialState());
    const container = makeContainer();
    createRemote(container, bus, "ru");

    const ruBtn = container.querySelector<HTMLButtonElement>("button[data-lang='ru']");
    const enBtn = container.querySelector<HTMLButtonElement>("button[data-lang='en']");
    const huBtn = container.querySelector<HTMLButtonElement>("button[data-lang='hu']");

    expect(ruBtn?.style.display).toBe("none");
    expect(enBtn?.style.display).not.toBe("none");
    expect(huBtn?.style.display).not.toBe("none");
    expect(enBtn?.textContent).toBe("EN");
    expect(huBtn?.textContent).toBe("HU");
  });

  it("lang=hu: RU and EN buttons visible, HU button hidden", () => {
    const bus = new TvStateBus(initialState());
    const container = makeContainer();
    createRemote(container, bus, "hu");

    const ruBtn = container.querySelector<HTMLButtonElement>("button[data-lang='ru']");
    const enBtn = container.querySelector<HTMLButtonElement>("button[data-lang='en']");
    const huBtn = container.querySelector<HTMLButtonElement>("button[data-lang='hu']");

    expect(ruBtn?.style.display).not.toBe("none");
    expect(enBtn?.style.display).not.toBe("none");
    expect(huBtn?.style.display).toBe("none");
    expect(ruBtn?.textContent).toBe("RU");
    expect(enBtn?.textContent).toBe("EN");
  });

  it("the language buttons stay in the fixed order RU · EN · HU, whatever the current language", () => {
    for (const lang of ["en", "ru", "hu"] as const) {
      const container = makeContainer();
      createRemote(container, new TvStateBus(initialState()), lang);
      const visible = [...container.querySelectorAll<HTMLButtonElement>(".lang-btn")]
        .filter((b) => b.style.display !== "none")
        .map((b) => b.textContent);
      const expected = ["RU", "EN", "HU"].filter((l) => l.toLowerCase() !== lang);
      expect(visible).toEqual(expected);
    }
  });

  it("switching from EN to RU hides RU button and shows EN", () => {
    const bus = new TvStateBus(initialState());
    const container = makeContainer();
    const remote = createRemote(container, bus, "en");

    // Before: EN is hidden, RU and HU visible
    const ruBtn = container.querySelector<HTMLButtonElement>("button[data-lang='ru']");
    const enBtn = container.querySelector<HTMLButtonElement>("button[data-lang='en']");
    expect(enBtn?.style.display).toBe("none");
    expect(ruBtn?.style.display).not.toBe("none");

    // Switch to RU
    remote.updateLang("ru");

    // After: RU is hidden, EN and HU visible
    expect(ruBtn?.style.display).toBe("none");
    expect(enBtn?.style.display).not.toBe("none");
  });
});
