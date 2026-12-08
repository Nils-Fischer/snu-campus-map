/* Opening status from the listed hours. The export writes each day as "Closed", "24 hours"
   or ranges such as "11:30–14:00, 17:00–18:30" (end before start means after midnight).
   Times are Seoul time. Public holidays are not known, so they count as normal days. */
import type { Place } from "./data";
import { MESSAGES } from "./i18n";
import type { Lang } from "./i18n";

export type DayKey = "wd" | "sa" | "su";
type Range = [start: number, end: number];
/** Ranges in minutes after midnight, or a whole-day value. `null` means text we cannot read. */
type Day = Range[] | "closed" | "24h" | null;

export function dayLabels(lang: Lang): Record<DayKey, string> {
  const t = MESSAGES[lang];
  return { wd: t.weekdays, sa: t.saturday, su: t.sunday };
}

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

/** The place's hours note in the language, without repeating the seat count. */
export function hoursNote(p: Place, lang: Lang): string | undefined {
  const note = (lang === "ko" ? (p.noteKo ?? p.hn) : undefined) ?? p.note ?? p.hn;
  const seats = /\s*(?:\bSeating for \d+\.?|좌석 \d+석\.?)/i;
  return (p.seats ? note?.replace(seats, "").trim() : note) || undefined;
}

/** A day's hours as ranges to show, with "Closed" and "24 hours" in the language. */
export function splitRanges(text: string, lang: Lang): string[] {
  const day = parseDay(text);
  if (day === "closed") return [MESSAGES[lang].closed];
  if (day === "24h") return [MESSAGES[lang].allDay];
  return Array.isArray(day) ? text.split(/,\s*/) : [text];
}

export type HoursRow = { label: string; ranges: string[]; today: boolean };

/** Group matching days (Every day, Weekends & holidays) into compact rows. */
export function hoursRows(
  hours: { wd?: string; sa?: string; su?: string },
  today: DayKey | undefined,
  lang: Lang,
): HoursRow[] {
  const { wd, sa, su } = hours;
  const t = MESSAGES[lang];
  const labels = dayLabels(lang);
  const row = (label: string, text: string, keys: DayKey[]): HoursRow => ({
    label,
    ranges: splitRanges(text, lang),
    today: Boolean(today && keys.includes(today)),
  });
  if (wd && wd === sa && sa === su) return [row(t.everyDay, wd, ["wd", "sa", "su"])];
  const rows: HoursRow[] = [];
  if (wd) rows.push(row(labels.wd, wd, ["wd"]));
  if (sa && sa === su) rows.push(row(t.weekends, sa, ["sa", "su"]));
  else {
    if (sa) rows.push(row(labels.sa, sa, ["sa"]));
    if (su) rows.push(row(labels.su, su, ["su"]));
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
export function openStatus(p: HoursLike, date: Date, lang: Lang): Status | null {
  if (!p.wd && !p.sa && !p.su) return null;
  const now = seoulNow(date);
  const vacation = inVacation(now.month, now.day);
  const today = dayHours(p, keyFor(now.dow), vacation);
  const before = dayHours(p, keyFor((now.dow + 6) % 7), vacation);
  const next = dayHours(p, keyFor((now.dow + 1) % 7), vacation);
  if (today === null || today === undefined) return null;
  const t = MESSAGES[lang];
  if (today === "24h") return { tone: "open", short: t.open, text: t.open24 };

  const open = (end: number): Status =>
    end - now.minutes <= 30
      ? { tone: "soon", short: t.closesSoon, text: t.closesSoonAt(fmt(end)) }
      : { tone: "open", short: t.open, text: t.openUntil(fmt(end)) };
  // Still open from a range that started yesterday and runs past midnight.
  if (Array.isArray(before))
    for (const [, end] of before)
      if (end > 1440 && now.minutes < end - 1440) return open(end - 1440);
  if (Array.isArray(today)) {
    for (const [start, end] of today)
      if (now.minutes >= start && now.minutes < end) return open(end);
    const later = today.find(([start]) => start > now.minutes);
    if (later) return { tone: "closed", short: t.closedNow, text: t.opensAt(fmt(later[0])) };
  }
  if (next === "24h") return { tone: "closed", short: t.closedNow, text: t.opensMidnight };
  if (Array.isArray(next) && next.length)
    return { tone: "closed", short: t.closedNow, text: t.opensTomorrow(fmt(next[0][0])) };
  return {
    tone: "closed",
    short: t.closedNow,
    text: today === "closed" ? t.closedToday : t.closedNow,
  };
}
