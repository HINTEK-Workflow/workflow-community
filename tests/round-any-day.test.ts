import assert from "node:assert/strict";
import test from "node:test";
import {
  applySchedulePreset, formScheduleRuleSchema, lastLateDay, occurrenceLastDay, occurrenceLate, occurrenceOn, roundDayLine, roundNotifications, ruleAnyDay,
  scheduleOccurrences, scheduleOverview, schedulePresetOf, scheduleRuleSentence, scheduleRuleText, scheduleViews, weekStartOf, type FormSchedule, type FormScheduleRule,
} from "../lib/workflow/form-schedule";
import { planningRounds } from "../lib/workflow/planning-rounds";
import { lateOccurrencesInPeriod, roundOrderSummary } from "../lib/workflow/round-work-orders";
import { notDoneRefusal } from "../lib/workflow/round-outcome";

/**
 * Någon dag under veckan (2026-12-01, issue #12): a weekly round without a fixed weekday. The week's occurrence is
 * keyed by its first day (the Monday, or the start date in the first week), shows from then, is due on the Sunday and is late
 * only once the week has ended. 2026-11-30 is a Monday.
 */
const rule = (patch: Partial<FormScheduleRule> = {}): FormScheduleRule => formScheduleRuleSchema.parse({ frequency: "WEEKLY", interval: 1, weekdays: [], startDate: "2026-11-30", anyDay: true, ...patch });
const schedule = (patch: Partial<FormSchedule> = {}): FormSchedule => ({ id: "s1", version: 1, title: "Veckorond", templateId: "t1", assignedToUserId: null, assignedToName: "", active: true, rule: rule(), reminders: { bell: true, email: false }, ...patch });

test("any day: the rule keeps the choice, one occurrence per week keyed by its first day", () => {
  assert.equal(rule().anyDay, true, "the choice is stored in the rule's JSON");
  assert.equal(formScheduleRuleSchema.parse({ frequency: "WEEKLY", interval: 1, weekdays: [3], startDate: "2026-11-30" }).anyDay, undefined, "absent for every rule before");
  assert.ok(ruleAnyDay(rule()));
  assert.equal(ruleAnyDay({ frequency: "DAILY", anyDay: true }), false, "only a weekly rule");
  assert.deepEqual(scheduleOccurrences(rule(), "2026-11-30", "2026-12-27"), ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"]);
  assert.deepEqual(scheduleOccurrences(rule({ interval: 2 }), "2026-11-30", "2026-12-27"), ["2026-11-30", "2026-12-14"], "every other week");
  assert.deepEqual(scheduleOccurrences(rule({ startDate: "2026-12-02" }), "2026-11-30", "2026-12-13"), ["2026-12-02", "2026-12-07"], "the first week starts on the start date");
  assert.deepEqual(scheduleOccurrences(rule({ weekdays: [5] }), "2026-11-30", "2026-12-13"), ["2026-11-30", "2026-12-07"], "the weekdays are not used");
  assert.deepEqual(scheduleOccurrences(rule({ count: 2 }), "2026-11-30", "2027-01-31"), ["2026-11-30", "2026-12-07"], "Efter N gånger counts weeks");
  assert.equal(weekStartOf("2026-12-06"), "2026-11-30");
  assert.equal(occurrenceLastDay(rule(), "2026-11-30"), "2026-12-06", "due on the Sunday");
  assert.equal(occurrenceLastDay(rule({ anyDay: undefined }), "2026-11-30"), "2026-11-30", "a fixed day is its own last day");
});

test("any day: the day belongs to its week's occurrence, late only after the Sunday", () => {
  assert.equal(occurrenceOn(rule(), "2026-12-03"), "2026-11-30", "Thursday belongs to the week's occurrence");
  assert.equal(occurrenceOn(rule({ interval: 2 }), "2026-12-09"), null, "a week without a round");
  assert.equal(occurrenceOn(rule({ startDate: "2026-12-02" }), "2026-12-01"), null, "before the start date in the first week");
  assert.equal(occurrenceLate(rule(), "2026-11-30", "2026-12-06", "23:59"), false, "Sunday evening is still in time");
  assert.equal(occurrenceLate(rule({ time: "07:00" }), "2026-11-30", "2026-12-03", "09:00"), false, "a klockslag never makes the week late");
  assert.equal(occurrenceLate(rule(), "2026-11-30", "2026-12-07"), true, "late on the Monday after");
  assert.equal(lastLateDay(rule(), "2026-12-09"), "2026-12-06", "only the weeks that have ended");
  const fixed = formScheduleRuleSchema.parse({ frequency: "WEEKLY", interval: 1, weekdays: [1], startDate: "2026-11-30" });
  assert.equal(occurrenceLate(fixed, "2026-11-30", "2026-12-01"), true, "a fixed Monday is late on Tuesday, as before");
  assert.equal(lastLateDay(fixed, "2026-12-01"), "2026-11-30");
});

test("any day: the overview shows this week's occurrence as due all week, then missed", () => {
  const wednesday = scheduleOverview(rule(), [], "2026-12-02");
  assert.equal(wednesday.today?.date, "2026-11-30");
  assert.equal(wednesday.today?.state, "due", "due on Wednesday, not missed");
  assert.equal(wednesday.missed, 0);
  assert.equal(wednesday.current?.date, "2026-11-30", "Starta starts the week's occurrence");
  assert.equal(wednesday.next, "2026-12-07");
  assert.ok(!wednesday.history.some((item) => item.date === "2026-11-30"), "this week is not history");
  const done = scheduleOverview(rule(), [{ taskId: "p1", status: "COMPLETED", occurrence: "2026-11-30" }], "2026-12-04");
  assert.equal(done.today?.state, "done");
  assert.equal(done.current, null);
  const nextWeek = scheduleOverview(rule(), [], "2026-12-08");
  assert.equal(nextWeek.today?.date, "2026-12-07");
  assert.equal(nextWeek.history[0]?.date, "2026-11-30");
  assert.equal(nextWeek.history[0]?.state, "missed", "the past week without a protocol is missed");
  assert.equal(nextWeek.missed, 1);
});

test("any day: the bell is due soon during the week; a week that has ended counts as missed", () => {
  const user = { id: "u1", admin: true };
  const during = roundNotifications(scheduleViews([schedule()], [], "2026-12-04"), user, "2026-12-04");
  assert.equal(during[0]?.deadline, "DUE_SOON", "Friday: still the week's round");
  const after = roundNotifications(scheduleViews([schedule()], [], "2026-12-08"), user, "2026-12-08");
  assert.equal(after[0]?.deadline, "DUE_SOON", "the new week's occurrence is the current one");
  assert.equal(scheduleViews([schedule()], [], "2026-12-08")[0]!.overview.missed, 1, "the past week counts as missed");
});

test("any day: in words, in the planning and on the round's work order", () => {
  assert.equal(scheduleRuleText(rule()), "Veckovis någon dag");
  assert.equal(scheduleRuleText(rule({ interval: 2 })), "Var 2:a vecka någon dag");
  assert.equal(scheduleRuleSentence(rule()), "Någon dag varje vecka från 30 nov 2026, tills vidare");
  assert.equal(scheduleRuleSentence(rule({ interval: 2 })), "Någon dag varannan vecka från 30 nov 2026, tills vidare");
  assert.match(roundDayLine(rule(), "2026-12-02"), /^ons 2 dec 2026 · någon dag 30 nov–6 dec$/);
  assert.match(roundDayLine(rule({ interval: 2 }), "2026-12-09"), /ingen rond den veckan/);
  assert.equal(schedulePresetOf(rule()), "week", "a weekly quick choice");
  assert.equal(applySchedulePreset(rule(), "biweekly").anyDay, true, "Varannan vecka keeps the choice");
  assert.equal(applySchedulePreset(rule(), "weekday").anyDay, undefined, "Varje vardag is fixed days");
  assert.equal(applySchedulePreset(rule(), "month").anyDay, undefined);
  const planned = planningRounds([schedule()], [], { from: "2026-11-30", to: "2026-12-13" }, "2026-12-03");
  assert.deepEqual(planned.rounds.map((round) => [round.date, round.state]), [["2026-11-30", "due"], ["2026-12-07", "upcoming"]], "the week's round is due on Thursday in the planning");
  const late = lateOccurrencesInPeriod(rule(), { from: "2026-11-30", to: "2026-12-31" }, new Set(), "2026-12-09");
  assert.deepEqual(late, ["2026-11-30"], "only the week that has ended is late on the work order");
  const order = { id: "wo", status: "PLANNED", roundScheduleId: "s1", roundOccurrence: null, plannedStartDate: "2026-11-30", dueDate: "2026-12-31" };
  const summary = roundOrderSummary(order, schedule(), new Set(), "2026-12-03");
  assert.equal(summary?.occurrence, "2026-11-30", "Starta ronden on Thursday starts the week's occurrence");
  assert.deepEqual(summary?.late, []);
  assert.equal(notDoneRefusal({ rule: rule(), occurrence: "2026-11-30", today: "2026-12-03", protocolStatuses: [], active: false }), null, "Ej utfört can be marked during the week");
});
