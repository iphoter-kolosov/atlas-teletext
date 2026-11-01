/**
 * On-screen remote control — DOM structure.
 *
 * Design: design.md § remote.ts
 * Language switcher order: RU · EN · HU (REQ-I18N-003).
 */
import type { FastextLink, TeletextPage } from "@atlas/teletext";
import type { TvStateBus } from "../state/tv-state.js";
import { type I18nKey, type Lang, t } from "./i18n.js";

const FASTEXT_COLOURS = ["red", "green", "yellow", "cyan"] as const;
type FastextColour = (typeof FASTEXT_COLOURS)[number];

const CSS_COLOUR: Record<FastextColour, string> = {
  red: "var(--key-red, #FF0000)",
  green: "var(--key-green, #00AA00)",
  yellow: "var(--key-yellow, #AAAA00)",
  cyan: "var(--key-cyan, #00AAAA)",
};

const FASTEXT_KEY_MAP: Record<FastextColour, I18nKey> = {
  red: "remote.red",
  green: "remote.green",
  yellow: "remote.yellow",
  cyan: "remote.cyan",
};

const FASTEXT_KEY_INDEX: Record<FastextColour, 0 | 1 | 2 | 3> = {
  red: 0,
  green: 1,
  yellow: 2,
  cyan: 3,
};

export class Remote {
  readonly el: HTMLElement;
  private readonly _bus: TvStateBus;
  private _lang: Lang;
  private _fastextBtns: Record<FastextColour, HTMLButtonElement>;
  private _holdBtn: HTMLButtonElement;
  private _revealBtn: HTMLButtonElement;
  private _indexBtn: HTMLButtonElement;
  private _langBtns: Record<Lang, HTMLButtonElement>;
  private _digitBtns: Record<string, HTMLButtonElement> = {};

  constructor(container: HTMLElement, bus: TvStateBus, lang: Lang) {
    this._bus = bus;
    this._lang = lang;

    const el = document.createElement("div");
    el.id = "remote";
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", "Teletext remote");
    this.el = el;

    // --- Fastext row ---
    const fastextRow = document.createElement("div");
    fastextRow.className = "remote__fastext";

    this._fastextBtns = {} as Record<FastextColour, HTMLButtonElement>;
    for (const colour of FASTEXT_COLOURS) {
      const btn = document.createElement("button");
      btn.dataset["key"] = colour;
      btn.className = `fastext-key fastext-key--${colour}`;
      btn.style.backgroundColor = CSS_COLOUR[colour];
      btn.style.color = "#fff";
      btn.setAttribute("aria-label", `${colour} Fastext key`);
      btn.setAttribute("data-key", colour);
      btn.textContent = t(FASTEXT_KEY_MAP[colour], lang);
      btn.addEventListener("click", () => {
        if (!btn.disabled) {
          bus.emit({ type: "FASTEXT_PRESSED", key: FASTEXT_KEY_INDEX[colour] });
        }
      });
      this._fastextBtns[colour] = btn;
      fastextRow.appendChild(btn);
    }

    // --- Digit pad ---
    const digitPad = document.createElement("div");
    digitPad.className = "remote__digits";

    const digitLayout = [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], [null, "0", null]];
    for (const rowKeys of digitLayout) {
      const row = document.createElement("div");
      row.className = "remote__digit-row";
      for (const key of rowKeys) {
        if (key === null) {
          const spacer = document.createElement("div");
          spacer.className = "remote__digit-spacer";
          row.appendChild(spacer);
        } else {
          const btn = document.createElement("button");
          btn.className = "digit-key";
          btn.setAttribute("aria-label", `Digit ${key}`);
          btn.textContent = key;
          btn.addEventListener("click", () => bus.emit({ type: "DIGIT_ENTERED", digit: key }));
          this._digitBtns[key] = btn;
          row.appendChild(btn);
        }
      }
      digitPad.appendChild(row);
    }

    // --- Nav row ---
    const navRow = document.createElement("div");
    navRow.className = "remote__nav";

    this._indexBtn = this._makeNavBtn("index", t("remote.index", lang), () => bus.emit({ type: "INDEX_PRESSED" }));
    this._holdBtn = this._makeNavBtn("hold", t("remote.hold", lang), () => bus.emit({ type: "HOLD_PRESSED" }));
    this._revealBtn = this._makeNavBtn("reveal", t("remote.reveal", lang), () => bus.emit({ type: "REVEAL_PRESSED" }));

    navRow.appendChild(this._indexBtn);
    navRow.appendChild(this._holdBtn);
    navRow.appendChild(this._revealBtn);

    // --- Language switcher (order: RU · EN · HU) ---
    const langRow = document.createElement("div");
    langRow.className = "remote__lang";

    this._langBtns = {} as Record<Lang, HTMLButtonElement>;
    const langOrder: Lang[] = ["ru", "en", "hu"];
    const langLabels: Record<Lang, string> = { ru: "РУС", en: "ENG", hu: "MAG" };
    for (const l of langOrder) {
      const btn = document.createElement("button");
      btn.dataset["lang"] = l;
      btn.className = `lang-btn${l === lang ? " lang-btn--active" : ""}`;
      btn.setAttribute("aria-label", `Language: ${l.toUpperCase()}`);
      btn.setAttribute("aria-pressed", l === lang ? "true" : "false");
      btn.textContent = langLabels[l];
      btn.addEventListener("click", () => {
        bus.emit({ type: "LANG_CHANGED", lang: l });
        this.updateLang(l);
      });
      this._langBtns[l] = btn;
      langRow.appendChild(btn);
    }

    el.appendChild(fastextRow);
    el.appendChild(digitPad);
    el.appendChild(navRow);
    el.appendChild(langRow);

    container.appendChild(el);
  }

  /**
   * Update Fastext key enabled/disabled states from the current page's links.
   */
  updateFastext(page: TeletextPage | null): void {
    for (const colour of FASTEXT_COLOURS) {
      const btn = this._fastextBtns[colour];
      const keyIdx = FASTEXT_KEY_INDEX[colour];
      const link: FastextLink | undefined = page?.fastextLinks[keyIdx];
      const enabled = link?.present === true;
      btn.disabled = !enabled;
      btn.style.opacity = enabled ? "1" : "0.3";
      btn.style.pointerEvents = enabled ? "" : "none";
    }
  }

  /**
   * Relabel all buttons for the new language.
   */
  updateLang(lang: Lang): void {
    this._lang = lang;

    for (const colour of FASTEXT_COLOURS) {
      this._fastextBtns[colour].textContent = t(FASTEXT_KEY_MAP[colour], lang);
    }
    this._indexBtn.textContent = t("remote.index", lang);
    this._holdBtn.textContent = t("remote.hold", lang);
    this._revealBtn.textContent = t("remote.reveal", lang);

    for (const l of ["ru", "en", "hu"] as Lang[]) {
      const btn = this._langBtns[l];
      const active = l === lang;
      btn.classList.toggle("lang-btn--active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    }
  }

  private _makeNavBtn(key: string, label: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.dataset["key"] = key;
    btn.className = "nav-key";
    btn.setAttribute("aria-label", label);
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    return btn;
  }
}

/**
 * Factory function — creates a Remote and mounts it in the container.
 */
export function createRemote(container: HTMLElement, bus: TvStateBus, lang: Lang): Remote {
  return new Remote(container, bus, lang);
}
