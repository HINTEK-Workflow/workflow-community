import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { formScheduleRuleSchema, scheduleOverview, type FormSchedule } from "../lib/workflow/form-schedule";
import { ROUND_RUNNING_REASON, roundRunningReason, roundStartAction, startedRoundPeriod } from "../lib/workflow/round-work-orders";

/**
 * Ronden är arbetsordern (2026-12-01, issue #12): Starta rond in Cloud makes the occurrence's work order when none holds
 * the day, and the round's work order is not signed or färdigställd while its round protocol is going ("Ronden pågår").
 */
const text = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Ronden pågår: the work order waits for the round's protocol", () => {
  assert.equal(roundRunningReason([]), null, "no protocol yet");
  assert.equal(roundRunningReason([{ status: "IN_PROGRESS", occurrence: "2026-12-01" }]), ROUND_RUNNING_REASON, "a round protocol going");
  assert.equal(roundRunningReason([{ status: "PLANNED", occurrence: "2026-12-01" }]), ROUND_RUNNING_REASON, "a started protocol that is still planned");
  assert.equal(roundRunningReason([{ status: "COMPLETED", occurrence: "2026-12-01" }, { status: "CANCELLED", occurrence: "2026-12-02" }]), null, "done or utgått");
  assert.equal(roundRunningReason([{ status: "IN_PROGRESS" }, { status: "IN_PROGRESS", occurrence: null }]), null, "another task in the order is not the round");
  assert.match(ROUND_RUNNING_REASON, /^Ronden pågår\./);
});

test("Starta rond: the work order made for an occurrence never overlaps another of the round", () => {
  const weekly = { frequency: "WEEKLY" as const, anyDay: true };
  assert.deepEqual(startedRoundPeriod({ frequency: "DAILY" }, "2026-12-01"), { from: "2026-12-01", to: "2026-12-01" }, "a day's round: that day");
  assert.deepEqual(startedRoundPeriod(weekly, "2026-11-30"), { from: "2026-11-30", to: "2026-12-06" }, "Någon dag under veckan: the week to Sunday");
  const others = [{ scheduleId: "s1", id: "w2", status: "PLANNED", occurrence: null, from: "2026-12-03", to: "2026-12-31" }];
  assert.deepEqual(startedRoundPeriod(weekly, "2026-11-30", others), { from: "2026-11-30", to: "2026-12-02" }, "stops the day before the next work order");
  assert.deepEqual(startedRoundPeriod(weekly, "2026-11-30", [{ ...others[0], status: "CANCELLED" }]), { from: "2026-11-30", to: "2026-12-06" }, "a cancelled one is not in the way");
});

test("Starta rond: the occurrence without a work order is offered with its day", () => {
  const rule = formScheduleRuleSchema.parse({ frequency: "DAILY", interval: 1, weekdays: [], startDate: "2026-12-01" });
  const schedule: FormSchedule = { id: "s1", version: 1, title: "Kvällsrond", templateId: "t1", assignedToUserId: null, assignedToName: "", active: true, rule, reminders: { bell: true, email: false } };
  const action = roundStartAction({ ...schedule, overview: scheduleOverview(rule, [], "2026-12-01") });
  assert.equal(action?.kind, "create");
  assert.equal(action?.date, "2026-12-01", "the day Cloud's Starta rond makes the work order for");
});

test("Starta rond and Ronden pågår are wired in Cloud: the route, the server and the page", () => {
  const route = text("app/api/form-schedules/route.ts");
  assert.match(route, /action: z\.literal\("start_round"\)/);
  assert.match(route, /startRound\(ctx, input\.scheduleId, input\.occurrence\)/);
  const server = text("lib/kfid/rounds-server.ts");
  assert.match(server, /export async function startRound[\s\S]*?loadScheduleViews\(ctx, today/, "only a round the person may see");
  assert.match(server, /requireWorkflowPermission\(ctx, "work-order", "create"\)/, "making the work order needs the right to create work orders");
  assert.match(server, /roundScheduleId: round\.id/, "the work order holds the round");
  const tasks = text("app/api/workflow-tasks/route.ts");
  assert.match(tasks, /roundRunningRefusal\(ctx\.organizationId, current\.id\)/, "the server refuses Signera and Färdigställ while the round is going");
  const page = text("features/workflow/form-rounds.tsx");
  assert.match(page, /action: "start_round"/);
  const editor = text("features/workflow/workflow-task-editor.tsx");
  // Kontrollen pågår (2026-12-02) stands beside Ronden pågår, the same way.
  assert.match(editor, /disabledReason=\{completedReason \|\| frozenReason \|\| dormantReason \|\| roundRunning \|\| inspectionRunning\}/, "Färdigställ is grey with the reason");
  assert.match(tasks, /inspectionRunningRefusal\(ctx\.organizationId,/, "the server refuses Signera and Färdigställ while a Kontroll's protocol is open");
  assert.match(editor, /id="task-signature-reason" reason=\{details\.signature\.confirmed \? "" : signBlock\}/, "Signera says why");
});
