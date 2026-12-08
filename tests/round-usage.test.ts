import assert from "node:assert/strict";
import test from "node:test";
import {
  addDays, applySchedulePreset, formScheduleRuleSchema, protocolFailed, roundNotifications, roundStartableOn, scheduleOccurrences, scheduleOverview, schedulePresetOf, scheduleRuleSentence, scheduleRuleText,
  scheduleViews, taskRound, usageDayOpen, usageState, usageStatus, usageValidityText, type FormSchedule, type FormScheduleRule, type RoundOrderRef, type ScheduleRound,
} from "../lib/workflow/form-schedule";
import { lateOccurrencesInPeriod, machineCheckOf, roundOrderSummary, roundStartAction, startedRoundPeriod, usageNewCheckHref } from "../lib/workflow/round-work-orders";
import { planningRounds } from "../lib/workflow/planning-rounds";
import { roundScanOutcome, scanStartQuestion, ROUND_SCAN_USAGE_CLOSED, type ScanRound } from "../lib/workflow/place-scan";
import { swedishDayKey } from "../lib/swedish-time";

/**
 * Vid användning (release B, 2026-12-07): a usage-driven control – e.g. the daily check of a truck that is only used some
 * days. No planned occurrences, so nothing is missed, late or reminded about; the control's own state instead (godkänd i dag,
 * underkänd, saknas), several checks a day, and the day boundary in Swedish time.
 */
const TODAY = "2026-12-07";
const usageRule = (extra: Partial<FormScheduleRule> = {}): FormScheduleRule =>
  formScheduleRuleSchema.parse({ frequency: "DAILY", interval: 1, weekdays: [], startDate: "2026-11-20", endDate: "", usage: "PER_USE_DAY", ...extra });
/** A check (a round protocol) of the control: färdigställd at `at` (ISO), or going. */
const check = (taskId: string, occurrence: string, extra: Partial<ScheduleRound> = {}): ScheduleRound => ({ taskId, occurrence, status: "COMPLETED", openDeviations: 0, at: `${occurrence}T06:10:00.000Z`, failed: false, byName: "Elis", ...extra });
const holder: Omit<RoundOrderRef, "scheduleId"> = { id: "wo-1", status: "IN_PROGRESS", from: "2026-11-20", to: "2031-11-19" };
const schedule = (rule: FormScheduleRule, extra: Partial<FormSchedule> = {}): FormSchedule => ({ id: "s-truck", version: 1, title: "Daglig tillsyn – Truck 2", templateId: "hintek-truck-daglig", assignedToUserId: null, assignedToName: "", active: true, rule, reminders: { bell: true, email: true }, ...extra });

test("the rule: Vid användning is stored on the rule, has no count, and a calendar choice takes it away again", () => {
  const rule = usageRule();
  assert.equal(rule.usage, "PER_USE_DAY");
  assert.equal(formScheduleRuleSchema.safeParse({ ...rule, count: 5 }).success, false, "no Antal gånger for a control at use");
  assert.equal(formScheduleRuleSchema.safeParse({ ...rule, usage: "PER_SHIFT" }).success, false, "per arbetsskift is left out by decision");
  assert.equal(schedulePresetOf(rule), "usage");
  // A calendar choice drops the usage and keeps the start and end; Vid användning drops the count and the klockslag.
  const daily = applySchedulePreset(rule, "day");
  assert.equal(daily.usage, undefined);
  assert.equal(schedulePresetOf(daily), "day");
  const back = applySchedulePreset({ ...daily, count: 10, time: "07:00" }, "usage");
  assert.deepEqual([back.usage, back.count, back.time], ["PER_USE_DAY", undefined, undefined]);
  assert.equal(applySchedulePreset({ ...rule, usage: "BEFORE_EACH_USE" }, "usage").usage, "BEFORE_EACH_USE", "the chosen detail stays");
});

test("the rule in words: the sentence says the detail and the validity, never a calendar day", () => {
  assert.equal(scheduleRuleSentence(usageRule({ durationMinutes: 10 })), "En gång per användningsdag, ca 10 min, från 20 nov 2026, tills vidare");
  assert.equal(scheduleRuleSentence(usageRule({ usage: "BEFORE_EACH_USE", endDate: "2027-06-30" })), "Före varje användning från 20 nov 2026 till 30 juni 2027");
  assert.equal(scheduleRuleText(usageRule()), "Vid användning, en gång per användningsdag");
});

test("no planned occurrences: the control is there every day of its validity instead", () => {
  const rule = usageRule({ endDate: "2026-12-31" });
  assert.deepEqual(scheduleOccurrences(rule, "2026-11-01", "2027-02-01"), []);
  assert.equal(roundStartableOn(rule, TODAY), true);
  assert.equal(roundStartableOn(rule, "2026-11-19"), false, "before Från");
  assert.equal(roundStartableOn(rule, "2027-01-01"), false, "after the end");
  assert.equal(usageDayOpen({ ...rule, usage: undefined }, TODAY), false, "never for a calendar rule");
});

test("a truck that stands unused for two weeks: nothing missed, late, reminded about or planned – and no claim it was used", () => {
  const rule = usageRule();
  const today = "2026-12-21";
  const overview = scheduleOverview(rule, [check("t-1", "2026-12-07")], today, {}, [holder]);
  assert.deepEqual([overview.missed, overview.notDone, overview.current, overview.today, overview.next, overview.history.length, overview.upcoming.length], [0, 0, null, null, null, 0, 0]);
  assert.equal(overview.usage?.validity, "missing", "saknas – not underkänd and not försenad");
  assert.equal(usageStatus(overview.usage!).tone, "neutral");
  assert.doesNotMatch(usageValidityText(overview.usage!), /använd(es|ts)\b|missad|försenad/i);
  // The bell, the planning and the round's work order say nothing either.
  const views = scheduleViews([schedule(rule)], [], today, [{ ...holder, scheduleId: "s-truck" }]);
  assert.deepEqual(roundNotifications(views, { id: "u1", admin: true }, today), []);
  assert.deepEqual(planningRounds([schedule(rule)], [], { from: "2026-12-07", to: today }, today).rounds, []);
  assert.deepEqual(lateOccurrencesInPeriod(rule, { from: "2026-11-20", to: "2031-11-19" }, new Set(), today), []);
  const summary = roundOrderSummary({ id: "wo-1", status: "IN_PROGRESS", roundScheduleId: "s-truck", plannedStartDate: "2026-11-20", dueDate: "2031-11-19" }, schedule(rule), new Set(["2026-12-07"]), today);
  assert.deepEqual([summary?.occurrence, summary?.late.length, summary?.round?.usage], [today, 0, true], "the work order offers today's check; nothing is late");
  // And the check can be started when the truck is used again.
  assert.equal(roundStartAction({ ...schedule(rule), overview })?.label, "Starta kontroll");
});

test("several checks the same day: each its own protocol; the latest decides; underkänd is not saknas", () => {
  const rule = usageRule();
  const passed = usageState(rule, [check("a", TODAY, { at: `${TODAY}T05:00:00.000Z` }), check("b", TODAY, { at: `${TODAY}T09:00:00.000Z` })], TODAY, { orders: [holder] })!;
  assert.deepEqual([passed.validity, passed.doneToday, passed.latest?.taskId], ["valid", 2, "b"]);
  assert.match(usageValidityText(passed), /^Godkänd i dag kl\. 10:00\. Gäller resten av dagen\.$/);
  const failed = usageState(rule, [check("a", TODAY, { at: `${TODAY}T05:00:00.000Z` }), check("b", TODAY, { at: `${TODAY}T09:00:00.000Z`, failed: true })], TODAY)!;
  assert.equal(failed.validity, "failed");
  assert.deepEqual(usageStatus(failed), { label: "Underkänd", tone: "danger" });
  const fixed = usageState(rule, [check("b", TODAY, { at: `${TODAY}T09:00:00.000Z`, failed: true }), check("c", TODAY, { at: `${TODAY}T11:00:00.000Z` })], TODAY)!;
  assert.equal(fixed.validity, "valid", "a new passed check after the brist was fixed");
  // A check going today is offered to continue, and another can still be started (two drivers at once).
  const going = { ...schedule(rule), overview: scheduleOverview(rule, [check("d", TODAY, { status: "IN_PROGRESS", at: null })], TODAY, {}, [holder]) };
  assert.deepEqual(going.overview.started, [{ date: TODAY, taskId: "d" }]);
  assert.equal(roundStartAction(going)?.kind, "continue");
  const fresh = new URL(usageNewCheckHref(going)!, "http://x");
  assert.deepEqual([fresh.searchParams.get("occurrence"), fresh.searchParams.get("workOrderId"), fresh.searchParams.get("taskId")], [TODAY, "wo-1", null], "Ny kontroll starts a new protocol in the same work order");
  // Utgår never counts.
  assert.equal(usageState(rule, [check("e", TODAY, { status: "CANCELLED" })], TODAY)!.validity, "missing");
});

test("the day boundary is Swedish: a check färdigställd at 23:59 holds that day only; one at 00:00 the next (winter and summer time)", () => {
  const rule = usageRule();
  const late = [check("x", "2026-12-07", { at: "2026-12-07T22:59:00.000Z" })];
  assert.equal(usageState(rule, late, "2026-12-07")!.validity, "valid");
  assert.equal(usageState(rule, late, "2026-12-08")!.validity, "missing", "a new day needs a new check");
  // Started before midnight, färdigställd after it: it counts for the day it was färdigställd.
  const overMidnight = [check("y", "2026-12-07", { at: "2026-12-07T23:00:00.000Z" })];
  assert.equal(swedishDayKey("2026-12-07T23:00:00.000Z"), "2026-12-08");
  assert.equal(usageState(rule, overMidnight, "2026-12-07")!.validity, "missing");
  assert.equal(usageState(rule, overMidnight, "2026-12-08")!.validity, "valid");
  // Summer time (UTC+2).
  const summer = usageRule({ startDate: "2026-06-01" });
  assert.equal(usageState(summer, [check("s", "2026-06-30", { at: "2026-06-30T21:59:00.000Z" })], "2026-06-30")!.validity, "valid");
  assert.equal(usageState(summer, [check("s", "2026-06-30", { at: "2026-06-30T22:00:00.000Z" })], "2026-06-30")!.validity, "missing");
});

test("Före varje användning: a check holds for that use only, so a new one can always be started; a failed one stays underkänd", () => {
  const rule = usageRule({ usage: "BEFORE_EACH_USE" });
  assert.equal(usageState(rule, [], TODAY)!.validity, "missing");
  const used = usageState(rule, [check("a", "2026-12-01")], TODAY, { orders: [holder] })!;
  assert.equal(used.validity, "per_use");
  assert.match(usageValidityText(used), /gör en ny kontroll före nästa/);
  assert.equal(roundStartAction({ ...schedule(rule), overview: scheduleOverview(rule, [check("a", TODAY)], TODAY, {}, [holder]) })?.label, "Starta kontroll", "a passed check today still offers a new one");
  assert.equal(usageState(rule, [check("a", "2026-12-01", { failed: true })], TODAY)!.validity, "failed");
});

test("outside the validity or paused: nothing to start, and the words say why", () => {
  const rule = usageRule({ startDate: "2026-12-10", endDate: "2026-12-31" });
  const before = usageState(rule, [], TODAY)!;
  assert.deepEqual([before.open, before.validity, usageStatus(before).label], [false, "not_started", "Gäller från 10 dec 2026"]);
  assert.equal(usageState(rule, [], "2027-01-02")!.validity, "ended");
  assert.equal(roundStartAction({ ...schedule(rule), overview: scheduleOverview(rule, [], TODAY) }), null);
  const paused = usageRule();
  assert.equal(roundStartAction({ ...schedule(paused, { active: false }), overview: scheduleOverview(paused, [], TODAY, { active: false }) }), null);
  // Without a work order holding today: Local and the demo make it first; Cloud's Starta makes it itself (startRound).
  assert.equal(roundStartAction({ ...schedule(paused), overview: scheduleOverview(paused, [], TODAY) })?.kind, "create");
});

test("the work order made on Starta holds the control for its validity – never a work order per day or per check", () => {
  assert.deepEqual(startedRoundPeriod(usageRule({ endDate: "2027-03-31" }), TODAY), { from: TODAY, to: "2027-03-31" });
  assert.deepEqual(startedRoundPeriod(usageRule(), TODAY), { from: TODAY, to: "2031-12-06" }, "Tills vidare: the longest period a work order may have");
  const other: RoundOrderRef = { scheduleId: "s-truck", id: "wo-2", status: "PLANNED", from: "2027-01-01", to: "2027-12-31" };
  assert.deepEqual(startedRoundPeriod(usageRule(), TODAY, [other]), { from: TODAY, to: "2026-12-31" }, "never into another work order of the round");
  // A calendar round keeps its day (unchanged).
  assert.deepEqual(startedRoundPeriod({ frequency: "DAILY" }, TODAY), { from: TODAY, to: TODAY });
});

test("the round's QR label: today's check while valid; a check going is offered beside a new one; outside the validity it says so", () => {
  const round = (extra: Partial<ScanRound> = {}): ScanRound => ({ id: "s-truck", title: "Daglig tillsyn – Truck 2", templateId: "f", active: true, started: [], usage: { open: true, workOrderId: "wo-1" }, ...extra });
  const start = roundScanOutcome(round(), TODAY);
  assert.equal(start.kind, "start");
  if (start.kind === "start") {
    assert.equal(start.starts[0]!.usage, true);
    assert.equal(scanStartQuestion(start.starts[0]!), "Daglig tillsyn – Truck 2: kontrollera före användning. Starta kontrollen?");
    assert.equal(new URL(start.starts[0]!.href, "http://x").searchParams.get("workOrderId"), "wo-1");
  }
  const going = roundScanOutcome(round({ started: [{ date: TODAY, taskId: "t-1" }] }), TODAY);
  assert.equal(going.kind, "choose");
  if (going.kind === "choose") assert.equal(going.start?.date, TODAY, "Ny kontroll beside the one going");
  assert.deepEqual(roundScanOutcome(round({ usage: { open: false, workOrderId: null } }), TODAY), { kind: "blocked", notice: ROUND_SCAN_USAGE_CLOSED });
});

test("the machine's card shows the control's state and Starta kontroll", () => {
  const rule = usageRule();
  const [view] = scheduleViews([schedule(rule)], [], TODAY, [{ ...holder, scheduleId: "s-truck" }]);
  const card = machineCheckOf(view!);
  assert.deepEqual([card?.status.label, card?.action?.label, card?.newCheck], ["Ingen kontroll i dag", "Starta kontroll", null]);
  const calendar = scheduleViews([schedule(applySchedulePreset(rule, "day"))], [], TODAY)[0]!;
  assert.equal(machineCheckOf(calendar), null, "a calendar round is not a control at use");
});

test("a check fails on a brist left on the equipment or Ej godkänt; when and who are read only where asked for", () => {
  assert.equal(protocolFailed({}, "REJECTED"), true);
  assert.equal(protocolFailed({}, "APPROVED"), false);
  assert.equal(protocolFailed(null), false);
  const data = { details: { values: { round: { scheduleId: "s-truck", occurrence: TODAY } } } };
  const plain = taskRound({ id: "t", status: "COMPLETED", data });
  assert.equal("at" in (plain ?? {}), false, "a calendar round's views read nothing more than before");
  const timed = taskRound({ id: "t", status: "IN_PROGRESS", data, createdAt: new Date(`${TODAY}T06:00:00Z`), assignedToName: "Elis" });
  assert.deepEqual([timed?.at, timed?.byName], [`${TODAY}T06:00:00.000Z`, "Elis"]);
});

test("existing calendar rounds are unchanged: the same occurrences, missed days and reminders as before", () => {
  const daily = formScheduleRuleSchema.parse({ frequency: "DAILY", interval: 1, weekdays: [], startDate: "2026-11-30", endDate: "" });
  assert.equal(daily.usage, undefined);
  const overview = scheduleOverview(daily, [{ taskId: "p", status: "COMPLETED", occurrence: "2026-12-06" }], TODAY, { now: "08:00" });
  assert.equal(overview.usage, null);
  assert.equal(overview.missed, 6, "30 nov – 5 dec were missed, 6 dec done, today due");
  assert.equal(overview.today?.state, "due");
  assert.equal(scheduleOccurrences(daily, "2026-12-01", "2026-12-03").length, 3);
  const views = scheduleViews([schedule(daily)], [], TODAY);
  assert.equal(roundNotifications(views, { id: "u1", admin: true }, TODAY).length, 1);
  assert.equal(addDays(TODAY, 1), "2026-12-08");
});
