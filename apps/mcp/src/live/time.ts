/**
 * time.ts — Europe/Budapest wall-clock helpers, DST-safe, no dependencies.
 * "Today", "night" and every HH:MM on screen use this zone (live-show spec).
 */

const DAY_MS = 86_400_000;

const FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Budapest",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export interface LocalParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

export function budapestParts(ms: number): LocalParts {
  const parts = FORMAT.formatToParts(new Date(ms));
  const get = (type: Intl.DateTimeFormatPartTypes): number => {
    const part = parts.find((p) => p.type === type);
    if (!part) throw new Error(`Intl returned no '${type}' part`);
    return Number.parseInt(part.value, 10);
  };
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/** Budapest offset from UTC at instant `ms`, in ms (3 600 000 or 7 200 000). */
function offsetMs(ms: number): number {
  const p = budapestParts(ms);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** `HH:MM` in Budapest. */
export function formatHHMM(ms: number): string {
  const p = budapestParts(ms);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/** Hour of day 0–23 in Budapest. */
export function budapestHour(ms: number): number {
  return budapestParts(ms).hour;
}

/** Epoch ms of 00:00 Budapest on the day that contains `ms`. */
export function budapestDayStart(ms: number): number {
  const off = offsetMs(ms);
  const localMidnightAsUtc = Math.floor((ms + off) / DAY_MS) * DAY_MS;
  // The offset at midnight can differ from the offset now (DST switch days).
  const guess = localMidnightAsUtc - off;
  return localMidnightAsUtc - offsetMs(guess);
}

/** Night hours for Atlas's comment: 22:00 up to 07:00. */
export function isNight(ms: number): boolean {
  const h = budapestHour(ms);
  return h >= 22 || h < 7;
}
