import { addSwedishDays, formatSwedish, fromSwedishDateTimeInput, NONEXISTENT_TIME_ERROR, startOfSwedishDay, swedishDayKey, toSwedishDateTimeInput } from "@/lib/swedish-time";

/**
 * Återkommande och kö (2026-11-12), pure – shared by the dialog, the list, the server and the tests.
 *
 * - The company keeps one publishing rhythm for posts: weekdays and a clock time in Swedish time (default Monday, Wednesday and
 *   Friday at 08:00, as a series). It is a rhythm, never a repeated post: the same content is never published twice by itself.
 * - Schemalägg suggests the rhythm's next free time; Schemalägg i tur och ordning spreads chosen drafts over the next free times.
 * - A time is taken when another post is planned less than an hour from it, so two posts never share a slot.
 * - A time must be at least five minutes ahead (the job runs every five minutes); a time that does not exist the night summer
 *   time starts is left out.
 * - Varannan dag (2026-12-20): instead of weekdays a rhythm may be every N:th day (`everyDays`, 2–14), counted in Swedish
 *   calendar days from `startDay` (YYYY-MM-DD): a day is a rhythm day when it is on or after `startDay` and the number of days
 *   since is divisible by N. The weekdays are then not used (stored as all seven, so an older reader still finds a rhythm).
 */
export type Rhythm = {
  weekdays: number[]; time: string;
  /** Every N:th day (2–14); null or missing: the weekdays (2026-12-20). */
  everyDays?: number | null;
  /** The Swedish day (YYYY-MM-DD) the N days are counted from; null: the first day of the spread. */
  startDay?: string | null;
};
export const DEFAULT_RHYTHM: Rhythm = { weekdays: [0, 2, 4], time: "08:00" };
/** The weekdays' short names, 0 = Monday (the rhythm's day buttons). */
export const WEEKDAY_SHORT = ["Mån", "Tis", "Ons", "Tor", "Fre", "Lör", "Sön"] as const;
/** The quick clock times in the dialog; any other time can be typed. */
export const COMMON_TIMES = ["08:00", "12:00", "17:00"] as const;
/** Two posts closer than this count as the same slot. */
export const SLOT_GAP_MS = 60 * 60_000;
/** How far ahead a suggested time must be. */
export const SLOT_MIN_AHEAD_MS = 5 * 60_000;
/** How many drafts one press may queue. */
export const QUEUE_MAX = 30;
/** Var N:e dag: the shortest and the longest step (2026-12-20). */
export const EVERY_DAYS_MIN = 2;
export const EVERY_DAYS_MAX = 14;
const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
const HORIZON_DAYS = 380;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Whether the rhythm is every N:th day rather than weekdays. */
export const isEveryDays = (rhythm: Pick<Rhythm, "everyDays">) => rhythm.everyDays !== null && rhythm.everyDays !== undefined;

const utcOf = (day: string) => { const [year, month, date] = day.split("-").map(Number); return Date.UTC(year, month - 1, date); };
/** Whether `day` is a real calendar day written YYYY-MM-DD. */
export function isDayKey(day: unknown): day is string {
  if (typeof day !== "string" || !DAY.test(day)) return false;
  const parsed = new Date(utcOf(day));
  return parsed.toISOString().slice(0, 10) === day;
}
/** Calendar days from one day key to another – no clock, so summer time never counts. */
export const daysBetween = (from: string, to: string) => Math.round((utcOf(to) - utcOf(from)) / 86_400_000);
/** The day key `days` calendar days after `day`. */
export const dayPlus = (day: string, days: number) => new Date(utcOf(day) + days * 86_400_000).toISOString().slice(0, 10);

/** Why the rhythm cannot be used, or null. */
export function rhythmProblem(rhythm: Rhythm): string | null {
  if (isEveryDays(rhythm)) {
    const every = rhythm.everyDays;
    if (typeof every !== "number" || !Number.isInteger(every) || every < EVERY_DAYS_MIN || every > EVERY_DAYS_MAX) return `Välj ett antal dagar mellan ${EVERY_DAYS_MIN} och ${EVERY_DAYS_MAX}.`;
    if (!TIME.test(rhythm.time)) return "Välj ett klockslag.";
    if (rhythm.startDay !== null && rhythm.startDay !== undefined && !isDayKey(rhythm.startDay)) return "Välj en dag att börja.";
    return null;
  }
  if (!Array.isArray(rhythm.weekdays) || !rhythm.weekdays.length || rhythm.weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) return "Välj minst en veckodag.";
  if (!TIME.test(rhythm.time)) return "Välj ett klockslag.";
  return null;
}

/** The rhythm with each weekday once, in order; every N:th day keeps its step and start (and all seven weekdays). */
export const normalizeRhythm = (rhythm: Rhythm): Rhythm => (isEveryDays(rhythm)
  ? { weekdays: [...ALL_WEEKDAYS], time: rhythm.time, everyDays: rhythm.everyDays, startDay: rhythm.startDay ?? null }
  : { weekdays: [...new Set(rhythm.weekdays)].sort((left, right) => left - right), time: rhythm.time });

/** The rhythm of a row (a group, the company's rhythm, a view). */
export const rhythmFrom = (row: { weekdays: number[]; time: string; everyDays?: number | null; startDay?: string | null }): Rhythm =>
  normalizeRhythm({ weekdays: row.weekdays, time: row.time, everyDays: row.everyDays ?? null, startDay: row.startDay ?? null });

/** The rhythm's columns as they are stored: the step and the start always written (null for weekdays). */
export function rhythmColumns(rhythm: Rhythm) {
  const normalized = normalizeRhythm(rhythm);
  return { weekdays: normalized.weekdays, time: normalized.time, everyDays: normalized.everyDays ?? null, startDay: normalized.everyDays ? normalized.startDay ?? null : null };
}

/** Whether two rhythms are the same (the step and the start count only for every N:th day). */
export function sameRhythm(left: Rhythm, right: Rhythm): boolean {
  const one = rhythmColumns(left);
  const other = rhythmColumns(right);
  return one.time === other.time && one.everyDays === other.everyDays && one.startDay === other.startDay && one.weekdays.join() === other.weekdays.join();
}

const WEEKDAY_TEXT = ["mån", "tis", "ons", "tor", "fre", "lör", "sön"] as const;
const EVERY_TEXT: Record<number, string> = { 2: "varannan dag", 3: "var tredje dag", 4: "var fjärde dag", 5: "var femte dag", 6: "var sjätte dag", 7: "var sjunde dag" };
const MONTH_SHORT = ["jan", "feb", "mars", "apr", "maj", "juni", "juli", "aug", "sep", "okt", "nov", "dec"] as const;
/** "varannan dag", "var tredje dag" … "var 10:e dag". */
export const everyDaysText = (every: number) => EVERY_TEXT[every] ?? `var ${every}:e dag`;
/** "24 dec" (with the year when it is not this year's). */
export function shortDayText(day: string, now = new Date()) {
  const [year, month, date] = day.split("-").map(Number);
  return `${date} ${MONTH_SHORT[month - 1]}${String(year) === swedishDayKey(now).slice(0, 4) ? "" : ` ${year}`}`;
}

/** "mån, ons och fre kl. 08:00"; "varannan dag kl. 21:00", or "varannan dag från 24 dec kl. 21:00" while the start is ahead. */
export function rhythmText(rhythm: Rhythm, now = new Date()): string {
  if (isEveryDays(rhythm) && typeof rhythm.everyDays === "number") {
    const ahead = isDayKey(rhythm.startDay) && rhythm.startDay > swedishDayKey(now) ? ` från ${shortDayText(rhythm.startDay, now)}` : "";
    return `${everyDaysText(rhythm.everyDays)}${ahead} kl. ${rhythm.time}`;
  }
  const days = normalizeRhythm(rhythm).weekdays.map((day) => WEEKDAY_TEXT[day]);
  const list = days.length > 1 ? `${days.slice(0, -1).join(", ")} och ${days[days.length - 1]}` : days[0] ?? "";
  return `${list} kl. ${rhythm.time}`;
}

/**
 * The start of an every-N:th-day rhythm that has none (2026-12-20): a group's earlier start when it already was every N:th
 * day, else the chosen first day, else the group's first planned day when it is ahead, else today. A weekday rhythm has no start.
 */
export function withStartDay(rhythm: Rhythm, options: { previous?: Rhythm | null; fromDay?: string | null; firstPlanned?: Date | null; now?: Date } = {}): Rhythm {
  if (!isEveryDays(rhythm) || rhythm.startDay) return normalizeRhythm(rhythm);
  const today = swedishDayKey(options.now ?? new Date());
  const kept = options.previous && isEveryDays(options.previous) && isDayKey(options.previous.startDay) ? options.previous.startDay : null;
  const fromDay = isDayKey(options.fromDay) ? options.fromDay : null;
  const planned = options.firstPlanned ? swedishDayKey(options.firstPlanned) : null;
  return normalizeRhythm({ ...rhythm, startDay: kept ?? fromDay ?? (planned && planned >= today ? planned : null) ?? today });
}

/** The first day on or after `day` that an every-N:th-day rhythm publishes (its start when that is later); `day` for weekdays. */
export function nextRhythmDay(rhythm: Rhythm, day: string): string {
  if (!isEveryDays(rhythm) || typeof rhythm.everyDays !== "number" || !isDayKey(rhythm.startDay)) return day;
  if (day <= rhythm.startDay) return rhythm.startDay;
  const behind = daysBetween(rhythm.startDay, day) % rhythm.everyDays;
  return behind ? dayPlus(day, rhythm.everyDays - behind) : day;
}

/** Why a spread falls short: not enough times within a year. */
export const tooFewTimes = (rhythm: Rhythm) => `Det finns inte tillräckligt många tider inom ett år. ${isEveryDays(rhythm) ? "Välj färre dagar mellan publiceringarna." : "Välj fler veckodagar."}`;

/** Whether another planned post is less than an hour from `at`. */
export const isTaken = (at: Date, taken: readonly Date[]) => taken.some((other) => Math.abs(other.getTime() - at.getTime()) < SLOT_GAP_MS);

/** The day key (YYYY-MM-DD) of `days` days after today in Swedish time. */
const dayAfter = (now: Date, days: number) => swedishDayKey(addSwedishDays(startOfSwedishDay(now), days));
const weekdayOf = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;

/**
 * The rhythm's next free times, in order: from `fromDay` (or today), on the rhythm's days at its time, at least five minutes
 * ahead, never within an hour of a taken time, and never two in the same slot.
 */
export function rhythmSlots(rhythm: Rhythm, options: { count: number; taken?: readonly Date[]; now?: Date; fromDay?: string | null }): Date[] {
  if (rhythmProblem(rhythm) || options.count <= 0) return [];
  const now = options.now ?? new Date();
  const days = new Set(rhythm.weekdays);
  const taken = [...(options.taken ?? [])];
  const today = swedishDayKey(now);
  const start = options.fromDay && DAY.test(options.fromDay) && options.fromDay > today ? options.fromDay : today;
  // Var N:e dag (2026-12-20): counted in calendar days from the rhythm's start (the first day of the spread when it has none).
  const every = isEveryDays(rhythm) ? rhythm.everyDays as number : null;
  const anchor = isDayKey(rhythm.startDay) ? rhythm.startDay : start;
  const isRhythmDay = (day: string) => (every ? day >= anchor && daysBetween(anchor, day) % every === 0 : days.has(weekdayOf(day)));
  const slots: Date[] = [];
  for (let offset = 0; offset <= HORIZON_DAYS && slots.length < options.count; offset += 1) {
    const day = dayAfter(now, offset);
    if (day < start || !isRhythmDay(day)) continue;
    const at = fromSwedishDateTimeInput(`${day}T${rhythm.time}`);
    if (!at || at.getTime() < now.getTime() + SLOT_MIN_AHEAD_MS || isTaken(at, taken)) continue;
    slots.push(at);
    taken.push(at);
  }
  return slots;
}

/** The rhythm's next free time, or null. */
export const nextFreeSlot = (rhythm: Rhythm, taken: readonly Date[] = [], now = new Date()) => rhythmSlots(rhythm, { count: 1, taken, now })[0] ?? null;

/** The chosen drafts in their order, each at the next free time of the rhythm; a reason when there are none or too many. */
export function spreadQueue(postIds: readonly string[], rhythm: Rhythm, options: { taken?: readonly Date[]; now?: Date; fromDay?: string | null } = {}): { postId: string; at: Date }[] | { error: string } {
  if (!postIds.length) return { error: "Välj minst ett inlägg." };
  if (postIds.length > QUEUE_MAX) return { error: `Välj högst ${QUEUE_MAX} inlägg åt gången.` };
  if (new Set(postIds).size !== postIds.length) return { error: "Ett inlägg finns två gånger i listan." };
  const problem = rhythmProblem(rhythm);
  if (problem) return { error: problem };
  const slots = rhythmSlots(rhythm, { count: postIds.length, ...options });
  if (slots.length < postIds.length) return { error: tooFewTimes(rhythm) };
  return postIds.map((postId, index) => ({ postId, at: slots[index] }));
}

/**
 * The approval of a queue: the server spreads the drafts again, and the times must be exactly the ones the admin saw (another
 * post may have taken a slot since). The plan, or why nothing is scheduled.
 */
export function confirmQueue(items: readonly { postId: string; at: string }[], rhythm: Rhythm, options: { taken?: readonly Date[]; now?: Date; fromDay?: string | null } = {}): { postId: string; at: Date }[] | { error: string } {
  const plan = spreadQueue(items.map((item) => item.postId), rhythm, options);
  if ("error" in plan) return plan;
  if (plan.some((entry, index) => toSwedishDateTimeInput(entry.at) !== items[index].at)) return { error: "Tiderna har ändrats sedan listan visades. Titta på tiderna igen." };
  return plan;
}

/** Why a chosen day and time (YYYY-MM-DDTHH:MM, Swedish) cannot be used in the dialog, or null – the server's own rules (lib/schedule/model.ts). */
export function scheduleTimeProblem(value: string, now = new Date()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return "Välj dag och klockslag.";
  const at = fromSwedishDateTimeInput(value);
  if (!at) return NONEXISTENT_TIME_ERROR;
  if (at.getTime() < now.getTime() + 60_000) return "Tiden har redan passerat. Välj en senare tid.";
  if (at.getTime() > now.getTime() + 400 * 86_400_000) return "Välj en tid inom ett år.";
  return null;
}

/** Moves one entry a step up (-1) or down (+1); the list unchanged at its ends. */
export function moveInOrder<T>(list: readonly T[], index: number, step: -1 | 1): T[] {
  const target = index + step;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return [...list];
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

// ---------- words ----------

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const clock = (at: Date) => formatSwedish(at, { hour: "2-digit", minute: "2-digit" });

/** "onsdag 12 november" (and the year when it is not this year's). */
export function dayText(at: Date, now = new Date()) {
  const sameYear = swedishDayKey(at).slice(0, 4) === swedishDayKey(now).slice(0, 4);
  return formatSwedish(at, { weekday: "long", day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) });
}

/** "Idag", "Imorgon" or "Onsdag 19 november" – a day's heading in the list. */
export function dayHeading(at: Date, now = new Date()) {
  const day = swedishDayKey(at);
  if (day === dayAfter(now, 0)) return "I dag";
  if (day === dayAfter(now, 1)) return "I morgon";
  if (day === dayAfter(now, -1)) return "I går";
  return capital(dayText(at, now));
}

/** "Publiceras onsdag 12 november kl. 08:00" (idag/imorgon by name). */
export function scheduleSentence(at: Date, now = new Date()) {
  const heading = dayHeading(at, now);
  const day = heading === "I dag" || heading === "I morgon" ? `${heading.toLowerCase()}, ${dayText(at, now)}` : dayText(at, now);
  return `Publiceras ${day} kl. ${clock(at)}`;
}

/** The quick day choices: Idag, Imorgon and the next days by name ("Lör 15"). */
export function quickDays(now = new Date(), count = 7): { day: string; label: string }[] {
  return Array.from({ length: count }, (_, offset) => {
    const at = addSwedishDays(startOfSwedishDay(now), offset);
    const day = swedishDayKey(at);
    const label = offset === 0 ? "I dag" : offset === 1 ? "I morgon" : `${capital(WEEKDAY_TEXT[weekdayOf(day)])} ${Number(day.slice(8))}`;
    return { day, label };
  });
}

/** Groups items by their Swedish day, in the items' order. */
export function groupByDay<T>(items: readonly T[], at: (item: T) => Date | string): { day: string; at: Date; items: T[] }[] {
  const groups: { day: string; at: Date; items: T[] }[] = [];
  for (const item of items) {
    const when = new Date(at(item));
    const day = swedishDayKey(when);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(item);
    else groups.push({ day, at: when, items: [item] });
  }
  return groups;
}
