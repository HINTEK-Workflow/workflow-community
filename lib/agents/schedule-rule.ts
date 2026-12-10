import { ROUND_TIME_PATTERN, ruleWeekdays, type FormScheduleRule, type MonthMode, type MonthWeek, type SchedulePreset } from "@/lib/workflow/form-schedule";
import type { AgentEventKey, MissionSchedule } from "./model";

/**
 * Agentens "När" i den gemensamma "Hur ofta" (2026-12-09, ärende 62 etapp 3; utredningen 4-agenter-och-chatt.md, bilaga B):
 * an agent's schedule is still stored as its own MissionSchedule (lib/agents/model.ts) and run by its own engine (nextMissionRun),
 * unchanged – no migration. These pure functions only translate between it and the shared rule (FormScheduleRule) that Driftronders
 * "Hur ofta" shows and edits, in both directions:
 *
 * | MissionSchedule        | the shared rule                                        |
 * |------------------------|--------------------------------------------------------|
 * | weekly (every day)     | Varje dag: DAILY, interval 1                           |
 * | weekly (days)          | Varje vecka: WEEKLY, interval 1, weekdays             |
 * | daily (Mon–Fri)        | Varje vardag: WEEKLY, interval 1, weekdays 1–5        |
 * | biweekly (days, from)  | Varannan vecka: WEEKLY, interval 2, startDate = from  |
 * | monthly_first_weekday  | Varje månad, Första vardagen: monthDay first_weekday  |
 * | monthly_first (day)    | Varje månad, En veckodag: monthWeek 1, monthWeekday   |
 * | monthly_last           | Varje månad, Sista dagen: monthDay last_day           |
 * | once (date)            | En gång: DAILY, count 1, startDate = date             |
 * | event                  | När något händer: the component's extra way           |
 * | times                  | Flera klockslag: `times`                               |
 *
 * The agents' choices are named, opt-in variants of the shared component (AGENT_SCHEDULE_OPTIONS); rounds never get them.
 */

/** The quick choices an agent offers, in the shared order (no Eget or Varje år: an agent's schedule cannot hold them). */
export const AGENT_SCHEDULE_PRESETS: readonly SchedulePreset[] = ["day", "weekday", "week", "biweekly", "month", "once"];
/** Up to six klockslag a day: the first and five more (model.ts `times`). */
export const AGENT_TIMES_MAX = 6;
/**
 * The variants of the shared "Hur ofta" an agent uses (features/workflow/schedule-fields.tsx ScheduleFieldsConfig): no Slut, count,
 * Beräknad tid or "Någon dag under veckan"; Varje månad on Första vardagen, Sista dagen or the first <veckodag>; a required klockslag
 * with up to six a day; Från only as Varannan vecka's first week and En gång's day.
 */
export const AGENT_SCHEDULE_OPTIONS = {
  presets: AGENT_SCHEDULE_PRESETS,
  anyDay: false,
  monthModes: ["first_weekday", "last_day", "weekday"] as readonly MonthMode[],
  monthWeeks: [1] as readonly MonthWeek[],
  times: { max: AGENT_TIMES_MAX },
  end: false,
  count: false,
  duration: false as const,
  startFor: ["biweekly", "once"] as readonly SchedulePreset[],
  startLabel: (preset: SchedulePreset) => preset === "once" ? "Datum" : "Första veckan",
  testId: "agents-schedule",
  noun: "körning",
};

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];
const WORKDAYS = [1, 2, 3, 4, 5];
const sameDays = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((day, index) => day === b[index]);
const sortedDays = (days: readonly number[]) => [...new Set(days)].sort((a, b) => a - b);

/** The calendar schedule an event schedule goes back to, at its klockslag: Mondays. */
const calendarOf = (schedule: MissionSchedule): Exclude<MissionSchedule, { kind: "event" }> =>
  schedule.kind === "event" ? { kind: "weekly", weekdays: [1], time: schedule.time } : schedule;

/**
 * The shared rule of a mission's schedule, for "Hur ofta". `today` (Swedish "YYYY-MM-DD") is the rule's start date where the mission
 * has none of its own (only Varannan vecka and En gång have one). An event schedule gives the calendar rule it would go back to.
 */
export function missionToRule(schedule: MissionSchedule, today: string): FormScheduleRule {
  const calendar = calendarOf(schedule);
  const base: FormScheduleRule = { frequency: "WEEKLY", interval: 1, weekdays: [], startDate: today, endDate: "", time: calendar.time, ...(calendar.times?.length ? { times: [...calendar.times] } : {}) };
  switch (calendar.kind) {
    case "weekly": {
      const days = sortedDays(calendar.weekdays);
      return sameDays(days, ALL_DAYS) ? { ...base, frequency: "DAILY" } : { ...base, weekdays: days };
    }
    case "daily": return { ...base, weekdays: [...WORKDAYS] };
    case "biweekly": return { ...base, interval: 2, weekdays: sortedDays(calendar.weekdays), startDate: calendar.from };
    case "monthly_first_weekday": return { ...base, frequency: "MONTHLY", monthDay: "first_weekday" };
    case "monthly_last": return { ...base, frequency: "MONTHLY", monthDay: "last_day" };
    case "monthly_first": return { ...base, frequency: "MONTHLY", monthWeek: 1, monthWeekday: calendar.weekday };
    case "once": return { ...base, frequency: "DAILY", startDate: calendar.date, count: 1 };
  }
}

/**
 * A mission's schedule from the shared rule. `previous` is the schedule before the change: its klockslag stays when the rule has
 * none (the field emptied), and a Varje vecka on Monday–Friday stays such rather than turning into Varje vardag. A rule an agent
 * cannot hold (never offered: Eget, Varje år, den N:e) is read as the nearest it can.
 */
export function ruleToMission(rule: FormScheduleRule, previous?: MissionSchedule | null): Exclude<MissionSchedule, { kind: "event" }> {
  const time = rule.time && ROUND_TIME_PATTERN.test(rule.time) ? rule.time : previous?.time ?? "07:00";
  const more = [...new Set((rule.times ?? []).filter((item) => ROUND_TIME_PATTERN.test(item) && item !== time))].sort().slice(0, AGENT_TIMES_MAX - 1);
  const clock = { time, ...(more.length ? { times: more } : {}) };
  if (rule.count === 1) return { kind: "once", date: rule.startDate, ...clock };
  if (rule.frequency === "DAILY") return { kind: "weekly", weekdays: [...ALL_DAYS], ...clock };
  if (rule.frequency === "WEEKLY") {
    const days = ruleWeekdays(rule);
    if (rule.interval === 2) return { kind: "biweekly", weekdays: days, from: rule.startDate, ...clock };
    const keptWeekly = previous?.kind === "weekly" && sameDays(sortedDays(previous.weekdays), days);
    return sameDays(days, WORKDAYS) && !keptWeekly ? { kind: "daily", ...clock } : { kind: "weekly", weekdays: days, ...clock };
  }
  if (rule.monthDay === "last_day") return { kind: "monthly_last", ...clock };
  if (rule.monthDay !== "first_weekday" && rule.monthWeekday !== undefined) return { kind: "monthly_first", weekday: rule.monthWeekday, ...clock };
  return { kind: "monthly_first_weekday", ...clock };
}

/** "När något händer": the event schedule, keeping the klockslag of the schedule it was made from. */
export function eventSchedule(event: AgentEventKey, previous?: MissionSchedule | null): MissionSchedule {
  return { kind: "event", event, time: previous?.time ?? "07:00" };
}

/** The calendar schedule to go back to when "När något händer" is left: the one chosen before it, else Mondays at its klockslag. */
export const calendarSchedule = (schedule: MissionSchedule, remembered?: MissionSchedule | null) => remembered && remembered.kind !== "event" ? remembered : calendarOf(schedule);
