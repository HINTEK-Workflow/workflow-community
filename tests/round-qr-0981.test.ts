import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ROUND_SCAN_NONE, ROUND_SCAN_PAUSED, roundScanOutcome, type ScanRound } from "../lib/workflow/place-scan";
import { roundEndDay, roundEndQuestion, roundEndRefusal, roundPeriodRunning } from "../lib/workflow/round-work-orders";
import { SCAN_FOREIGN_TEXT, SCAN_NO_CAMERA_TEXT, SCAN_VIEW_HREF, workflowScanTarget } from "../lib/workflow/qr-scan";
import { DEFAULT_HOME_TILES, DEFAULT_TABS, HOME_TILE, HOME_TILE_KEYS, TAB, TAB_KEYS, nativeLayoutAllowed, normalizeNativeLayout } from "../lib/workflow/native-layout";
import { NATIVE_MORE_SCAN_ROW, nativeMoreSections } from "../lib/workflow/native-mode";
import { breadcrumbTrail, roundLabelPath, roundScanHref, VIEW_LABEL } from "../lib/workflow/navigation";
import { defaultWorkflowPermissionProfile } from "../lib/workflow/permissions";

/**
 * 0.98.1 (2026-12-03): every driftrond has its own QR code (`/r/<id>`) that opens the round directly; Skanna in the phone
 * app reads Workflow's own labels; and a round's work order in its period is ended with "Avsluta driftronden".
 */
const text = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const round = (extra: Partial<ScanRound> = {}): ScanRound => ({ id: "r1", title: "Pumprond", templateId: "f1", active: true, started: [], ...extra });

test("a round's own label: an open protocol opens, several are a choice – never a new job", () => {
  const one = roundScanOutcome(round({ started: [{ date: "2026-12-03", taskId: "t1" }] }), "2026-12-03");
  assert.equal(one.kind, "open");
  if (one.kind === "open") assert.equal(one.job.href, "/?view=workflow_task&taskType=FORM&taskId=t1", "the protocol itself, with no scanned place");
  const two = roundScanOutcome(round({ started: [{ date: "2026-12-03", taskId: "t2" }, { date: "2026-12-01", taskId: "t1" }] }), "2026-12-03");
  assert.equal(two.kind, "choose");
  if (two.kind === "choose") assert.deepEqual(two.jobs.map((job) => job.taskId), ["t1", "t2"], "the earliest day first");
});

test("a round's own label: nothing started asks the one question – planned today, or an extra round", () => {
  const today = roundScanOutcome(round({ current: { date: "2026-12-03", state: "due" } }), "2026-12-03");
  assert.equal(today.kind, "start");
  if (today.kind === "start") {
    assert.equal(today.starts.length, 1);
    assert.equal(today.starts[0]!.date, "2026-12-03");
    assert.equal(today.starts[0]!.today, true);
  }
  const extra = roundScanOutcome(round({ current: null, next: "2026-12-10" }), "2026-12-03");
  assert.equal(extra.kind, "start");
  if (extra.kind === "start") assert.equal(extra.starts[0]!.today, false, "Starta en extra rond?");
  // Without the day nothing is offered (the server always gives it).
  assert.deepEqual(roundScanOutcome(round({ current: { date: "2026-12-03", state: "due" } }), ""), { kind: "none" });
});

test("a round's own label: a paused round, a missing form and an ended round say so", () => {
  assert.deepEqual(roundScanOutcome(round({ active: false, started: [{ date: "2026-12-03", taskId: "t1" }] }), "2026-12-03"), { kind: "paused" });
  assert.deepEqual(roundScanOutcome(round({ active: false, templateMissing: true }), "2026-12-03"), { kind: "blocked", notice: "Formuläret är borttaget" });
  assert.deepEqual(roundScanOutcome(round({ templateMissing: true, templateUnpublished: true, current: { date: "2026-12-03", state: "due" } }), "2026-12-03"), { kind: "blocked", notice: "Formuläret är inte publicerat" });
  assert.deepEqual(roundScanOutcome(round({ current: null, next: null }), "2026-12-03"), { kind: "none" });
  assert.match(ROUND_SCAN_PAUSED, /^Ronden är pausad\./);
  assert.equal(ROUND_SCAN_NONE, "Ronden har inga fler tillfällen.");
});

test("Skanna follows only this server's own /r/ and /p/ addresses", () => {
  const origin = "https://app.example.test";
  assert.equal(workflowScanTarget("https://app.example.test/r/round_1", origin), "/r/round_1");
  assert.equal(workflowScanTarget("  https://app.example.test/p/Place-9  ", origin), "/p/Place-9");
  for (const foreign of [
    "https://evil.example.test/r/round_1", "http://app.example.test/r/round_1", "https://app.example.test:8443/r/round_1",
    "https://user:pw@app.example.test/r/round_1", "https://app.example.test/r/round_1?next=https://evil.test", "https://app.example.test/r/round_1#x",
    "https://app.example.test/r/", "https://app.example.test/r/a/b", "https://app.example.test/x/round_1", "https://app.example.test/r/round%2F1",
    "/r/round_1", "javascript:alert(1)", "WIFI:S:net;T:WPA;P:secret;;", "", `https://app.example.test/r/${"a".repeat(101)}`,
  ]) assert.equal(workflowScanTarget(foreign, origin), null, foreign);
  assert.equal(workflowScanTarget("https://app.example.test/r/x", ""), null, "no origin, nothing followed");
  assert.equal(SCAN_FOREIGN_TEXT, "Koden hör inte till Workflow");
  assert.equal(SCAN_NO_CAMERA_TEXT, "Kameran är inte tillgänglig. Du kan också skanna med telefonens kamera.");
});

test("Avsluta driftronden: the round's work order is running until its period's last day", () => {
  const order = { kind: "WORK_ORDER", status: "IN_PROGRESS", roundScheduleId: "s1", roundOccurrence: null, dueDate: "2031-12-02" };
  assert.equal(roundPeriodRunning(order, "2026-12-03"), true);
  assert.equal(roundPeriodRunning({ ...order, dueDate: "2026-12-03" }, "2026-12-03"), true, "the last day itself still runs");
  assert.equal(roundPeriodRunning({ ...order, dueDate: "2026-12-02" }, "2026-12-03"), false, "over: the ordinary Färdigställ");
  assert.equal(roundPeriodRunning({ ...order, status: "COMPLETED" }, "2026-12-03"), false);
  assert.equal(roundPeriodRunning({ ...order, status: "CANCELLED" }, "2026-12-03"), false);
  assert.equal(roundPeriodRunning({ ...order, roundOccurrence: "2026-12-03" }, "2026-12-03"), false, "a 0.24.0 work order for one day");
  assert.equal(roundPeriodRunning({ ...order, roundScheduleId: null }, "2026-12-03"), false, "no round");
  assert.equal(roundPeriodRunning({ ...order, kind: "FORM" }, "2026-12-03"), false);
  assert.equal(roundPeriodRunning({ ...order, dueDate: "" }, "2026-12-03"), false);
  assert.equal(roundEndQuestion("2031-12-02"), "Ronden gäller till och med 2 dec 2031. Vill du avsluta den i dag?");
  assert.match(roundEndRefusal("2031-12-02"), /^Ronden gäller till och med 2 dec 2031\. Välj Avsluta driftronden/);
});

test("Avsluta driftronden: the period ends today, never before its start or an occurrence already registered", () => {
  assert.equal(roundEndDay({ from: "2026-01-01", to: "2030-12-31" }, "2026-12-03"), "2026-12-03");
  assert.equal(roundEndDay({ from: "2027-01-01", to: "2030-12-31" }, "2026-12-03"), "2027-01-01", "a period not begun ends on its first day");
  assert.equal(roundEndDay({ from: "2026-01-01", to: "2030-12-31" }, "2026-12-03", ["2026-11-30", "2026-12-05", "bad"]), "2026-12-05", "one started ahead keeps its day");
});

test("Skanna is a tab and a tile each person may add (Cloud only), and a row first in Mer", () => {
  assert.ok((TAB_KEYS as readonly string[]).includes("scan"));
  assert.ok((HOME_TILE_KEYS as readonly string[]).includes("scan"));
  assert.ok(!(DEFAULT_TABS as readonly string[]).includes("scan"), "nobody's bar changes by itself");
  assert.ok(!(DEFAULT_HOME_TILES as readonly string[]).includes("scan"));
  assert.equal(TAB.scan.label, "Skanna");
  assert.equal(TAB.scan.view, "scan");
  assert.equal(HOME_TILE.scan.view, "scan");
  assert.deepEqual(normalizeNativeLayout({ home: ["scan"], tabs: ["home", "scan"] }), { home: ["scan"], tabs: ["home", "scan"] });
  const access = { memberRole: "MEMBER" as const, workflowPermissions: defaultWorkflowPermissionProfile() };
  assert.ok(nativeLayoutAllowed(access).allowedTabs.includes("scan"));
  assert.ok(nativeLayoutAllowed(access).allowedHome.includes("scan"));
  assert.ok(!nativeLayoutAllowed({ ...access, localStorageMode: true }).allowedTabs.includes("scan"), "not in Local");
  assert.ok(!nativeLayoutAllowed({ ...access, demo: true }).allowedHome.includes("scan"), "not in the demo");
  assert.ok(!nativeLayoutAllowed(null).allowedTabs.includes("scan"));
  assert.equal(NATIVE_MORE_SCAN_ROW.href, SCAN_VIEW_HREF);
  assert.equal(SCAN_VIEW_HREF, "/?view=scan");
  assert.equal(nativeMoreSections([], { scan: true })[0]!.rows[0]!.key, "scan");
  assert.ok(!nativeMoreSections([], {}).flatMap((section) => section.rows).some((row) => row.key === "scan"));
  assert.match(text("components/app-shell.tsx"), /scan: Boolean\(user\) && !user\?\.localStorageMode && !demo,/);
});

test("the home screen icon's shortcuts: Skanna first, Driftronder after the others", () => {
  const manifest = text("app/manifest.webmanifest/route.ts");
  const names = [...manifest.matchAll(/\{ name: "([^"]+)", url: ([^}]+) \}/g)].map((match) => match[1]);
  assert.deepEqual(names, ["Skanna", "Uppgifter", "Ny uppgift", "Tid", "Driftronder"]);
  assert.match(manifest, /\{ name: "Skanna", url: SCAN_VIEW_HREF \}/);
  assert.match(manifest, /\{ name: "Driftronder", url: "\/\?view=rounds" \}/);
});

test("the round's own address and pages: a safe id, the login with returnTo, then the round", () => {
  assert.equal(roundLabelPath("r 1"), "/r/r%201");
  assert.equal(roundScanHref("r1"), "/?view=round_scan&roundId=r1");
  assert.equal(VIEW_LABEL.round_scan, "Skannad rond");
  assert.equal(VIEW_LABEL.scan, "Skanna");
  assert.deepEqual(breadcrumbTrail({ view: "round_scan", params: { roundId: "r1" } }).map((crumb) => crumb.label), ["Översikt", "Driftronder", "Skannad rond"]);
  const page = text("app/r/[id]/page.tsx");
  assert.match(page, /\/\^\[A-Za-z0-9_-\]\{1,100\}\$\/\.test\(id\)/, "the id is checked before anything else");
  assert.match(page, /redirect\(`\/login\?returnTo=\$\{encodeURIComponent\(roundLabelPath\(safe\)\)\}`\)/);
  assert.match(page, /redirect\(roundScanHref\(safe\)\)/);
  assert.match(text("app/page.tsx"), /"round_scan",\n\s+"scan",/);
  assert.match(text("features/kfid/workspace.tsx"), /"round_paper", "round_scan", "scan", "project_planning"/, "Cloud only");
});

test("the round's QR code has the place code's checks, and the scan read stays a read", () => {
  const qr = text("app/api/rounds/qr/route.ts");
  for (const check of [/requireCloudStorage\(ctx\)/, /requireModule\(ctx, "rounds"\)/, /canReadRounds\(ctx\.admin, ctx\.workflowPermissions\)/, /readableRoundId\(ctx, id\)/, /absoluteUrl\(roundLabelPath\(round\)\)/])
    assert.match(qr, check);
  const server = text("lib/kfid/rounds-server.ts");
  assert.match(server, /export async function readableRoundId[\s\S]*?loadReadableSchedules\(ctx, \[roundId\]\)/);
  assert.match(server, /export async function loadRoundScan[\s\S]*?loadScheduleViews\(ctx, today, \{ deviations: false, ids: \[roundId\] \}\)/, "only a round the person may see");
  const scanRead = server.slice(server.indexOf("export async function loadRoundScan"), server.indexOf("export async function loadRoundPaper"));
  assert.doesNotMatch(scanRead, /\.create\(|\.update|\.upsert|startRound/, "the scan creates nothing");
  assert.match(text("app/api/form-schedules/route.ts"), /params\.get\("scan"\)\) return NextResponse\.json\(await loadRoundScan\(ctx, identifier\.parse/);
  const page = text("features/workflow/round-scan.tsx");
  assert.match(page, /action: "start_round", scheduleId: data\.round\.id, occurrence: date/, "Starta is Driftronder's Starta");
});

test("every Cloud round has the QR button and row; the sheet has the round's own label first", () => {
  const rounds = text("features/workflow/form-rounds.tsx");
  assert.match(rounds, /labels=\{backend === cloudRoundsBackend \? roundLabelsHref\(schedule\.id\) : null\}/);
  assert.match(rounds, /const labels = own && backend === cloudRoundsBackend \? roundLabelsHref\(own\.id\) : null;/);
  assert.doesNotMatch(rounds, /holder\?\.facilityId \? roundLabelsHref/);
  const sheet = text("features/workflow/place-labels.tsx");
  assert.match(sheet, /\/api\/rounds\/qr\?id=\$\{encodeURIComponent\(round\.id\)\}/);
  assert.ok(sheet.indexOf('data-testid={print ? undefined : "round-label"}') < sheet.indexOf('data-testid={print ? undefined : "place-label"}'), "the round's label comes first");
  assert.match(text("lib/kfid/rounds-server.ts"), /where: holder \? roundWhereLabel\(holder\) : ""/, "Var: the place, or the machine and its place");
});

test("Avsluta driftronden is wired: the server refuses without the flag and ends the round in the save's transaction", () => {
  const route = text("app/api/workflow-tasks/route.ts");
  assert.match(route, /endRound: z\.literal\(true\)\.optional\(\)/);
  assert.match(route, /const endingRound = await roundEndOnSave\(ctx, current, task, Boolean\(input\.endRound\), swedishDayKey\(now\)\);\n\s+if \(endingRound\) task\.dueDate = endingRound\.dueDate;/);
  assert.match(route, /if \(endingRound\) await stopRound\(tx, ctx\.organizationId, endingRound\.scheduleId, ctx\.user\.id\);/);
  // Ronden pågår still comes first, and the period is shortened before the holder's checks read it.
  assert.ok(route.indexOf("roundRunningRefusal(ctx.organizationId, current.id)") < route.indexOf("roundEndOnSave("));
  assert.ok(route.indexOf("roundEndOnSave(") < route.indexOf("await assertRoundHolder("));
  const server = text("lib/kfid/rounds-server.ts");
  assert.match(server, /if \(!endRound\) throw new ApiError\(409, roundEndRefusal\(running\.dueDate \?\? ""\)\);/);
  assert.match(server, /await requireRoundEnd\(ctx, running\.roundScheduleId!\);/);
  const editor = text("features/workflow/workflow-task-editor.tsx");
  assert.match(editor, /const doneWord = roundPeriodOpen \? "Avsluta driftronden"/);
  assert.match(editor, /if \(roundPeriodOpen\) \{ setEndRoundOpen\(true\); return; \}/);
  assert.match(editor, /save\("COMPLETED", null, \{ endRound: true, quiet: true \}\)/);
  assert.match(editor, /signHidden=\{roundPeriodOpen\}/);
  assert.match(text("features/demo/demo-backend.ts"), /if \(input\.endRound !== true\) throw new DemoError\(409, roundEndRefusal/);
});
