/**
 * i18n string table for EN / HU / RU.
 * `remote.*` labels ≤ 12 characters (REQ-I18N-004).
 *
 * Language switcher order (REQ-I18N-003): RU · EN · HU.
 *
 * Show mode (REQ-SHOW-014): the remote keys are icons and colours, so their words are used as
 * `aria-label` and `title` (`key.*`); `live.*` label the ON AIR lamp (REQ-SHOW-010).
 */

export type Lang = "en" | "hu" | "ru";

export type I18nKey =
  | "remote.red"
  | "remote.green"
  | "remote.yellow"
  | "remote.cyan"
  | "remote.index"
  | "remote.hold"
  | "remote.reveal"
  | "key.red"
  | "key.green"
  | "key.yellow"
  | "key.cyan"
  | "key.index"
  | "key.reveal"
  | "key.hold"
  | "key.digit"
  | "lang.ru"
  | "lang.en"
  | "lang.hu"
  | "live.on"
  | "live.off"
  | "help.title"
  | "help.body"
  | "page.searching"
  | "page.not_found";

type StringTable = Record<Lang, Record<I18nKey, string>>;

export const strings: StringTable = {
  en: {
    "remote.red": "Red",
    "remote.green": "Green",
    "remote.yellow": "Yellow",
    "remote.cyan": "Cyan",
    "remote.index": "Index",
    "remote.hold": "Hold",
    "remote.reveal": "Reveal",
    "key.red": "Red key",
    "key.green": "Green key",
    "key.yellow": "Yellow key",
    "key.cyan": "Cyan key",
    "key.index": "Index, page 100",
    "key.reveal": "Reveal hidden text",
    "key.hold": "Hold page",
    "key.digit": "Digit",
    "lang.ru": "Русский",
    "lang.en": "English",
    "lang.hu": "Magyar",
    "live.on": "On air",
    "live.off": "Off air",
    "help.title": "Atlas TV Help",
    "help.body": "Dial a page number or press a colour key.",
    "page.searching": "Searching...",
    "page.not_found": "Page not found",
  },
  hu: {
    "remote.red": "Piros",
    "remote.green": "Zöld",
    "remote.yellow": "Sárga",
    "remote.cyan": "Cián",
    "remote.index": "Index",
    "remote.hold": "Tartás",
    "remote.reveal": "Felfedés",
    "key.red": "Piros gomb",
    "key.green": "Zöld gomb",
    "key.yellow": "Sárga gomb",
    "key.cyan": "Cián gomb",
    "key.index": "Index, 100. oldal",
    "key.reveal": "Rejtett szöveg felfedése",
    "key.hold": "Oldal megtartása",
    "key.digit": "Számjegy",
    "lang.ru": "Русский",
    "lang.en": "English",
    "lang.hu": "Magyar",
    "live.on": "Adásban",
    "live.off": "Nincs adásban",
    "help.title": "Atlas TV súgó",
    "help.body": "Adjon meg oldalszámot vagy nyomjon színes gombot.",
    "page.searching": "Keresés...",
    "page.not_found": "Az oldal nem található",
  },
  ru: {
    "remote.red": "Красный",
    "remote.green": "Зелёный",
    "remote.yellow": "Жёлтый",
    "remote.cyan": "Голубой",
    "remote.index": "Индекс",
    "remote.hold": "Стоп",
    "remote.reveal": "Показать",
    "key.red": "Красная кнопка",
    "key.green": "Зелёная кнопка",
    "key.yellow": "Жёлтая кнопка",
    "key.cyan": "Голубая кнопка",
    "key.index": "Индекс, страница 100",
    "key.reveal": "Показать скрытый текст",
    "key.hold": "Остановить страницу",
    "key.digit": "Цифра",
    "lang.ru": "Русский",
    "lang.en": "English",
    "lang.hu": "Magyar",
    "live.on": "В эфире",
    "live.off": "Не в эфире",
    "help.title": "Справка Atlas TV",
    "help.body": "Наберите номер страницы или нажмите цветную кнопку.",
    "page.searching": "Поиск...",
    "page.not_found": "Страница не найдена",
  },
};

/**
 * Look up a translated string.
 * Falls back to English if the key is missing for the requested language.
 */
export function t(key: I18nKey, lang: Lang): string {
  return strings[lang]?.[key] ?? strings.en[key] ?? key;
}
