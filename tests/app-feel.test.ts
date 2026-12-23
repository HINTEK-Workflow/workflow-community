import assert from "node:assert/strict";
import test from "node:test";
import { platformOf, proposedHomeOrder, splitAddress, splitOpenFromAddress, pullDistance, pullRefreshes, PULL_REFRESH, sameOrder, splitDetailHref, splitListView, splitOpenHref, splitOpensOneOf, SPLIT_OPEN_MESSAGE, isSplitFrame, SPLIT_FRAME } from "../lib/workflow/app-feel";
import { appColumnFor, nativeModeFor } from "../lib/workflow/native-mode";
import { firstFrameFor } from "../lib/workflow/first-frame";

// Appkänslan (beslutad 2026-11-23): the platform's own conventions, the tablet's app view, Hem's order and the pull that fetches.
test("platform: Android, iPhone and iPad (also the iPad that says Macintosh); a computer is neither", () => {
  assert.equal(platformOf("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36"), "android");
  assert.equal(platformOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148"), "ios");
  assert.equal(platformOf("Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15"), "ios");
  assert.equal(platformOf("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15", 5), "ios", "an iPad asks for the desktop site by default");
  assert.equal(platformOf("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.4 Safari/605.1.15", 0), null, "a Mac");
  assert.equal(platformOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124"), null);
  assert.equal(platformOf(null), null);
});

test("the tablet's app view: a tablet at level 1 fills its window, a computer keeps the column, levels 2–3 are untouched", () => {
  assert.equal(nativeModeFor(1, 1180, false, true), true);
  assert.equal(appColumnFor(1, 1180, false, true), false);
  assert.equal(nativeModeFor(1, 1440, false, false), false, "a computer");
  assert.equal(appColumnFor(1, 1440, false, false), true, "a computer keeps the column");
  assert.equal(nativeModeFor(2, 1180, false, true), false);
  assert.equal(nativeModeFor(3, 820, false, true), false);
  assert.equal(nativeModeFor(1, 390, true), true, "the phone as before");
  // The server's first frame says the same for an iPad at level 1 – which is a tablet's default since 2026-11-23 – and an
  // iPad set to Lagom gets the ordinary pages, never the column.
  const ipad = { userAgent: "Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15", viewportWidth: "1180", viewportHeight: "820" };
  const app = firstFrameFor({ hints: ipad, levels: { tablet: 1 }, signedIn: true });
  assert.equal(app.native, true);
  assert.equal(app.column, false);
  const first = firstFrameFor({ hints: ipad, levels: null, signedIn: true });
  assert.equal(first.native, true, "a tablet starts in the app view (produktägarens beslut 2026-11-23)");
  assert.equal(first.column, false);
  const lagom = firstFrameFor({ hints: ipad, levels: { tablet: 2 }, signedIn: true });
  assert.equal(lagom.native, false);
  assert.equal(lagom.column, false);
});

test("list and what is opened beside it: which pages are lists, and which links open in the pane", () => {
  const list = (query: string) => splitListView(new URLSearchParams(query));
  assert.equal(list("view=tasks"), "tasks");
  assert.equal(list("view=customers"), "customers");
  assert.equal(list("view=customers&customerId=c1"), null, "an opened customer is a page of its own");
  assert.equal(list("view=tasks&step=add"), null);
  assert.equal(list("view=time"), null);
  assert.equal(list(""), null, "Hem");
  assert.equal(splitDetailHref("tasks", "/?view=workflow_task&taskId=t1&taskType=WORK_ORDER"), "/?view=workflow_task&taskId=t1&taskType=WORK_ORDER");
  assert.equal(splitDetailHref("tasks", "/?view=new_task"), null, "a form is followed as usual");
  assert.equal(splitDetailHref("customers", "/?view=customers&customerId=c1"), "/?view=customers&customerId=c1");
  assert.equal(splitDetailHref("customers", "/?view=customers"), null);
  assert.equal(splitDetailHref("tasks", "https://example.com/?view=workflow_task&taskId=t1"), null, "only addresses inside Workflow");
  assert.equal(splitDetailHref("time", "/?view=workflow_task&taskId=t1"), null);
  assert.equal(splitDetailHref("tasks", null), null);
  // Dokument (2026-12-19, punkt 3): the list's own address with the document is the pane's; the list itself is not.
  assert.equal(splitDetailHref("documents", "/?view=documents&document=d1"), "/?view=documents&document=d1");
  assert.equal(splitDetailHref("documents", "/?view=documents"), null);
  assert.equal(splitDetailHref("documents", "/?view=customers&customerId=c1"), null, "the customer's page is followed as usual");
  // The customer's Översikt (2026-12-21): a job, a project and a quote all open beside it; its other links are followed.
  for (const href of ["/?view=workflow_task&taskId=t1&taskType=FORM&fromCustomer=c1", "/?view=project&projectId=p1&fromCustomer=c1", "/?view=quote&quoteId=q1&fromCustomer=c1"]) assert.equal(splitDetailHref("customer_latest", href), href);
  for (const href of ["/?view=customers&customerId=c1&tab=projekt", "/?view=new_project&customerId=c1", "mailto:a@example.com"]) assert.equal(splitDetailHref("customer_latest", href), null, href);
  // The computer's preview beside more lists (2026-12-15); the tablet's app view keeps its own lists.
  assert.equal(splitDetailHref("deviations", "/?view=deviations&deviation=d1"), "/?view=deviations&deviation=d1");
  assert.equal(splitDetailHref("deviations", "/?view=deviations&new=1"), null);
  assert.equal(list("view=deviations"), null, "not one of the tablet's split lists");
  // Övriga listsidor (2026-12-20): Nyheter, Rapportarkiv, Underhållsplaner and Egenkontrollens three lists; forms are followed as usual.
  assert.equal(splitDetailHref("news", "/?view=news&post=n1"), "/?view=news&post=n1");
  assert.equal(splitDetailHref("news", "/?view=news&post=n1&edit=1"), null, "Redigera is a page of its own");
  assert.equal(splitDetailHref("news", "/?view=news&new=1"), null);
  assert.equal(splitDetailHref("report_archive", "/?view=report_archive&report=r1"), "/?view=report_archive&report=r1");
  assert.equal(splitDetailHref("report_archive", "/?view=report_archive"), null);
  assert.equal(splitDetailHref("maintenance_plans", "/?view=rounds&tab=plans&planId=p1"), "/?view=rounds&tab=plans&planId=p1");
  assert.equal(splitDetailHref("maintenance_plans", "/?view=rounds&tab=plans&planId=p1&edit=1"), null, "Redigera underhållsplan is a page");
  assert.equal(splitDetailHref("maintenance_plans", "/?view=rounds&tab=plans&new=1"), null);
  assert.equal(splitDetailHref("maintenance_plans", "/?view=rounds&round=r1"), null, "a round is Driftronder's");
  assert.equal(splitDetailHref("rounds", "/?view=rounds&round=r1"), "/?view=rounds&round=r1");
  assert.equal(splitDetailHref("competence_cards", "/?view=self_inspection&part=cards&person=u1"), "/?view=self_inspection&part=cards&person=u1");
  assert.equal(splitDetailHref("competence_cards", "/?view=self_inspection&part=roles&role=r1"), null, "a role is Rollbeskrivningar's");
  assert.equal(splitDetailHref("roles", "/?view=self_inspection&part=roles&role=r1"), "/?view=self_inspection&part=roles&role=r1");
  assert.equal(splitDetailHref("roles", "/?view=self_inspection&part=cards&person=u1"), null, "a role's person leads to their card");
  assert.equal(splitDetailHref("external_people", "/?view=self_inspection&part=external&hired=h1"), "/?view=self_inspection&part=external&hired=h1");
  assert.equal(splitDetailHref("external_people", "/?view=self_inspection&part=external"), null);
  for (const view of ["news", "report_archive", "self_inspection"]) assert.equal(list(`view=${view}`), null, "not one of the tablet's split lists");
  // PROV (2026-12-20): Förrådets artiklar and Teamets tid; Min tid, the native entry screen and the store's other addresses are followed as usual.
  assert.equal(splitDetailHref("store_articles", "/?view=maintenance&tab=store&store=s1&article=a1"), "/?view=maintenance&tab=store&store=s1&article=a1");
  assert.equal(splitDetailHref("store_articles", "/?view=maintenance&tab=store&store=s1"), null, "a place is the tree's");
  assert.equal(splitDetailHref("store_articles", "/?view=maintenance&part=p1"), null, "a spare part leads to Anläggning");
  assert.equal(splitDetailHref("team_time", "/?view=time&tab=team&entry=e1"), "/?view=time&tab=team&entry=e1");
  assert.equal(splitDetailHref("team_time", "/?view=time&entry=e1"), null, "Min tid has no preview");
  assert.equal(splitDetailHref("team_time", "/?view=time&tab=team&step=entry&entry=e1"), null, "the phone's entry screen");
  // Lön och export and Notiser (2026-12-21): only the row's own address; the tab, the task and the tablet's list are untouched.
  for (const row of ["person=u1", "template=t1", "run=r1"]) assert.equal(splitDetailHref("payroll", `/?view=time&tab=payroll&part=mallar&${row}`), `/?view=time&tab=payroll&part=mallar&${row}`);
  assert.equal(splitDetailHref("payroll", "/?view=time&tab=payroll&part=mallar"), null, "a part of Lön is not a row");
  assert.equal(splitDetailHref("payroll", "/?view=time&tab=team&person=u1"), null, "Teamet is another list");
  assert.equal(splitDetailHref("notices", "/?view=notifications&notice=ASSIGNED%3At1"), "/?view=notifications&notice=ASSIGNED%3At1");
  assert.equal(splitDetailHref("notices", "/?view=notifications"), null);
  assert.equal(splitDetailHref("notices", "/?view=workflow_task&taskId=t1&taskType=WORK_ORDER"), null, "Öppna and Tilldela are followed");
  for (const view of ["maintenance", "time"]) assert.equal(list(`view=${view}`), null, "not one of the tablet's split lists");
  // Tavlor › Fasta skärmar (2026-12-22): the tab's own address with the screen; a board and the tab itself are not a screen.
  assert.equal(splitDetailHref("screens", "/?view=boards&tab=screens&screen=s1"), "/?view=boards&tab=screens&screen=s1");
  assert.equal(splitDetailHref("screens", "/?view=boards&tab=screens"), null);
  assert.equal(splitDetailHref("screens", "/?view=boards&tab=links&screen=s1"), null, "Delade länkar is another tab");
  assert.equal(splitDetailHref("screens", "/?view=boards&board=b1"), null, "a board opens as Tavlor's");
  assert.equal(splitDetailHref("boards", "/?view=boards&tab=screens&screen=s1"), null, "a screen is not one of Tavlor's boards");
  assert.equal(list("view=boards"), null, "not one of the tablet's split lists");
  assert.equal(isSplitFrame(SPLIT_FRAME), true);
  assert.equal(isSplitFrame("hintek-app-column-tablet"), false);
  assert.equal(splitOpenHref({ type: SPLIT_OPEN_MESSAGE, href: "/?view=project&projectId=p1" }), "/?view=project&projectId=p1");
  assert.equal(splitOpenHref({ type: SPLIT_OPEN_MESSAGE, href: "//evil.example/" }), null);
  assert.equal(splitOpenHref({ type: "other", href: "/?view=stats" }), null);
  assert.equal(splitOpenHref(null), null);
});

test("the opened thing is kept in the list's address, and only what the list itself would open is read back", () => {
  const job = "/?view=workflow_task&taskId=t1&taskType=WORK_ORDER";
  const address = splitAddress("/", "?view=tasks", job);
  assert.equal(splitListView(new URL(address, "http://local").searchParams), "tasks", "still the list");
  assert.equal(splitOpenFromAddress("tasks", new URL(address, "http://local").searchParams), job);
  assert.equal(splitAddress("/", "?view=tasks&oppnat=x", null), "/?view=tasks");
  assert.equal(splitOpenFromAddress("tasks", new URLSearchParams({ view: "tasks", oppnat: "https://example.com/?view=workflow_task&taskId=t1" })), null, "never outside Workflow");
  assert.equal(splitOpenFromAddress("tasks", new URLSearchParams({ view: "tasks", oppnat: "/?view=settings" })), null, "never another page");
  assert.equal(splitOpenFromAddress("customers", new URLSearchParams({ view: "customers", oppnat: job })), null, "never another list's thing");
});

test("Hem's order: what I am doing now, the day's lists, the shortcuts, the notices last – the same tiles", () => {
  assert.deepEqual(proposedHomeOrder(["jobs", "checkin", "new", "time", "continue", "notices"]), ["continue", "jobs", "checkin", "new", "time", "notices"]);
  assert.deepEqual(proposedHomeOrder(["team", "notices", "next", "jobs", "continue", "overdue"]), ["continue", "next", "overdue", "team", "jobs", "notices"]);
  assert.deepEqual(proposedHomeOrder([]), []);
  assert.equal(sameOrder(["a", "b"], ["a", "b"]), true);
  assert.equal(sameOrder(["a", "b"], ["b", "a"]), false, "a person's own order is theirs");
  assert.equal(sameOrder(["a"], ["a", "b"]), false);
});

test("the pull that fetches: resistance, a ceiling, and a threshold", () => {
  assert.equal(pullDistance(-20), 0);
  assert.equal(pullDistance(40), 20);
  assert.equal(pullDistance(10_000), PULL_REFRESH.max);
  assert.equal(pullRefreshes(100), false);
  assert.equal(pullRefreshes(PULL_REFRESH.threshold * 2), true);
});


test("the pane closes when what it shows was removed from the list (0.99.27), and only then", () => {
  assert.equal(splitOpensOneOf("/?view=workflow_task&taskId=t1&taskType=WORK_ORDER", ["t9", "t1"]), true);
  assert.equal(splitOpensOneOf("/?view=news&post=n1", ["n2"]), false);
  assert.equal(splitOpensOneOf("/?view=news", []), false);
  assert.equal(splitOpensOneOf(null, ["n1"]), false);
});
