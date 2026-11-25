/* Opening status from the listed hours. The export writes each day as "Closed", "24 hours"
   or ranges such as "11:30–14:00, 17:00–18:30" (end before start means after midnight).
   Times are Seoul time. Public holidays are not known, so they count as normal days. */
import type { Place } from "./data";

export type DayKey = "wd" | "sa" | "su";
type Range = [start: number, end: number];
/** Ranges in minutes after midnight, or a whole-day value. `null` means text we cannot read. */
type Day = Range[] | "closed" | "24h" | null;

export const DAY_LABEL: Record<DayKey, string> = {
  wd: "Weekdays",
  sa: "Saturday",
  su: "Sun & holidays",
};

function parseDay(text?: string): Day | undefined {
  if (!text) return undefined;
  const t = text.trim();
  if (/^closed$/i.test(t)) return "closed";
  if (/^(24 hours|open 24 hours)$/i.test(t)) return "24h";
  const ranges: Range[] = [];
  for (const part of t.split(/,\s*/)) {
    const m = /^(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})$/.exec(part);
    if (!m) return null;
    const start = Number(m[1]) * 60 + Number(m[2]);
    let end = Number(m[3]) * 60 + Number(m[4]);
    if (end <= start) end += 1440;
    ranges.push([start, end]);
  }
  return ranges;
}

/** The place's hours note, without repeating the seat count. */
export function hoursNote(p: Place): string | undefined {
  const note = p.note ?? p.hn;
  return (p.seats ? note?.replace(/\s*\bSeating for \d+\.?/i, "").trim() : note) || undefined;
}
export function splitRanges(text: string): string[] {
  return Array.isArray(parseDay(text)) ? text.split(/,\s*/) : [text];
}

export type HoursRow = { label: string; ranges: string[]; today: boolean };

/** Group matching days (Every day, Weekends & holidays) into compact rows. */
export function hoursRows(
  hours: { wd?: string; sa?: string; su?: string },
  today?: DayKey,
): HoursRow[] {
  const { wd, sa, su } = hours;
  const row = (label: string, text: string, keys: DayKey[]): HoursRow => ({
    label,
    ranges: splitRanges(text),
    today: Boolean(today && keys.includes(today)),
  });
  if (wd && wd === sa && sa === su) return [row("Every day", wd, ["wd", "sa", "su"])];
  const rows: HoursRow[] = [];
  if (wd) rows.push(row(DAY_LABEL.wd, wd, ["wd"]));
  if (sa && sa === su) rows.push(row("Weekends & holidays", sa, ["sa", "su"]));
  else {
    if (sa) rows.push(row(DAY_LABEL.sa, sa, ["sa"]));
    if (su) rows.push(row(DAY_LABEL.su, su, ["su"]));
  }
  return rows;
}

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Seoul",
  weekday: "short",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function seoulNow(date: Date) {
  const parts = Object.fromEntries(clock.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    dow: WEEKDAYS.indexOf(parts.weekday),
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
    month: Number(parts.month),
    day: Number(parts.day),
  };
}

const keyFor = (dow: number): DayKey => (dow === 0 ? "su" : dow === 6 ? "sa" : "wd");

/** SNU's vacations, roughly: from late June to August, and from late December to February. */
function inVacation(month: number, day: number) {
  return (
    month === 7 ||
    month === 8 ||
    month === 1 ||
    month === 2 ||
    (month === 6 && day >= 22) ||
    (month === 12 && day >= 22)
  );
}

/** Which listed row applies now: the day, and whether the vacation hours apply. */
export function currentRow(p: Place, date = new Date()): { key: DayKey; vacation: boolean } {
  const now = seoulNow(date);
  const key = keyFor(now.dow);
  return { key, vacation: inVacation(now.month, now.day) && Boolean(p.vac?.[key]) };
}

type HoursLike = Pick<Place, "wd" | "sa" | "su" | "vac">;

function dayHours(p: HoursLike, key: DayKey, vacation: boolean): Day | undefined {
  return parseDay(vacation && p.vac?.[key] ? p.vac[key] : p[key]);
}

const fmt = (m: number) => {
  const t = m >= 1440 && m % 1440 === 0 ? 1440 : m % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

export type Status = { tone: "open" | "soon" | "closed"; short: string; text: string };

/** Open or closed now, from the listed hours. Null when the place lists no readable hours. */
export function openStatus(p: HoursLike, date = new Date()): Status | null {
  if (!p.wd && !p.sa && !p.su) return null;
  const now = seoulNow(date);
  const vacation = inVacation(now.month, now.day);
  const today = dayHours(p, keyFor(now.dow), vacation);
  const before = dayHours(p, keyFor((now.dow + 6) % 7), vacation);
  const next = dayHours(p, keyFor((now.dow + 1) % 7), vacation);
  if (today === null || today === undefined) return null;
  if (today === "24h") return { tone: "open", short: "Open", text: "Open 24 hours" };

  const open = (end: number): Status =>
    end - now.minutes <= 30
      ? { tone: "soon", short: "Closes soon", text: `Closes soon, at ${fmt(end)}` }
      : { tone: "open", short: "Open", text: `Open until ${fmt(end)}` };
  // Still open from a range that started yesterday and runs past midnight.
  if (Array.isArray(before))
    for (const [, end] of before)
      if (end > 1440 && now.minutes < end - 1440) return open(end - 1440);
  if (Array.isArray(today)) {
    for (const [start, end] of today)
      if (now.minutes >= start && now.minutes < end) return open(end);
    const later = today.find(([start]) => start > now.minutes);
    if (later)
      return { tone: "closed", short: "Closed", text: `Closed, opens at ${fmt(later[0])}` };
  }
  if (next === "24h") return { tone: "closed", short: "Closed", text: "Closed, opens at midnight" };
  if (Array.isArray(next) && next.length)
    return {
      tone: "closed",
      short: "Closed",
      text: `Closed, opens tomorrow at ${fmt(next[0][0])}`,
    };
  return { tone: "closed", short: "Closed", text: today === "closed" ? "Closed today" : "Closed" };
}
