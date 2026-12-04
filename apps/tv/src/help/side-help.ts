/**
 * Side help panels (show mode only): "How to use" on the left, "This page" on the right.
 * Built with textContent only (no innerHTML), so no page or channel text can inject markup.
 */
import { getChannelKey } from "../api/channel.js";
import type { Lang } from "../remote/i18n.js";
import { GUIDE, THIS_PAGE, TRY_IT, pageNote } from "./help-text.js";

export interface SideHelp {
  readonly left: HTMLElement;
  readonly right: HTMLElement;
  update(pageNum: string | null, lang: Lang): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function createSideHelp(): SideHelp {
  const left = el("aside", "side-help side-help--left");
  const right = el("aside", "side-help side-help--right");
  left.setAttribute("aria-label", "Help");
  right.setAttribute("aria-live", "polite");

  const update = (pageNum: string | null, lang: Lang): void => {
    const g = GUIDE[lang];
    left.replaceChildren(el("h2", "side-help__title", g.title), el("p", "side-help__intro", g.intro));
    const list = el("ol", "side-help__steps");
    for (const s of g.steps) list.appendChild(el("li", "", s));
    left.appendChild(list);
    const key = getChannelKey();
    if (key) left.appendChild(el("p", "side-help__channel", `${g.channel}: ${key}`));
    left.appendChild(el("p", "side-help__note", g.langNote));

    const n = pageNote(pageNum, lang);
    right.replaceChildren(
      el("div", "side-help__kicker", THIS_PAGE[lang].toLocaleUpperCase(lang)),
      el("h2", "side-help__title", n.title),
      el("p", "side-help__body", n.body),
    );
    if (n.tryIt) {
      const t = el("div", "side-help__try");
      t.append(el("span", "side-help__try-label", TRY_IT[lang].toLocaleUpperCase(lang)), el("p", "", n.tryIt));
      right.appendChild(t);
    }
  };

  return { left, right, update };
}
