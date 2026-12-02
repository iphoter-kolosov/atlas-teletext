/**
 * ON AIR lamp on the bezel (tv-ui REQ-SHOW-008, REQ-SHOW-010).
 *
 * `div#on-air-lamp[role=status]` with a dot and the text "ON AIR". Lit = `data-on="true"` and the class
 * `on-air-lamp--on` (red, glow, slow pulse; style.css switches the pulse off for reduced motion).
 * The accessible name comes from i18n and follows both the lamp state and the interface language.
 */
import { type Lang, t } from "../remote/i18n.js";

export class Lamp {
  readonly el: HTMLElement;
  private _on = false;
  private _lang: Lang;

  constructor(lang: Lang) {
    this._lang = lang;
    const el = document.createElement("div");
    el.id = "on-air-lamp";
    el.className = "on-air-lamp";
    el.setAttribute("role", "status");

    const dot = document.createElement("span");
    dot.className = "on-air-lamp__dot";
    dot.setAttribute("aria-hidden", "true");

    const label = document.createElement("span");
    label.className = "on-air-lamp__label";
    label.setAttribute("aria-hidden", "true");
    label.textContent = "ON AIR";

    el.appendChild(dot);
    el.appendChild(label);
    this.el = el;
    this._render();
  }

  /** True while the lamp is lit. */
  get onAir(): boolean {
    return this._on;
  }

  set(onAir: boolean): void {
    this._on = onAir;
    this._render();
  }

  setLang(lang: Lang): void {
    this._lang = lang;
    this._render();
  }

  private _render(): void {
    this.el.dataset.on = this._on ? "true" : "false";
    this.el.classList.toggle("on-air-lamp--on", this._on);
    this.el.setAttribute("aria-label", t(this._on ? "live.on" : "live.off", this._lang));
  }
}
