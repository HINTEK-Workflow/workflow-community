import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { schedulePresetOf, scheduleOccurrences, scheduleRuleSentence, upcomingOccurrences } from "../lib/workflow/form-schedule";
import { PLAN_LIST_HREF, planEditHref, planIntervalOf, planNewHref, planScheduleRule, planScheduleSentence, runHoursSentence, scheduleDayAfter, type CalendarUnit } from "../lib/maintenance/plan-model";

/**
 * Underhållsplanens Hur ofta (Enhetlighet, release B, 2026-12-07): the plan uses the rounds' scheduling – the same component
 * and the same engine – so its calendar interval must be exactly a rule of that engine, with the same days the plan counts.
 */
test("a plan's interval is a rule of the shared engine with the plan's own days (days, weeks, months, the 31st)", () => {
  const cases: { unit: CalendarUnit; every: number; startDate: string }[] = [
    { unit: "DAY", every: 10, startDate: "2026-12-07" }, { unit: "WEEK", every: 2, startDate: "2026-12-09" },
    { unit: "MONTH", every: 1, startDate: "2027-01-31" }, { unit: "MONTH", every: 6, startDate: "2026-08-31" }, { unit: "MONTH", every: 12, startDate: "2028-02-29" },
  ];
  for (const plan of cases) {
    const rule = planScheduleRule(plan);
    const shared = scheduleOccurrences(rule, plan.startDate, "2040-12-31", 8);
    const own: string[] = [plan.startDate];
    while (own.length < 8) own.push(scheduleDayAfter(plan, own.at(-1)!));
    assert.deepEqual(shared, own, `${plan.unit} ${plan.every} from ${plan.startDate}`);
    assert.deepEqual(planIntervalOf(rule), { unit: plan.unit, every: plan.every, startDate: plan.startDate, estimatedMinutes: null }, "and back again");
  }
});

test("the quick choices a plan offers read as its interval; the estimated time is Beräknad tid", () => {
  assert.equal(schedulePresetOf(planScheduleRule({ unit: "MONTH", every: 12, startDate: "2026-12-07" })), "year");
  assert.equal(schedulePresetOf(planScheduleRule({ unit: "WEEK", every: 2, startDate: "2026-12-07" })), "biweekly");
  assert.equal(schedulePresetOf(planScheduleRule({ unit: "MONTH", every: 6, startDate: "2026-12-07" })), "custom");
  assert.equal(schedulePresetOf(planScheduleRule({ unit: "DAY", every: 730, startDate: "2026-12-07" })), "custom", "a long interval stays as it is");
  const timed = planScheduleRule({ unit: "MONTH", every: 6, startDate: "2026-12-07", estimatedMinutes: 90 });
  assert.equal(timed.durationMinutes, 90);
  assert.equal(planScheduleRule({ unit: "MONTH", every: 6, startDate: "2026-12-07", estimatedMinutes: 0 }).durationMinutes, undefined, "0 min is no estimate");
  assert.equal(planIntervalOf(timed).estimatedMinutes, 90);
  // Drifttimmar is the plan's own way: the rule only carries the start date (no calendar is shown for it).
  assert.equal(planScheduleRule({ unit: "RUN_HOURS", every: 500, startDate: "2026-12-07" }).startDate, "2026-12-07");
});

test("the plan's sentence says the rhythm and how the next day counts; drifttimmar in words", () => {
  const rule = planScheduleRule({ unit: "MONTH", every: 6, startDate: "2026-12-07" });
  assert.equal(planScheduleSentence(scheduleRuleSentence(rule), "FROM_DONE"), "Den 7:e var 6:e månad från 7 dec 2026, tills vidare. Nästa räknas från när arbetet gjordes.");
  assert.match(planScheduleSentence(scheduleRuleSentence(rule), "FIXED"), /Dagarna ligger fast\.$/);
  assert.equal(upcomingOccurrences(rule, "2026-12-07", 2).join(), "2026-12-07,2027-06-07");
  assert.match(runHoursSentence(500, 1200), /^Var 500:e drifttimme, första vid 1\s200 h\. Nästa räknas från drifttimmarna när arbetet gjordes\.$/);
  assert.match(runHoursSentence(null, null), /Ange hur många drifttimmar/);
});

test("Ny underhållsplan and Redigera underhållsplan are a page with the plan's id in the address, not a popup", () => {
  assert.equal(planEditHref("p 1"), "/?view=rounds&tab=plans&planId=p%201&edit=1");
  assert.equal(planNewHref("part-1"), "/?view=rounds&tab=plans&new=1&planPart=part-1");
  assert.equal(planNewHref(), "/?view=rounds&tab=plans&new=1");
  assert.equal(PLAN_LIST_HREF, "/?view=rounds&tab=plans");
  const list = readFileSync("features/maintenance/plan-list.tsx", "utf8");
  assert.match(list, /<FormPage title=\{planId \? "Redigera underhållsplan" : "Ny underhållsplan"\}/);
  const page = readFileSync("features/maintenance/plan-page.tsx", "utf8");
  assert.match(page, /<ScheduleFields rule=\{rule\}/, "Hur ofta is the rounds' shared component");
  assert.doesNotMatch(page, /<Modal/);
  for (const kept of ["MachinePartSelect", "plan-first-hours", "INTERVAL_MODES", "plan-assignee", "plan-where", "PlanArticlesField", "maintenance-plan-paused", "plan-checklist", "plan-description"])
    assert.ok(page.includes(kept), `the plan keeps ${kept}`);
  const card = readFileSync("features/maintenance/maintenance-plans.tsx", "utf8");
  assert.doesNotMatch(card, /PlanDialog/);
  assert.match(card, /router\.push\(planEditHref\(marked\[0\]!\.id\)\)/);
  // The round's "Hur ofta" is the same component.
  assert.match(readFileSync("features/workflow/round-rule-fields.tsx", "utf8"), /<ScheduleFields /);
});
