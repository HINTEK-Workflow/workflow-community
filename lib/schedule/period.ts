import { addSwedishDays, startOfSwedishDay, startOfSwedishMonth } from "@/lib/swedish-time";

/**
 * Inlägg per period (Visa fler, 2026-12-06): the tree and the calendar read the posts of the period they show – a month in the tree,
 * the calendar's month or week – instead of every post. Pure, so the page and the server read the same period.
 */
export type PostPeriod = { from: Date; to: Date };
/** A period asked for is at most this long (a month grid with its edge weeks is 42 days). */
export const POST_PERIOD_MAX_DAYS = 62;

/** The Swedish month of a day: its first midnight to the next month's. */
export const monthPeriod = (anchor: Date): PostPeriod => ({ from: startOfSwedishMonth(anchor), to: startOfSwedishMonth(anchor, 1) });

/** The days a calendar shows: the first day's midnight to the midnight after the last. */
export function daysPeriod(days: readonly Date[]): PostPeriod {
  const first = days[0] ?? new Date();
  const last = days[days.length - 1] ?? first;
  return { from: startOfSwedishDay(first), to: addSwedishDays(startOfSwedishDay(last), 1) };
}

/** The address's period (`from`, `to`, ISO): when it is missing, wrong or too long, the current Swedish month. */
export function postPeriod(fromRaw: string | null, toRaw: string | null, now = new Date()): PostPeriod {
  const from = new Date(fromRaw ?? ""), to = new Date(toRaw ?? "");
  const valid = !Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime()) && from < to && to.getTime() - from.getTime() <= POST_PERIOD_MAX_DAYS * 86_400_000;
  return valid ? { from, to } : monthPeriod(now);
}

/** The period as the address's query. */
export const periodQuery = (period: PostPeriod) => new URLSearchParams({ from: period.from.toISOString(), to: period.to.toISOString() }).toString();
