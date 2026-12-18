// Agentens "När" i den gemensamma "Hur ofta" (2026-12-09, ärende 62 etapp 3): every MissionSchedule translates to the shared
// rule and back unchanged, the shared engine's days agree with the agent's own engine (the calendar preview shows the real runs), the
// agents' variants (Första vardagen, Sista dagen, En gång, Flera klockslag) work in the engine, and a round never gets them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AGENT_SCHEDULE_OPTIONS, calendarSchedule, eventSchedule, missionToRule, ruleToMission } from "../lib/agents/schedule-rule";
import { missionScheduleSchema, scheduleRunsOn, type MissionSchedule } from "../lib/agents/model";
import {
  addDays, applyMonthMode, applySchedulePreset, formScheduleRuleSchema, monthModeOf, OPT_IN_PRESETS, roundDayLine, ruleClockText, scheduleOccurrences, scheduleRuleSentence, scheduleRuleText,
  type FormScheduleRule,
} from "../lib/workflow/form-schedule";

const TODAY = "2026-12-09"; // a Wednesday
const SCHEDULES: MissionSchedule[] = [
  { kind: "weekly", weekdays: [1], time: "07:00" },
  { kind: "weekly", weekdays: [1, 4], time: "08:30", times: ["15:00"] },
  { kind: "weekly", weekdays: [1, 2, 3, 4, 5, 6, 7], time: "06:00" },
  { kind: "weekly", weekdays: [1, 2, 3, 4, 5], time: "07:00" },
  { kind: "biweekly", weekdays: [2, 5], time: "09:00", from: "2026-12-07" },
  { kind: "daily", time: "07:00", times: ["12:00", "16:30"] },
  { kind: "monthly_first_weekday", time: "06:30" },
  { kind: "monthly_first", weekday: 3, time: "10:00" },
  { kind: "monthly_last", time: "16:00" },
  { kind: "once", date: "2027-01-15", time: "11:00" },
];
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test("every mission schedule goes to the shared rule and back unchanged", () => {
  for (const schedule of SCHEDULES) {
    const rule = missionToRule(schedule, TODAY);
    assert.ok(formScheduleRuleSchema.safeParse(rule).success, `${schedule.kind}: a valid shared rule`);
    assert.deepEqual(plain(ruleToMission(rule, schedule)), plain(schedule), schedule.kind);
    assert.ok(missionScheduleSchema.safeParse(ruleToMission(rule, schedule)).success, `${schedule.kind}: a valid mission schedule`);
  }
});

test("the shared engine's days are the agent's own run days (the calendar preview shows the real runs)", () => {
  for (const schedule of SCHEDULES) {
    const rule = missionToRule(schedule, TODAY);
    const shared = new Set(scheduleOccurrences(rule, TODAY, addDays(TODAY, 400), 500));
    for (let offset = 0; offset <= 400; offset += 1) {
      const key = addDays(TODAY, offset);
      const date = new Date(`${key}T12:00:00Z`);
      const day = { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), weekday: (date.getUTCDay() + 6) % 7 };
      // Varannan vecka: the shared rule starts on `from`; the agent's first week may also hold a day before it, which is in the past here.
      assert.equal(shared.has(key), scheduleRunsOn(schedule, day), `${schedule.kind} on ${key}`);
    }
  }
});

test("the quick choices give the schedule they say", () => {
  const start = missionToRule({ kind: "weekly", weekdays: [1], time: "07:00" }, TODAY);
  assert.deepEqual(plain(ruleToMission(applySchedulePreset(start, "day"))), { kind: "weekly", weekdays: [1, 2, 3, 4, 5, 6, 7], time: "07:00" }, "Varje dag");
  assert.deepEqual(plain(ruleToMission(applySchedulePreset(start, "weekday"))), { kind: "daily", time: "07:00" }, "Varje vardag");
  assert.deepEqual(plain(ruleToMission(applySchedulePreset(start, "biweekly"))), { kind: "biweekly", weekdays: [1], time: "07:00", from: TODAY }, "Varannan vecka from today");
  assert.deepEqual(plain(ruleToMission(applySchedulePreset(start, "once"))), { kind: "once", date: TODAY, time: "07:00" }, "En gång");
  // Varje månad in the agent's way: the component chooses the first way offered (Första vardagen).
  const month = applyMonthMode(applySchedulePreset(start, "month"), AGENT_SCHEDULE_OPTIONS.monthModes[0]!, AGENT_SCHEDULE_OPTIONS.monthWeeks);
  assert.deepEqual(plain(ruleToMission(month)), { kind: "monthly_first_weekday", time: "07:00" });
  assert.deepEqual(plain(ruleToMission(applyMonthMode(month, "last_day"))), { kind: "monthly_last", time: "07:00" });
  assert.deepEqual(plain(ruleToMission(applyMonthMode(month, "weekday", [1]))), { kind: "monthly_first", weekday: 3, time: "07:00" }, "the first <the start date's weekday>, never another week");
  // A Varje vecka on Monday–Friday stays one when only the time changes; a new choice of the five days is Varje vardag.
  const workweek: MissionSchedule = { kind: "weekly", weekdays: [1, 2, 3, 4, 5], time: "07:00" };
  assert.equal(ruleToMission({ ...missionToRule(workweek, TODAY), time: "08:00" }, workweek).kind, "weekly");
  assert.equal(ruleToMission({ ...start, weekdays: [1, 2, 3, 4, 5] }, { kind: "weekly", weekdays: [1], time: "07:00" }).kind, "daily");
});

test("the klockslag: required, up to six a day, sorted and without doubles", () => {
  const previous: MissionSchedule = { kind: "weekly", weekdays: [1], time: "07:00" };
  const rule = missionToRule(previous, TODAY);
  assert.equal(ruleToMission({ ...rule, time: undefined }, previous).time, "07:00", "an emptied klockslag keeps the one before");
  const many = ruleToMission({ ...rule, times: ["15:00", "07:00", "09:00", "bad", "15:00", "10:00", "11:00", "12:00", "13:00"] }, previous);
  assert.deepEqual(many.times, ["09:00", "10:00", "11:00", "12:00", "13:00"], "five more at most (the earliest), the first never twice");
  assert.equal(ruleClockText({ time: "15:00", times: ["07:00", "09:00"] }), "kl. 07:00, 09:00 och 15:00");
  assert.equal(ruleClockText({ time: "07:00" }), "kl. 07:00");
  assert.equal(ruleClockText({}), "");
});

test("När något händer: the event keeps the klockslag, and leaving it goes back to the calendar chosen before", () => {
  const before: MissionSchedule = { kind: "monthly_last", time: "16:00" };
  const event = eventSchedule("deviation_created", before);
  assert.deepEqual(event, { kind: "event", event: "deviation_created", time: "16:00" });
  assert.deepEqual(calendarSchedule(event, before), before);
  assert.deepEqual(calendarSchedule(event, null), { kind: "weekly", weekdays: [1], time: "16:00" }, "nothing remembered: Mondays");
  assert.equal(missionToRule(event, TODAY).frequency, "WEEKLY", "the rule under an event is a calendar rule");
});

test("the engine's variants: Första vardagen, Sista dagen and Flera klockslag in words and days; rounds are untouched", () => {
  const base: FormScheduleRule = { frequency: "MONTHLY", interval: 1, weekdays: [], startDate: "2026-01-01", endDate: "", time: "07:00" };
  // Första vardagen: 1 Feb 2026 is a Sunday → Monday 2 Feb; 1 Aug 2026 a Saturday → Monday 3 Aug.
  const first = { ...base, monthDay: "first_weekday" as const };
  assert.deepEqual(scheduleOccurrences(first, "2026-01-01", "2026-08-31"), ["2026-01-01", "2026-02-02", "2026-03-02", "2026-04-01", "2026-05-01", "2026-06-01", "2026-07-01", "2026-08-03"]);
  assert.deepEqual(scheduleOccurrences({ ...base, monthDay: "last_day" }, "2026-01-01", "2026-04-30"), ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
  assert.equal(monthModeOf(first), "first_weekday");
  assert.equal(scheduleRuleSentence(first), "Första vardagen varje månad kl. 07:00, från 1 jan 2026, tills vidare");
  assert.equal(scheduleRuleText({ ...base, monthDay: "last_day" }), "Månadsvis sista dagen kl. 07:00");
  assert.equal(roundDayLine({ ...base, frequency: "DAILY", times: ["15:00"] }, "2026-01-05"), "mån 5 jan 2026 · kl. 07:00 och 15:00");
  // A round's schema does not know the variants: the server strips them, so no round can be saved with them.
  const parsed = formScheduleRuleSchema.parse({ ...first, times: ["15:00"] });
  assert.equal("monthDay" in parsed, false);
  assert.equal("times" in parsed, false);
  // The month quick choice leaves the agents' day only when the rule stops being monthly.
  assert.equal(applySchedulePreset(first, "month").monthDay, "first_weekday");
  assert.equal("monthDay" in applySchedulePreset(first, "week"), false);
  assert.deepEqual([...OPT_IN_PRESETS], ["once", "usage"], "En gång and Vid användning are never offered unless listed");
});
