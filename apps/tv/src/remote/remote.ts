/**
 * On-screen remote control — DOM structure.
 *
 * Show mode (tv-ui REQ-SHOW-013…015): a compact remote with icons and colours instead of words.
 *  - digit keys 1–9 and 0 (CSS: one row on wide screens, a 3 × 4 keypad with 0 centred on narrow ones);
 *  - four round Fastext keys in red / green / yellow / cyan, no text;
 *  - icon keys INDEX (inline SVG house), REVEAL (ASCII "?"), HOLD (inline SVG pause bars);
 *  - the language switcher.
 * Every key carries `aria-label` and `title` from i18n; they are rewritten by `updateLang`.
 *
 * Language switcher (REQ-I18N-003): fixed order RU · EN · HU.
 * The CURRENT language is NOT shown as a button; only the other two languages
 * appear as buttons (labels: "RU", "EN", "HU" — not localised native names).
 *
 * Channel label (mcp-contract REQ-SAFE-011): the remote panel shows the visitor's
 * sandbox channel key — "Your channel: 4F2A" — so a judge can connect their agent
 * to `…/mcp?channel=<key>` and see its pages appear on this TV.
 */
import type { FastextLink, TeletextPage } from "@atlas/teletext";
import { getChannelKey } from "../api/channel.js";
import type { TvStateBus } from "../state/tv-state.js";
import { type I18nKey, type Lang, t } from "./i18n.js";

const FASTEXT_COLOURS = ["red", "green", "yellow", "cyan"] as const;
type FastextColour = (typeof FASTEXT_COLOURS)[number];

const FASTEXT_LABEL: Record<FastextColour, I18nKey> = {
  red: "key.red",
  green: "key.green",
  yellow: "key.yellow",
  cyan: "key.cyan",
};

const FASTEXT_KEY_INDEX: Record<FastextColour, 0 | 1 | 2 | 3> = {
  red: 0,
  green: 1,
  yellow: 2,
  cyan: 3,
};

/** Fixed display order for the language switcher (REQ-I18N-003). */
const LANG_ORDER: Lang[] = ["ru", "en", "hu"];

/** Short uppercase labels for the language switcher buttons (REQ-I18N-003). */
const LANG_LABEL: Record<Lang, string> = { ru: "RU", en: "EN", hu: "HU" };

const LANG_NAME: Record<Lang, I18nKey> = { ru: "lang.ru", en: "lang.en", hu: "lang.hu" };

const SVG_NS = "http://www.w3.org/2000/svg";

/** Small inline SVG (16 × 16) so the icons never depend on a font. */
function svgIcon(draw: (svg: SVGSVGElement) => void): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("class", "key-icon");
  draw(svg);
  return svg;
}

function houseIcon(): SVGSVGElement {
  return svgIcon((svg) => {
    const roof = document.createElementNS(SVG_NS, "path");
    roof.setAttribute("d", "M2 8 L8 2.5 L14 8 M3.8 7 V13.5 H12.2 V7");
    roof.setAttribute("fill", "none");
    roof.setAttribute("stroke", "currentColor");
    roof.setAttribute("stroke-width", "1.6");
    roof.setAttribute("stroke-linejoin", "round");
    roof.setAttribute("stroke-linecap", "round");
    svg.appendChild(roof);
  });
}

function pauseIcon(): SVGSVGElement {
  return svgIcon((svg) => {
    for (const x of [3.5, 9.5]) {
      const bar = document.createElementNS(SVG_NS, "rect");
      bar.setAttribute("x", String(x));
      bar.setAttribute("y", "2.5");
      bar.setAttribute("width", "3");
      bar.setAttribute("height", "11");
      bar.setAttribute("rx", "0.8");
      bar.setAttribute("fill", "currentColor");
      svg.appendChild(bar);
    }
  });
}

export class Remote {
  readonly el: HTMLElement;
  private readonly _bus: TvStateBus;
  private _lang: Lang;
  private _fastextBtns: Record<FastextColour, HTMLButtonElement>;
  private _holdBtn: HTMLButtonElement;
  private _revealBtn: HTMLButtonElement;
  private _indexBtn: HTMLButtonElement;
  /** Lang → button element. Only two are visible at any time (non-current languages). */
  private _langBtns: Record<Lang, HTMLButtonElement>;
  private _langRow: HTMLElement;
  private _digitBtns: Record<string, HTMLButtonElement> = {};
  /** Every key with its label builder; `updateLang` re-applies all of them. */
  private _labelled: Array<{ el: HTMLElement; text: (lang: Lang) => string }> = [];

  constructor(container: HTMLElement, bus: TvStateBus, lang: Lang) {
    this._bus = bus;
    this._lang = lang;

    const el = document.createElement("div");
    el.id = "remote";
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", "Teletext remote");
    this.el = el;

    // --- Fastext row: four round colour keys, no text ---
    const fastextRow = document.createElement("div");
    fastextRow.className = "remote__fastext";

    this._fastextBtns = {} as Record<FastextColour, HTMLButtonElement>;
    for (const colour of FASTEXT_COLOURS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.key = colour;
      btn.className = `fastext-key fastext-key--${colour}`;
      this._label(btn, (l) => t(FASTEXT_LABEL[colour], l));
      btn.addEventListener("click", () => {
        if (!btn.disabled) {
          bus.emit({ type: "FASTEXT_PRESSED", key: FASTEXT_KEY_INDEX[colour] });
        }
      });
      this._fastextBtns[colour] = btn;
      fastextRow.appendChild(btn);
    }

    // --- Digit pad (4 rows of 3 cells; CSS lays it out as one row or a 3 × 4 keypad) ---
    const digitPad = document.createElement("div");
    digitPad.className = "remote__digits";

    const digitLayout = [
      ["1", "2", "3"],
      ["4", "5", "6"],
      ["7", "8", "9"],
      [null, "0", null],
    ];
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
          btn.type = "button";
          btn.className = "digit-key";
          btn.textContent = key;
          this._label(btn, (l) => `${t("key.digit", l)} ${key}`);
          btn.addEventListener("click", () => bus.emit({ type: "DIGIT_ENTERED", digit: key }));
          this._digitBtns[key] = btn;
          row.appendChild(btn);
        }
      }
      digitPad.appendChild(row);
    }

    // --- Nav row: INDEX (house), REVEAL (?), HOLD (pause) ---
    const navRow = document.createElement("div");
    navRow.className = "remote__nav";

    this._indexBtn = this._makeNavBtn("index", "key.index", () =>
      bus.emit({ type: "INDEX_PRESSED" })
    );
    this._indexBtn.appendChild(houseIcon());
    this._revealBtn = this._makeNavBtn("reveal", "key.reveal", () =>
      bus.emit({ type: "REVEAL_PRESSED" })
    );
    this._revealBtn.textContent = "?";
    this._holdBtn = this._makeNavBtn("hold", "key.hold", () => bus.emit({ type: "HOLD_PRESSED" }));
    this._holdBtn.appendChild(pauseIcon());

    navRow.appendChild(this._indexBtn);
    navRow.appendChild(this._revealBtn);
    navRow.appendChild(this._holdBtn);

    // --- Language switcher (fixed order: RU · EN · HU; current lang hidden) ---
    // Only the two non-current languages are visible as buttons (REQ-I18N-003).
    const langRow = document.createElement("div");
    langRow.className = "remote__lang";
    this._langRow = langRow;

    this._langBtns = {} as Record<Lang, HTMLButtonElement>;
    for (const l of LANG_ORDER) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.lang = l;
      btn.className = "lang-btn";
      btn.textContent = LANG_LABEL[l];
      // The name of the language is the same in every interface language.
      this._label(btn, (lg) => t(LANG_NAME[l], lg));
      btn.addEventListener("click", () => {
        bus.emit({ type: "LANG_CHANGED", lang: l });
        this.updateLang(l);
      });
      this._langBtns[l] = btn;
      langRow.appendChild(btn);
    }

    // --- Channel label: "Your channel: 4F2A" (mcp-contract REQ-SAFE-011) ---
    const channelRow = document.createElement("div");
    channelRow.className = "remote__channel";
    const channelKey = getChannelKey();
    if (channelKey) {
      channelRow.textContent = `Your channel: ${channelKey}`;
      channelRow.setAttribute("data-channel", channelKey);
      channelRow.setAttribute(
        "title",
        `Connect your agent to /mcp?channel=${channelKey} to publish onto this TV`
      );
    }

    el.appendChild(fastextRow);
    el.appendChild(digitPad);
    el.appendChild(navRow);
    el.appendChild(langRow);
    el.appendChild(channelRow);

    container.appendChild(el);

    // Apply initial visibility (hide the current language button).
    this._refreshLangVisibility(lang);
  }

  /**
   * Update Fastext key enabled/disabled states from the current page's links.
   * On a page that carries a pending decision the red, green and yellow keys answer
   * the decision (Sign / Later / Skip) instead of following links, so they are
   * enabled even when the page has no Fastext link for them (REQ-SHOW-024): the
   * keyboard always allowed this, the on-screen remote did not.
   */
  updateFastext(page: TeletextPage | null, decisionPending = false): void {
    for (const colour of FASTEXT_COLOURS) {
      const btn = this._fastextBtns[colour];
      const keyIdx = FASTEXT_KEY_INDEX[colour];
      const link: FastextLink | undefined = page?.fastextLinks[keyIdx];
      const answersDecision = decisionPending && colour !== "cyan";
      const enabled = link?.present === true || answersDecision;
      btn.disabled = !enabled;
      btn.style.opacity = enabled ? "1" : "0.3";
      btn.style.pointerEvents = enabled ? "" : "none";
    }
  }

  /**
   * Rewrite every `aria-label` and `title` in the new language and update the lang switcher visibility.
   */
  updateLang(lang: Lang): void {
    this._lang = lang;
    for (const item of this._labelled) {
      const text = item.text(lang);
      item.el.setAttribute("aria-label", text);
      item.el.setAttribute("title", text);
    }
    this._refreshLangVisibility(lang);
  }

  /**
   * Show only the two non-current language buttons, in fixed order RU · EN · HU.
   * The current language is hidden entirely (REQ-I18N-003 owner's rule).
   */
  private _refreshLangVisibility(current: Lang): void {
    for (const l of LANG_ORDER) {
      const btn = this._langBtns[l];
      if (l === current) {
        // Hide the current language button.
        btn.style.display = "none";
        btn.setAttribute("aria-hidden", "true");
      } else {
        btn.style.display = "";
        btn.removeAttribute("aria-hidden");
      }
    }
  }

  /** Register an element for `aria-label` + `title` and apply them in the current language. */
  private _label(el: HTMLElement, text: (lang: Lang) => string): void {
    this._labelled.push({ el, text });
    const label = text(this._lang);
    el.setAttribute("aria-label", label);
    el.setAttribute("title", label);
  }

  private _makeNavBtn(key: string, labelKey: I18nKey, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.key = key;
    btn.className = "nav-key";
    this._label(btn, (l) => t(labelKey, l));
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
