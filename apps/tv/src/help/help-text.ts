/**
 * Side help for show mode: a "How to use" panel on the left and a "This page" panel on the right.
 *
 * Why: a first-time visitor (and a judge) saw a black TV and a remote and did not know what to dial,
 * what the colour keys do, or why the language buttons changed nothing (they only changed tooltips).
 * The panels follow the interface language; teletext pages themselves stay in English, as broadcast
 * teletext did, and the left panel says so.
 */
import type { Lang } from "../remote/i18n.js";

export interface HelpGuide {
  readonly title: string;
  readonly intro: string;
  readonly steps: readonly string[];
  readonly langNote: string;
  readonly channel: string;
}

export interface PageNote {
  readonly title: string;
  readonly body: string;
  readonly tryIt?: string;
}

export const GUIDE: Record<Lang, HelpGuide> = {
  en: {
    title: "How to use",
    intro:
      "AI agents do not ping you here. They publish teletext pages, and you read them when you choose.",
    steps: [
      "Dial a page: press three digits on the remote or the keyboard.",
      "100 index · 101 decisions · 400 Atlas Live · 300 sandbox day · 199 connect your agent.",
      "Coloured keys follow the coloured words at the bottom of a page.",
      "On a decision: red signs, green leaves it for later.",
      "⌂ goes to 100 · ? reveals hidden text · ❚❚ holds the page.",
    ],
    langNote: "Language buttons switch these notes and the remote. Pages stay in English, like broadcast teletext.",
    channel: "Your private channel",
  },
  hu: {
    title: "Használat",
    intro:
      "Az MI-ügynökök itt nem zaklatnak értesítésekkel. Teletext-oldalakat tesznek közzé, és te akkor olvasod, amikor akarod.",
    steps: [
      "Oldal hívása: üss be három számjegyet a távirányítón vagy a billentyűzeten.",
      "100 tartalom · 101 döntések · 400 Atlas Live · 300 homokozó nap · 199 saját ügynök csatlakoztatása.",
      "A színes gombok az oldal alján lévő színes szavakat követik.",
      "Döntésnél: piros = aláírás, zöld = később.",
      "⌂ a 100-as oldalra visz · ? felfedi a rejtett szöveget · ❚❚ megtartja az oldalt.",
    ],
    langNote: "A nyelvgombok ezt a súgót és a távirányítót váltják. Az oldalak angolul maradnak, mint az adásban.",
    channel: "Saját csatornád",
  },
  ru: {
    title: "Как пользоваться",
    intro:
      "Здесь ИИ-агенты не дёргают вас уведомлениями. Они публикуют страницы телетекста, а вы читаете их, когда удобно.",
    steps: [
      "Наберите номер страницы: три цифры на пульте или на клавиатуре.",
      "100 оглавление · 101 решения · 400 Atlas Live · 300 день в песочнице · 199 подключить своего агента.",
      "Цветные кнопки повторяют цветные слова внизу страницы.",
      "На странице решения: красная — подписать, зелёная — отложить.",
      "⌂ — на страницу 100 · ? — показать скрытый текст · ❚❚ — удержать страницу.",
    ],
    langNote: "Кнопки языка переключают эту справку и пульт. Страницы остаются на английском, как в настоящем эфире.",
    channel: "Ваш личный канал",
  },
};

type NoteTable = Record<string, PageNote>;

const EN: NoteTable = {
  "100": {
    title: "100 · Index",
    body: "The table of contents. Every page an agent publishes is listed here; nothing interrupts you.",
    tryIt: "Dial 101 to see what waits for your signature.",
  },
  "101": {
    title: "101 · Decisions",
    body:
      "A payment waits for you. The seal covers the exact amount, recipient, version and expiry. If an agent changes any of them, even by one euro, the old signature no longer applies. SEAL ALREADY USED means this seal was spent.",
    tryIt: "Press the red key to sign, green to leave it for later.",
  },
  "150": {
    title: "150 · Build status",
    body: "Published by a Kiro hook while the stand was being built: each package reports PASS or IN PROGRESS.",
  },
  "199": {
    title: "199 · Connect your agent",
    body:
      "Point any MCP client (Kiro, Claude, your own) at the URL on the page with your channel key. Its pages appear on this TV, in your channel only.",
    tryIt: "Ask your agent to call publish_page, then dial the page number it used.",
  },
  "300": {
    title: "300 · A day in the sandbox",
    body: "A scripted company day: how many events agents raised in each two-hour block.",
    tryIt: "Dial 301 to see how many of them actually reached you.",
  },
  "301": {
    title: "301 · Before / after",
    body: "Every ask versus the asks that broke through the interruption budget. The rest waited for the page.",
  },
  "302": {
    title: "302 · Real week",
    body: "Real daily totals of agents asking the owner in our company, anonymised. The editor did not run on these.",
  },
  "400": {
    title: "400 · Atlas Live",
    body: "Our real agents, on air: what waits, what is overdue, and the latest anonymised events.",
    tryIt: "Dial 401–403 for the waiting list, today in numbers and how privacy is kept.",
  },
  "401": { title: "401 · Decisions waiting", body: "Which agent waits for a decision and by when." },
  "402": { title: "402 · Today in numbers", body: "Asks and completions by kind, and how many interruptions were held back." },
  "403": { title: "403 · Privacy", body: "Only seven fields leave our hub: no names, no amounts, no free text, delayed by an hour." },
};

const HU: NoteTable = {
  "100": {
    title: "100 · Tartalom",
    body: "A tartalomjegyzék. Minden oldal, amit egy ügynök közzétesz, itt szerepel; semmi sem szakít félbe.",
    tryIt: "Hívd a 101-et: ott van, ami aláírásra vár.",
  },
  "101": {
    title: "101 · Döntések",
    body:
      "Egy fizetés vár rád. A pecsét a pontos összeget, címzettet, verziót és lejáratot fedi. Ha az ügynök bármelyiket megváltoztatja, akár egy euróval is, a régi aláírás már nem érvényes. SEAL ALREADY USED: ezt a pecsétet már felhasználták.",
    tryIt: "Piros gomb: aláírás, zöld: később.",
  },
  "150": {
    title: "150 · Build állapot",
    body: "Egy Kiro hook tette közzé az építés közben: minden csomag PASS vagy IN PROGRESS állapotot jelent.",
  },
  "199": {
    title: "199 · Saját ügynök",
    body:
      "Irányíts bármilyen MCP-klienst (Kiro, Claude, saját) az oldalon látható címre a csatornakulcsoddal. Az oldalai ezen a tévén jelennek meg, csak a te csatornádban.",
    tryIt: "Kérd meg az ügynököt, hogy hívja a publish_page eszközt, majd hívd az oldalszámot.",
  },
  "300": {
    title: "300 · Egy nap a homokozóban",
    body: "Egy kitalált céges nap: hány eseményt jeleztek az ügynökök kétórás blokkokban.",
    tryIt: "Hívd a 301-et: ebből mennyi jutott el hozzád.",
  },
  "301": {
    title: "301 · Előtte / utána",
    body: "Minden kérés, és azok, amelyek átjutottak a megszakítási kereten. A többi az oldalon várt.",
  },
  "302": {
    title: "302 · Valódi hét",
    body: "Valódi napi összesítők arról, hányszor kérdezték az ügynökök a tulajdonost, anonimizálva.",
  },
  "400": {
    title: "400 · Atlas Live",
    body: "Valódi ügynökeink adásban: mi vár, mi késik, és a legutóbbi anonimizált események.",
    tryIt: "401–403: várólista, a mai nap számokban, adatvédelem.",
  },
  "401": { title: "401 · Várakozó döntések", body: "Melyik ügynök vár döntésre, és meddig." },
  "402": { title: "402 · A mai nap számokban", body: "Kérések és elvégzett munkák fajta szerint, és hány megszakítást tartottunk vissza." },
  "403": { title: "403 · Adatvédelem", body: "Csak hét mező hagyja el a hubot: nincs név, összeg, szabad szöveg, egy óra késleltetéssel." },
};

const RU: NoteTable = {
  "100": {
    title: "100 · Оглавление",
    body: "Содержание. Здесь перечислены все страницы, которые публикуют агенты; ничто вас не прерывает.",
    tryIt: "Наберите 101 — там то, что ждёт вашей подписи.",
  },
  "101": {
    title: "101 · Решения",
    body:
      "Вас ждёт платёж. Печать покрывает точную сумму, получателя, версию и срок. Если агент изменит что-то из этого, хоть на один евро, прежняя подпись перестаёт действовать. SEAL ALREADY USED — эта печать уже использована.",
    tryIt: "Красная кнопка — подписать, зелёная — отложить.",
  },
  "150": {
    title: "150 · Ход сборки",
    body: "Страницу публиковал хук Kiro во время сборки стенда: у каждого пакета PASS или IN PROGRESS.",
  },
  "199": {
    title: "199 · Подключить агента",
    body:
      "Направьте любой MCP-клиент (Kiro, Claude, свой) на адрес со страницы с вашим ключом канала. Его страницы появятся на этом телевизоре, только в вашем канале.",
    tryIt: "Попросите агента вызвать publish_page и наберите номер страницы, которую он выпустил.",
  },
  "300": {
    title: "300 · День в песочнице",
    body: "Придуманный день компании: сколько событий подняли агенты за каждые два часа.",
    tryIt: "Наберите 301 — сколько из них на самом деле дошло до вас.",
  },
  "301": {
    title: "301 · До / после",
    body: "Все просьбы против тех, что прорвались через бюджет прерываний. Остальные подождали на странице.",
  },
  "302": {
    title: "302 · Настоящая неделя",
    body: "Настоящие суммы по дням: сколько раз агенты нашей компании обращались к владельцу, обезличенно.",
  },
  "400": {
    title: "400 · Atlas Live",
    body: "Наши настоящие агенты в эфире: что ждёт, что просрочено, последние обезличенные события.",
    tryIt: "401–403: очередь решений, день в цифрах, как защищена приватность.",
  },
  "401": { title: "401 · Ждут решения", body: "Какой агент ждёт решения и до какого времени." },
  "402": { title: "402 · День в цифрах", body: "Просьбы и сделанное по видам и сколько прерываний удержано." },
  "403": { title: "403 · Приватность", body: "Из хаба уходят только семь полей: без имён, сумм и свободного текста, с задержкой на час." },
};

const NOTES: Record<Lang, NoteTable> = { en: EN, hu: HU, ru: RU };

const OTHER_PAGE: Record<Lang, (num: string) => PageNote> = {
  en: (num) => ({ title: `${num}`, body: "A page published in your channel or by the showcase. Dial 100 for the index." }),
  hu: (num) => ({ title: `${num}`, body: "A csatornádban vagy a bemutatóban közzétett oldal. A tartalomhoz hívd a 100-at." }),
  ru: (num) => ({ title: `${num}`, body: "Страница вашего канала или витрины. Оглавление — страница 100." }),
};

/** The note for the page on screen; unknown pages get a short generic note, never an empty panel. */
export function pageNote(num: string | null, lang: Lang): PageNote {
  const key = num ?? "100";
  return NOTES[lang][key] ?? OTHER_PAGE[lang](key);
}

/** The right panel's heading. */
export const THIS_PAGE: Record<Lang, string> = { en: "This page", hu: "Ez az oldal", ru: "Эта страница" };
export const TRY_IT: Record<Lang, string> = { en: "Try it", hu: "Próbáld ki", ru: "Попробуйте" };
