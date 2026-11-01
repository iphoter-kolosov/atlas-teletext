/**
 * Unit tests for the on-screen remote DOM controller.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { ABSENT_LINK, makeEmptyRow, makePageAddress } from "@atlas/teletext";
import type { TeletextPage } from "@atlas/teletext";
import { Navigator } from "../nav/navigator.js";
import { TvStateBus, initialState } from "../state/tv-state.js";
import { createRemote } from "./remote.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeContainer(): HTMLElement {
  return document.createElement("div");
}

function makePageWithLinks(
  links: Array<{ present: true; mag: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8; page: number } | { present: false }>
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

    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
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

  it("updateLang relabels buttons in the new language", () => {
    const bus = new TvStateBus(initialState());
    const container = makeContainer();
    const remote = createRemote(container, bus, "en");

    remote.updateLang("hu");

    // "Tartás" is the HU label for Hold
    const holdBtn = container.querySelector<HTMLButtonElement>("button[data-key='hold']");
    expect(holdBtn?.textContent).toBe("Tartás");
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
