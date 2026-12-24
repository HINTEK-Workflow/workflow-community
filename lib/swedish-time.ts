// Product-wide calendar time: every calendar day, week, day boundary and displayed clock time is Swedish time
// (Europe/Stockholm) regardless of the browser's or server's time zone. Instants are still stored as absolute times.
export const SWEDISH_TIME_ZONE = "Europe/Stockholm";

type DateInput = Date | string | number;
export type SwedishParts = { year: number; month: number; day: number; hour: number; minute: number; second: number; /** 0 = Monday … 6 = Sunday */ weekday: number };

const weekdays: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
const partsFormatter = new Intl.DateTimeFormat("en-US", { timeZone: SWEDISH_TIME_ZONE, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", weekday: "short" });
const pad = (value: number) => String(value).padStart(2, "0");
const toDate = (value: DateInput) => value instanceof Date ? value : new Date(value);

export function swedishParts(value: DateInput): SwedishParts {
  const parts: Record<string, string> = {};
  for (const part of partsFormatter.formatToParts(toDate(value))) parts[part.type] = part.value;
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), hour: Number(parts.hour) % 24, minute: Number(parts.minute), second: Number(parts.second), weekday: weekdays[parts.weekday] ?? 0 };
}

// Difference between Swedish wall-clock time and UTC at an instant, in milliseconds.
function offsetAt(instant: number) {
  const whole = instant - (((instant % 1000) + 1000) % 1000);
  const parts = swedishParts(whole);
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - whole;
}

/** The instant of a Swedish wall-clock time. Overflowing days/months roll over like Date.UTC. */
export function swedishDate(year: number, month: number, day: number, hour = 0, minute = 0, second = 0) {
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  const first = wall - offsetAt(wall);
  return new Date(wall - offsetAt(first));
}

export const swedishDayKey = (value: DateInput) => { const parts = swedishParts(value); return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`; };
/** The Swedish wall-clock time of an instant, "HH:MM" (a round's klockslag is compared with it, 2026-10-28). */
export const swedishClock = (value: DateInput = new Date()) => { const parts = swedishParts(value); return `${pad(parts.hour)}:${pad(parts.minute)}`; };
export const isSameSwedishDay = (left: DateInput, right: DateInput) => swedishDayKey(left) === swedishDayKey(right);
export function startOfSwedishDay(value: DateInput) { const parts = swedishParts(value); return swedishDate(parts.year, parts.month, parts.day); }
/** Moves whole Swedish calendar days while keeping the Swedish clock time. */
export function addSwedishDays(value: DateInput, days: number) { const parts = swedishParts(value); return swedishDate(parts.year, parts.month, parts.day + days, parts.hour, parts.minute, parts.second); }
export function swedishMonday(value: DateInput) { const parts = swedishParts(value); return swedishDate(parts.year, parts.month, parts.day - parts.weekday); }
export function startOfSwedishMonth(value: DateInput, monthOffset = 0) { const parts = swedishParts(value); return swedishDate(parts.year, parts.month + monthOffset, 1); }
/** Whole Swedish calendar days from `from` to `to`. */
export function swedishDayDifference(from: DateInput, to: DateInput) {
  const left = swedishParts(from); const right = swedishParts(to);
  return Math.round((Date.UTC(right.year, right.month - 1, right.day) - Date.UTC(left.year, left.month - 1, left.day)) / 86_400_000);
}

/** Value for <input type="datetime-local"> showing Swedish time. */
export function toSwedishDateTimeInput(value: DateInput) { const parts = swedishParts(value); return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`; }
/** What the person is told when a clock time does not exist (02:00–02:59 the night summer time starts). */
export const NONEXISTENT_TIME_ERROR = "Klockslaget finns inte den natten: klockan ställs fram från 02:00 till 03:00. Välj en annan tid.";
/**
 * Parses a datetime-local value as Swedish time; returns null for an invalid value and for a clock time that never
 * happens – 02:00–02:59 the night the clock is put forward is refused, not moved an hour (2026-10-21).
 */
export function fromSwedishDateTimeInput(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match.map(Number);
  const result = swedishDate(year, month, day, hour, minute);
  if (!Number.isFinite(result.getTime())) return null;
  const shown = swedishParts(result);
  return shown.hour === hour && shown.minute === minute ? result : null;
}
/**
 * Reads a datetime-local field back without moving a saved time: while the field still shows the saved instant, that
 * instant is kept. In the repeated hour of the October night (02:00–02:59 twice) the same digits stand for two instants,
 * and an edit dialog saved without a change of time must not move it an hour (2026-10-21).
 */
export function fromSwedishDateTimeInputKeeping(value: string, saved: DateInput | null | undefined) {
  if (saved != null && saved !== "") {
    const kept = toDate(saved);
    if (Number.isFinite(kept.getTime()) && toSwedishDateTimeInput(kept) === value) return kept;
  }
  return fromSwedishDateTimeInput(value);
}
/** "summer" or "winter" when the instant lies in the hour the clock shows twice the night summer time ends; otherwise null. */
export function swedishRepeatedHour(value: DateInput): "summer" | "winter" | null {
  const instant = toDate(value).getTime();
  if (!Number.isFinite(instant)) return null;
  const shown = swedishParts(instant);
  const sameClock = (other: number) => { const parts = swedishParts(other); return parts.month === shown.month && parts.day === shown.day && parts.hour === shown.hour && parts.minute === shown.minute; };
  if (sameClock(instant + 3_600_000)) return "summer";
  if (sameClock(instant - 3_600_000)) return "winter";
  return null;
}
/** The last second (23:59:59) of a YYYY-MM-DD Swedish day, whatever the server's own zone is (ärende #27, 2026-12-04). */
export function endOfSwedishDateInput(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? swedishDate(Number(match[1]), Number(match[2]), Number(match[3]), 23, 59, 59) : null;
}
/** Parses a YYYY-MM-DD value as the start of that Swedish day. */
export function fromSwedishDateInput(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? swedishDate(Number(match[1]), Number(match[2]), Number(match[3])) : null;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
/** Formats in Swedish locale and Swedish time. */
export function formatSwedish(value: DateInput, options: Intl.DateTimeFormatOptions = { dateStyle: "short", timeStyle: "short" }) {
  const key = JSON.stringify(options);
  let formatter = formatters.get(key);
  if (!formatter) { formatter = new Intl.DateTimeFormat("sv-SE", { ...options, timeZone: SWEDISH_TIME_ZONE }); formatters.set(key, formatter); }
  return formatter.format(toDate(value));
}
export const formatSwedishDate = (value: DateInput, options: Intl.DateTimeFormatOptions = { dateStyle: "short" }) => formatSwedish(value, options);
export const formatSwedishTime = (value: DateInput, options: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" }) => formatSwedish(value, options);

/**
 * An instant as ISO text in Swedish wall-clock time with its offset ("2026-12-23T07:00+01:00"; the seconds only when they are not
 * zero). For a reader that must never convert from UTC itself – HINTEGO ai read "06:00Z" as six o'clock (2026-12-23). Null: no instant.
 */
export function toSwedishIso(value: DateInput) {
  const instant = toDate(value).getTime();
  if (!Number.isFinite(instant)) return null;
  const parts = swedishParts(instant);
  const minutes = Math.round(offsetAt(instant) / 60_000);
  const offset = `${minutes < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`;
  return `${String(parts.year).padStart(4, "0")}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}${parts.second ? `:${pad(parts.second)}` : ""}${offset}`;
}

/**
 * An ISO time as an instant. With Z or an offset it is the instant it says; WITHOUT a zone it is Swedish wall-clock time
 * ("2026-12-23T07:00" is seven in Sweden, summer and winter). Null: unreadable, or a clock time that never happens (02:00–02:59 the
 * night the clock is put forward).
 */
export function swedishInstant(value: string): Date | null {
  const text = value.trim();
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    const instant = new Date(text);
    return /^\d{4}-\d{2}-\d{2}T/.test(text) && Number.isFinite(instant.getTime()) ? instant : null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/.exec(text);
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match.slice(1).map((part) => Number(part ?? 0));
  const result = swedishDate(year!, month!, day!, hour!, minute!, second!);
  if (!Number.isFinite(result.getTime())) return null;
  const shown = swedishParts(result);
  return shown.day === day && shown.hour === hour && shown.minute === minute ? result : null;
}

export const SWEDISH_WEEKDAYS = ["måndag", "tisdag", "onsdag", "torsdag", "fredag", "lördag", "söndag"] as const;

/**
 * The day each weekday name means, counted from today in Swedish time (2026-12-23: "på onsdag" said on a Wednesday became
 * today). `coming`: the next such day strictly after today (1–7 days ahead) – "på onsdag", "till fredag". `past`: the latest such day
 * strictly before today – "i onsdags", "förra fredagen". Day keys, ÅÅÅÅ-MM-DD.
 */
export function swedishWeekdayDates(now: DateInput = new Date()) {
  const today = swedishParts(now).weekday;
  const coming: Record<string, string> = {};
  const past: Record<string, string> = {};
  SWEDISH_WEEKDAYS.forEach((name, weekday) => {
    coming[name] = swedishDayKey(addSwedishDays(now, ((weekday - today + 7) % 7) || 7));
    past[name] = swedishDayKey(addSwedishDays(now, -(((today - weekday + 7) % 7) || 7)));
  });
  return { coming, past };
}

/** A day (ÅÅÅÅ-MM-DD) with its weekday, as a person reads it: "ons 30 dec. 2026". The text itself when it is no day. */
export function swedishDayText(day: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return day;
  return formatSwedish(swedishDate(Number(match[1]), Number(match[2]), Number(match[3]), 12), { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}
/** An instant with its weekday and Swedish clock time: "ons 23 dec. 07:00". */
export const swedishDayTimeText = (value: DateInput) => formatSwedish(value, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
