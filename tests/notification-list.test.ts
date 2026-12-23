import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { noticeKey, noticeKindsOf, noticePreferenceInput, noticesToSend, noticeStateText } from "../lib/workflow/notice-channels";
import { ABSENCE_CONFLICT_PREFIX, canHide, collapseRepeated, inState, keysForMarked, marksFor, statesAfter, keysToMarkRead, withoutHidden, notificationCounts, notificationListAnswer, notificationListQuery, parseNotificationState, parseNotificationTab, requiresAction, sendsFromTheStart, withReadMarks , notificationSection, notificationsBySection, notificationTabCount, canSnooze, noticePreviewHref, noticePreviewId, noticeSubject, SNOOZE_DAYS, snoozedUntil, snoozeKey, snoozeSince, withHeldRows, withoutSnoozed } from "../lib/workflow/notification-list";
import { applyNoticeChange } from "../lib/workflow/notice-save-queue";
import type { TaskNotification } from "../lib/workflow/task-notifications";

// Notislistan (beslut 4, 2026-11-01): Till mig · Teamet, Oläst/Läst, "Läs alla", "Kräver åtgärd" on top, as e-mail and push from
// the start, and repeated reminders as one row per day.
const base = (id: string, extra: Partial<TaskNotification> = {}): TaskNotification => ({ id, title: id, kind: "WORK_ORDER", href: `/?x=${id}`, dueDate: "", deadline: null, needsAction: false, ...extra });
const obstacle = base("OBSTACLE:t1:1", { kind: "OBSTACLE" });
const fault = base("OPERATOR_FAULT:r1", { kind: "OPERATOR", needsAction: true });
const reportable = base("self-inspection:reportable:d1", { kind: "SELF_INSPECTION", needsAction: true, audience: "team" });
const severe = base("self-inspection:severe:d2", { kind: "SELF_INSPECTION", needsAction: true, audience: "team" });
const absence = base(`${ABSENCE_CONFLICT_PREFIX}a1`, { kind: "TEAM", audience: "team", needsAction: true });
const alarm = base("MACHINE_ALARM:x", { kind: "MACHINE_ALARM" });
const urgent = base("WORK_ORDER:u", { urgent: true });
const mine = base("WORK_ORDER:m", { deadline: "DUE_SOON", dueDate: "2026-11-05" });
const theirs = base("WORK_ORDER:t", { deadline: "OVERDUE", dueDate: "2026-10-05", audience: "team" });
const needs = base("WORK_ORDER:n", { needsAction: true });

test("what requires action: obstacle, reportable, grade high, fault report, absence conflict, urgent and alarm – not a task's status", () => {
  for (const item of [obstacle, fault, reportable, severe, absence, alarm, urgent]) assert.equal(requiresAction(item), true, item.id);
  for (const item of [mine, theirs, needs]) assert.equal(requiresAction(item), false, item.id);
});

test("e-mail and push from the start: the five of the decision; an urgent order has its own kind and a machine alarm its own path", () => {
  for (const item of [obstacle, fault, reportable, severe, absence]) assert.equal(sendsFromTheStart(item), true, item.id);
  assert.equal(sendsFromTheStart(alarm), false);
  assert.equal(sendsFromTheStart(urgent), false);
  // Without a chosen kind only those go; a chosen kind still decides the rest; sent once.
  assert.deepEqual(noticesToSend([obstacle, mine, alarm], [], new Set(), sendsFromTheStart).map((item) => item.id), [obstacle.id]);
  assert.deepEqual(noticesToSend([obstacle, mine, alarm], [], new Set()), [], "turned off: nothing without a kind");
  assert.deepEqual(noticesToSend([obstacle, mine], ["DEADLINES"], new Set(), sendsFromTheStart).map((item) => item.id).sort(), [mine.id, obstacle.id].sort());
  assert.deepEqual(noticesToSend([obstacle], [], new Set([noticeKey(obstacle)]), sendsFromTheStart), []);
});

test("a person can turn it off, and an older client that does not say so changes nothing", () => {
  assert.equal(noticePreferenceInput.parse({ email: false, kinds: [], requiredNotices: false }).requiredNotices, false);
  assert.equal(noticePreferenceInput.parse({ email: false, kinds: [] }).requiredNotices, undefined);
  assert.equal(applyNoticeChange({ email: false, kinds: [], machineAlarmNight: false }, { kind: "required", on: false }).requiredNotices, false);
});

test("tabs and states: each row in one place, the bell counts what is new for the person and what requires action", () => {
  const rows = collapseRepeated([obstacle, reportable, mine, theirs, needs, { ...base("WORK_ORDER:r"), read: true }, { ...base("WORK_ORDER:rt"), read: true, audience: "team" }]);
  const answer = notificationListAnswer(rows, { tab: "mine", state: "unread", limit: 50, canTeam: true });
  assert.deepEqual(answer.required.map((item) => item.id), [obstacle.id, reportable.id], "with Till mig");
  assert.deepEqual(answer.items.map((item) => item.id), [mine.id, needs.id], "not again in the tab");
  assert.deepEqual(notificationListAnswer(rows, { tab: "team", state: "unread", limit: 50, canTeam: true }).items.map((item) => item.id), [theirs.id]);
  assert.deepEqual(notificationListAnswer(rows, { tab: "mine", state: "read", limit: 50, canTeam: true }).items.map((item) => item.id), ["WORK_ORDER:r"]);
  assert.deepEqual(notificationListAnswer(rows, { tab: "team", state: "read", limit: 50, canTeam: true }).items.map((item) => item.id), ["WORK_ORDER:rt"]);
  assert.deepEqual(notificationCounts(rows, true), { mineUnread: 2, mineRead: 1, teamUnread: 1, teamRead: 1, required: 2, teamRequired: 1, bell: 4 }, "the team's reminders stay out of the bell");
});

test("Notiser som listsida (2026-12-21): Alla, the search and the sort narrow and order the list, never the bell", () => {
  const read = { ...base("WORK_ORDER:r"), title: "Byt filter", read: true };
  const rows = collapseRepeated([{ ...obstacle, title: "Ventilen läcker", detail: "Rapporterat av Åsa" }, { ...mine, title: "Smörj pumpen" }, { ...needs, title: "avläsning 10" }, { ...base("WORK_ORDER:n2"), title: "Avläsning 9", assignedAt: "2026-11-06T08:00:00Z" }, read]);
  const ask = (query: Partial<Parameters<typeof notificationListAnswer>[1]> = {}) => notificationListAnswer(rows, { tab: "mine", state: "all", limit: 50, canTeam: false, ...query });
  const names = (query = {}) => ask(query).items.map((item) => item.title);
  assert.deepEqual(ask().states, { unread: 4, read: 1, all: 5 });
  assert.deepEqual(ask().required.map((item) => item.title), ["Ventilen läcker"], "what requires action stands first under Alla too");
  assert.deepEqual(names({ sort: "title" }), ["Avläsning 9", "avläsning 10", "Byt filter", "Smörj pumpen"]);
  assert.equal(names({ sort: "due" })[0], "Smörj pumpen", "the one with a date first");
  assert.deepEqual(names({ sort: "recent" }).slice(0, 2), ["Avläsning 9", "Smörj pumpen"]);
  assert.deepEqual(ask({ search: "åsa ventil" }).required.length, 1, "every word, in the name or the line under it");
  assert.deepEqual(names({ search: "arbetsorder" }).length, 4, "what it is called on its row");
  assert.deepEqual(ask({ search: "filter" }).states, { unread: 0, read: 1, all: 1 });
  assert.deepEqual(ask({ search: "filter" }).counts, ask().counts, "the bell is the same");
  assert.deepEqual(notificationListQuery(new URLSearchParams("state=all&sort=due&q=+pump+")), { state: "all", sort: "due", search: "pump" });
  assert.deepEqual(notificationListQuery(new URLSearchParams("state=x&sort=x")), { state: "unread", sort: "important", search: "" });
});

test("the bell's figure is what Till mig says, and what requires action of the team also stands under Teamet (2026-11-05: 14, 10 and 3)", () => {
  const teamObstacle = { ...obstacle, id: "OBSTACLE:team", audience: "team" as const };
  const rows = collapseRepeated([obstacle, teamObstacle, mine, needs, theirs]);
  const counts = notificationCounts(rows, true);
  assert.equal(notificationTabCount(counts, "mine"), counts.bell, "the bell and Till mig are one number");
  assert.equal(notificationTabCount(counts, "team"), 2, "the team's reminder and its obstacle");
  const mineTab = notificationListAnswer(rows, { tab: "mine", state: "unread", limit: 50, canTeam: true });
  assert.equal(mineTab.required.length + mineTab.items.length, counts.bell, "what the tab shows is what it says");
  const teamTab = notificationListAnswer(rows, { tab: "team", state: "unread", limit: 50, canTeam: true });
  assert.deepEqual(teamTab.required.map((item) => item.id), [teamObstacle.id], "only the team's");
  assert.equal(teamTab.required.length + teamTab.items.length, notificationTabCount(counts, "team"));
});

test("sections: every row in one, what comes from a machine in its own, what is read no longer required", () => {
  assert.equal(notificationSection(alarm), "required", "an unread alarm with its work order requires action (2026-11-06)");
  assert.equal(notificationSection({ ...alarm, read: true }), "machines");
  assert.equal(notificationSection(base("MACHINE_NOTE:s|off|e|", { kind: "MACHINE_NOTE" })), "machines");
  assert.equal(notificationSection(fault), "machines");
  for (const item of [obstacle, reportable, severe, absence, urgent]) assert.equal(notificationSection(item), "required", item.id);
  assert.equal(notificationSection({ ...obstacle, read: true }), "work");
  // One list as an inbox (2026-12-21): what is there until it is solved keeps its place when it is read.
  for (const item of [reportable, severe, urgent]) assert.equal(notificationSection({ ...item, read: true }), "required", item.id);
  assert.deepEqual(notificationsBySection([{ ...obstacle, read: true }], { [obstacle.id]: "required" }).map((group) => group.key), ["required"], "read on this visit, a row stays in its section");
  assert.equal(notificationSection(mine), "work");
  assert.equal(notificationSection(base("self-inspection:kompetens:1", { kind: "SELF_INSPECTION" })), "reminders");
  const groups = notificationsBySection([mine, alarm, fault, obstacle, base("self-inspection:kompetens:1", { kind: "SELF_INSPECTION" })]);
  assert.deepEqual(groups.map((group) => group.label), ["Kräver åtgärd", "Maskiner och larm", "Arbetsordrar och uppgifter", "Påminnelser"]);
  assert.deepEqual(notificationsBySection([mine]).map((group) => group.key), ["work"], "an empty section is not shown");
});

test("team:read: without it no row of the team reaches the answer, the counts or a mark", () => {
  const rows = collapseRepeated([mine, theirs, reportable]);
  const answer = notificationListAnswer(rows, { tab: "team", state: "unread", limit: 50, canTeam: false });
  assert.deepEqual(answer.items, []);
  assert.deepEqual(answer.required, []);
  assert.equal(answer.counts.teamUnread, 0);
  assert.equal(answer.counts.required, 0);
  assert.deepEqual(keysToMarkRead(rows, { tab: "team", canTeam: false }), []);
});

test("the answer is bounded by the page", () => {
  const rows = collapseRepeated(Array.from({ length: 12 }, (_, index) => base(`WORK_ORDER:${index}`)));
  const answer = notificationListAnswer(rows, { tab: "mine", state: "unread", limit: 5, canTeam: false });
  assert.equal(answer.items.length, 5);
  assert.equal(answer.total, 12);
});

test("repeated reminders: late rounds and a person's events about the same thing are one row per day", () => {
  const round = (schedule: string, day: string) => base(`ROUND:${schedule}:${day}`, { kind: "ROUND", title: schedule, deadline: "OVERDUE", dueDate: day, href: `/?r=${schedule}` });
  const team = (at: string, n: number) => base(`TEAM:MOVED:b1:${n}`, { kind: "TEAM", href: "/?view=planning", assignedAt: at, detail: "Bokningen flyttades." });
  const rows = collapseRepeated([round("Skyddsrond", "2026-10-30"), round("Elrond", "2026-10-30"), round("Skyddsrond", "2026-10-31"), team("2026-11-01T08:00:00.000Z", 1), team("2026-11-01T09:00:00.000Z", 2), team("2026-11-02T09:00:00.000Z", 3)]);
  assert.equal(rows.length, 4, "two late days, two days of events");
  assert.equal(rows[0].row.repeats, 2);
  assert.equal(rows[0].row.title, "2 ronder inte klara");
  assert.equal(rows[0].row.href, "/?view=rounds");
  assert.equal(rows[1].row.title, "Skyddsrond", "one alone stays as it is");
  assert.equal(rows[1].row.repeats, undefined);
  assert.equal(rows[2].row.repeats, 2);
  assert.match(rows[2].row.detail ?? "", /2 händelser/);
  assert.equal(rows[3].row.repeats, undefined);
  // What requires action is never gathered away, and the people's rows do not mix with the team's.
  assert.equal(collapseRepeated([obstacle, { ...obstacle, id: "OBSTACLE:t1:2" }]).length, 2);
  assert.equal(collapseRepeated([round("A", "2026-10-30"), { ...round("B", "2026-10-30"), audience: "team" }]).length, 2);
});

test("read: a row marks every notice behind it, unread again when one more comes or it gets more pressing", () => {
  const late = (schedule: string) => base(`ROUND:${schedule}:2026-10-30`, { kind: "ROUND", deadline: "OVERDUE", dueDate: "2026-10-30" });
  const first = collapseRepeated([late("a"), late("b")]);
  const keys = keysToMarkRead(first, { id: first[0].row.id });
  assert.equal(keys.length, 2);
  const marks = new Set(keys);
  const read = collapseRepeated(withReadMarks([late("a"), late("b")], marks));
  assert.equal(read[0].row.read, true);
  const more = collapseRepeated(withReadMarks([late("a"), late("b"), late("c")], marks));
  assert.equal(more[0].row.read, undefined, "a new one makes the row unread");
  assert.deepEqual(keysToMarkRead(more, { id: more[0].row.id }), [noticeKey(late("c"))], "only what is not read yet");
  // A reminder that becomes more pressing is a new notice to read.
  const soon = base("WORK_ORDER:p", { deadline: "DUE_SOON", dueDate: "2026-11-05" });
  const overdue = base("WORK_ORDER:p", { deadline: "OVERDUE", dueDate: "2026-11-05" });
  assert.equal(withReadMarks([overdue], new Set([noticeKey(soon)]))[0].read, undefined);
});

test("Läs alla: the open tab's unread rows, and never what requires action; a row is marked by its own id", () => {
  const rows = collapseRepeated([obstacle, mine, needs, theirs]);
  assert.deepEqual(keysToMarkRead(rows, { tab: "mine", canTeam: true }).sort(), [noticeKey(mine), noticeKey(needs)].sort());
  assert.deepEqual(keysToMarkRead(rows, { tab: "team", canTeam: true }), [noticeKey(theirs)]);
  assert.deepEqual(keysToMarkRead(rows, { id: obstacle.id }), [noticeKey(obstacle)]);
  assert.deepEqual(keysToMarkRead(rows, { id: "WORK_ORDER:someone-elses" }), [], "only what the server just computed for the person");
});

test("the query: an unknown tab is the old answer, an unknown state is unread", () => {
  assert.equal(parseNotificationTab("team"), "team");
  assert.equal(parseNotificationTab("all"), null);
  assert.equal(parseNotificationTab(null), null);
  assert.equal(parseNotificationState("read"), "read");
  assert.equal(parseNotificationState("all"), "all");
  assert.equal(parseNotificationState("x"), "unread");
});

test("an absence conflict is one notice per absence, sent once and read once, whichever job comes first", () => {
  const monday = { ...absence, dueDate: "2026-11-02" };
  const tuesday = { ...absence, dueDate: "2026-11-03", title: "Anna: 2 jobb under frånvaron" };
  assert.equal(noticeKey(monday), `${ABSENCE_CONFLICT_PREFIX}a1`);
  assert.equal(noticeKey(tuesday), noticeKey(monday), "the first job left moves day by day");
  assert.deepEqual(noticesToSend([tuesday], [], new Set([noticeKey(monday)]), sendsFromTheStart), [], "not told again");
  assert.equal(withReadMarks([tuesday], new Set([noticeKey(monday)]))[0].read, true, "not unread again");
});

test("a deviation the person reported themselves stands in their list but is not mailed back to them", () => {
  const own = { ...severe, selfReported: true };
  assert.equal(requiresAction(own), true);
  assert.equal(sendsFromTheStart(own), false);
  assert.deepEqual(noticesToSend([own], [], new Set<string>(), sendsFromTheStart), []);
  assert.deepEqual(noticesToSend([own], ["SELF_INSPECTION"], new Set<string>(), sendsFromTheStart), [own], "unless the person chose the kind");
});

test("a comment's notice is its own kind, sent once, and never carries the text in a mail", () => {
  const comment = base("COMMENT:c1", { kind: "COMMENT", assignedBy: "Anna", detail: "Anna: hemligt" });
  assert.deepEqual(noticeKindsOf(comment), ["COMMENTS"]);
  assert.equal(noticeKey(comment), "COMMENT:c1");
  assert.equal(noticeStateText(comment, "2026-11-01"), "Kommentar av Anna");
});

test("the route: Origin on the marks, session and company first, keys from what the server computed, never for another person", () => {
  const route = readFileSync("app/api/task-notifications/route.ts", "utf8");
  const post = route.slice(route.indexOf("export async function POST"));
  assert.ok(post.indexOf("checkOrigin(request)") < post.indexOf("context()"));
  assert.match(post, /requireCloudStorage\(ctx\)/);
  assert.match(post, /keysToMarkRead\(rows/);
  assert.match(post, /marksFor\(rows, input\.ids/);
  // The marks are written by the person's own context, within the company, and never touch anything but NoticeDelivery.
  const server = readFileSync("lib/workflow/task-notifications-server.ts", "utf8");
  const write = server.slice(server.indexOf("export async function writeNoticeMarks"), server.indexOf("/** Leaves out the read notices the person removed"));
  assert.match(write, /organizationId: ctx\.organizationId, userId: ctx\.user\.id/);
  assert.doesNotMatch(write, /workflowTask|comment\.|machineAlarm/);
  assert.doesNotMatch(post, /input\.userId|input\.organizationId/);
  // A member's Teamet rows only with team:read, and an API key sees none.
  assert.match(route, /teamReader: !ctx\.integration && canViewTeam\(ctx\)/);
  // The mail never gets a member's team rows: only the route asks for them.
  assert.doesNotMatch(readFileSync("lib/workflow/notice-delivery.ts", "utf8"), /teamReader|includeRead/);
});

test("#66 and som i e-posten (2026-12-22): marked rows are read, unread again or removed; what requires action is removed only once read", () => {
  const read = { ...mine, read: true };
  const rows = collapseRepeated([read, theirs, obstacle]);
  // Ta bort takes read rows and unread ones that do not require action; an unread obstacle is refused with its reason.
  const hide = marksFor(rows, [read.id, theirs.id, obstacle.id, "not-there"], "hide");
  assert.deepEqual(hide.keys.sort(), [noticeKey(read), noticeKey(theirs)].sort());
  assert.deepEqual(hide.done.sort(), [read.id, theirs.id].sort());
  assert.deepEqual(hide.refused, [obstacle.id]);
  assert.deepEqual(hide.missing, ["not-there"]);
  assert.equal(canHide(obstacle), false);
  assert.equal(canHide({ ...obstacle, read: true }), true);
  // Markera som läst takes the unread rows, also one that requires action (marked by choice); a read one is already done.
  assert.deepEqual(keysForMarked(rows, [read.id, theirs.id, obstacle.id], "read").sort(), [noticeKey(theirs), noticeKey(obstacle)].sort());
  assert.deepEqual(marksFor(rows, [read.id, theirs.id], "read").done.sort(), [read.id, theirs.id].sort());
  // Markera som oläst takes the read rows only.
  assert.deepEqual(keysForMarked(rows, [read.id, theirs.id, obstacle.id], "unread"), [noticeKey(read)]);
  assert.deepEqual(keysForMarked(rows, ["not-there"], "hide"), []);
  // A hidden read notice is left out; unread ones always stay, and a more pressing stage has a new key, so it is back.
  const hidden = new Set([noticeKey(read)]);
  assert.deepEqual(withoutHidden([read, theirs], hidden).map((item) => item.id), [theirs.id]);
  assert.deepEqual(withoutHidden([{ ...read, read: false }], hidden).map((item) => item.id), [read.id]);
  const later = { ...read, deadline: "OVERDUE" as const };
  assert.deepEqual(withoutHidden([later], hidden).map((item) => item.id), [read.id]);
});

test("Förhandsvisning: a notice's address holds its id, and what it is about is read from its own link", () => {
  assert.equal(noticePreviewId(noticePreviewHref("REPEAT:ROUND|mine|2026-12-01")), "REPEAT:ROUND|mine|2026-12-01");
  assert.deepEqual(noticeSubject("/?view=workflow_task&taskId=t1&taskType=WORK_ORDER"), { type: "work-order", id: "t1" });
  assert.deepEqual(noticeSubject("/?view=workflow_task&taskId=t1&taskType=FORM&row=r"), { type: "task", id: "t1" });
  assert.deepEqual(noticeSubject("/?view=quote&quoteId=q1"), { type: "quote", id: "q1" });
  assert.deepEqual(noticeSubject("/?view=news&post=p1"), { type: "news", id: "p1" });
  for (const href of ["/?view=workflow_task", "/?view=rounds", "/?tab=team#team-group-conflicts", "https://example.org/?view=quote&quoteId=q1"]) assert.equal(noticeSubject(href), null, href);
});

test("a row shown beside the list keeps its place when the server's list no longer has it", () => {
  const row = (id: string) => ({ id });
  const ids = (rows: readonly { id: string }[]) => rows.map((item) => item.id).join("");
  assert.equal(ids(withHeldRows([row("a"), row("c")], [row("b")], ["a", "b", "c"])), "abc");
  assert.equal(ids(withHeldRows([row("c")], [row("b"), row("a")], ["a", "b", "c"])), "abc", "several, whatever order they were opened in");
  assert.equal(ids(withHeldRows([row("n"), row("a"), row("c")], [row("b")], ["a", "b", "c"])), "nabc", "a new notice comes in as usual");
  assert.equal(ids(withHeldRows([row("a"), row("b")], [row("b")], ["a", "b"])), "ab", "never twice");
  assert.equal(ids(withHeldRows([], [row("b")], [])), "b");
});

test("Påminn om 7 dagar: only what may wait can be put off, and nothing about safety, accounts, payment or an urgent alarm", () => {
  const group = base("GROUP_UNTAKEN:t9", { needsAction: true, deadline: "OVERDUE" });
  const form = base("FORM:f1", { kind: "FORM", needsAction: true });
  const waits = [base("OBSTACLE:t1:1", { kind: "OBSTACLE", needsAction: true }), absence, needs, form, group,
    base("self-inspection:card-suggestion:u1:x", { kind: "SELF_INSPECTION", needsAction: true }), base("self-inspection:card-level:u1:3", { kind: "SELF_INSPECTION", needsAction: true })];
  for (const item of waits) assert.equal(canSnooze(item), true, item.id);
  const never = [urgent, { ...needs, urgent: true }, alarm, fault, reportable, severe, mine, theirs,
    base("RISK_ASSESSMENT:r1", { kind: "RISK_ASSESSMENT", needsAction: true }), base("self-inspection:read:4", { kind: "SELF_INSPECTION", needsAction: true }),
    base("FOLLOW_UP:t1", { kind: "FOLLOW_UP", needsAction: true }), base("ROUND_FOLLOW_UP:URGENT:t1", { needsAction: true }), base("TEAM:x", { kind: "TEAM", needsAction: true }),
    ...(["CLOSURE", "TRIAL_END", "BETA_END", "SERVER_UPDATES", "OPERATOR", "NEWSLETTER_DRAFT", "ISSUE_REPORT", "MACHINE_NOTE"] as const).map((kind) => base(`${kind}:1`, { kind, needsAction: true }))];
  for (const item of never) assert.equal(canSnooze(item), false, item.id);
  assert.equal(canSnooze({ ...needs, read: true }), false, "a read notice is already out of the way");
});

test("Påminn om 7 dagar: gone for seven days, back after that, and back at once when it is late or urgent", () => {
  const now = new Date("2026-12-21T09:00:00Z");
  assert.equal(SNOOZE_DAYS, 7);
  assert.equal(snoozedUntil(now).toISOString(), "2026-12-28T09:00:00.000Z");
  assert.equal(snoozeSince(snoozedUntil(now)).getTime(), now.getTime(), "a mark made then has run out when it says it comes back");
  const marks = new Set([snoozeKey("org-1", needs)]);
  assert.deepEqual(withoutSnoozed([needs, mine], marks, "org-1").map((item) => item.id), [mine.id]);
  assert.deepEqual(withoutSnoozed([needs], marks, "org-2").map((item) => item.id), [needs.id], "another company's notice is untouched");
  for (const changed of [{ ...needs, deadline: "OVERDUE" as const, dueDate: "2026-12-20" }, { ...needs, urgent: true }]) assert.equal(withoutSnoozed([changed], marks, "org-1").length, 1);
  assert.equal(withoutSnoozed([severe], new Set([snoozeKey("org-1", severe)]), "org-1").length, 1, "a mark on a kind that may not wait hides nothing");
  assert.equal(notificationCounts(collapseRepeated(withoutSnoozed([needs, mine], marks, "org-1")), true).bell, 1, "the bell counts without it");
});

test("Påminn om 7 dagar on the server: the kind and the notice are judged there, and Origin and session come first", () => {
  const route = readFileSync(new URL("../app/api/task-notifications/route.ts", import.meta.url), "utf8");
  const post = route.slice(route.indexOf("export async function POST"));
  assert.ok(post.indexOf("checkOrigin(request)") < post.indexOf("context()") && post.indexOf("requireCloudStorage(ctx)") < post.indexOf("snoozeNotice("));
  assert.match(post, /snoozeNotice\(ctx, await loadAll\(ctx, \{ includeSnoozed: true \}\), input\.id, input\.action\)/);
  const server = readFileSync(new URL("../lib/workflow/task-notifications-server.ts", import.meta.url), "utf8");
  assert.match(server, /if \(!canSnooze\(item\)\) throw new ApiError\(409/);
});

test("Alla: every unread notice is on the first page, in its ordinary place among the read ones", () => {
  const rows = collapseRepeated(Array.from({ length: 6 }, (_, index) => base(`FORM:${index}`, { kind: "FORM", title: `N${index}`, ...(index < 4 ? { read: true } : {}) })));
  const answer = notificationListAnswer(rows, { tab: "mine", state: "all", limit: 4, canTeam: false });
  assert.deepEqual(answer.items.map((item) => item.title), ["N0", "N1", "N4", "N5"]);
  assert.equal(answer.total, 6);
});

test("Markera som oläst: the person's unread mark wins over a read mark and over a notice read by the thing itself", () => {
  const key = noticeKey(mine);
  assert.equal(withReadMarks([mine], new Set([key]))[0].read, true);
  assert.ok(!withReadMarks([mine], new Set([key]), new Set([key]))[0].read, "unread again although the read mark is there");
  const seen = { ...mine, read: true }; // e.g. Tilldelad dig, read when the task was opened
  assert.equal(withReadMarks([seen], new Set(), new Set([key]))[0].read, false);
  assert.equal(withReadMarks([seen], new Set(), new Set())[0].read, true);
});

test("Oläst, Läst and Alla filter (2026-12-22): Oläst only unread, Läst only read, Alla both; what is put off stays with Ångra", () => {
  const rows = [{ id: "a" }, { id: "b", read: true }, { id: "c", read: false }];
  assert.deepEqual(inState(rows, "unread").map((row) => row.id), ["a", "c"]);
  assert.deepEqual(inState(rows, "read").map((row) => row.id), ["b"]);
  assert.deepEqual(inState(rows, "all").map((row) => row.id), ["a", "b", "c"]);
  assert.deepEqual(inState([...rows, { id: "d", read: true }], "unread", (row) => row.id === "d").map((row) => row.id), ["a", "c", "d"]);
});

test("the figures follow a change at once, and never move twice once the server has answered", () => {
  const states = { unread: 3, read: 5, all: 8 };
  const shown = [{ id: "a" }, { id: "b", read: true }, { id: "c" }];
  // Opened (read), marked as unread, and removed, before the server has answered.
  assert.deepEqual(statesAfter(states, shown, { a: true }, []), { unread: 2, read: 6, all: 8 });
  assert.deepEqual(statesAfter(states, shown, { b: false }, []), { unread: 4, read: 4, all: 8 });
  assert.deepEqual(statesAfter(states, shown, {}, ["c", "b"]), { unread: 2, read: 4, all: 6 });
  // The server's next answer already has it as read (Alla) or no longer lists it (Oläst): its figures stand as they are.
  assert.deepEqual(statesAfter({ unread: 2, read: 6, all: 8 }, [{ id: "a", read: true }], { a: true }, []), { unread: 2, read: 6, all: 8 });
  assert.deepEqual(statesAfter({ unread: 2, read: 6, all: 8 }, [{ id: "c" }], { a: true }, []), { unread: 2, read: 6, all: 8 });
  assert.deepEqual(statesAfter({ unread: 0, read: 0, all: 0 }, shown, {}, ["a"]), { unread: 0, read: 0, all: 0 }, "never below zero");
});

test("the list's own page: Oläst and Läst filter what was read on the visit, the boxes and the head are the shared Markera flera, no envelope on the row", () => {
  const page = readFileSync("features/workflow/task-notifications.tsx", "utf8");
  assert.match(page, /inState\(shown, state/);
  assert.match(page, /useListMarks\(\{ items: rows/);
  assert.match(page, /listMarksHead\(/);
  assert.match(page, />Markera som läst<\/MarkedButton>/);
  assert.match(page, />Markera som oläst<\/MarkedButton>/);
  assert.match(page, /<MarkedButton danger[^>]*>Ta bort<\/MarkedButton>/);
  assert.doesNotMatch(page, /task-notification-read"|function Envelope/);
  // Ta bort asks first and says that only the person's own list changes.
  assert.match(page, /question: removable\.length === 1/);
  assert.match(page, /försvinner bara ur din egen lista/);
});
