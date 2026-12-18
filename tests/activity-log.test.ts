import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { administrationKind, administrationKinds, administrationNeedles, administrationPageOf, administrationText } from "../lib/activity-log/administration-words";
import { activityHref, activityQuery, activitySince, activityWords, actorName, EMPTY_ACTIVITY_QUERY, groupActivity, type ActivityRow } from "../lib/activity-log/model";
import { securityDetailText, securityMatches, syncDetailText } from "../lib/activity-log/security-words";
import { pageRequest } from "../lib/paged-list";

const read = (file: string) => readFileSync(file, "utf8");
const row = (id: string, change: Partial<ActivityRow> = {}): ActivityRow => ({ id, title: "Inloggning", detail: "Lösenord", person: "Anna", actor: null, client: "Chrome på Windows", at: "2026-12-14T08:00:00.000Z", ...change });

test("the log's details in plain Swedish: counts and the settings' own names, never the stored code", () => {
  const raw = "ej-klar ok=4 fel=0 ejprovad=5 saknas=7 kopior=0 stripe.secretKey,google.clientId";
  assert.equal(syncDetailText(raw), "Inte klart: 4 fungerar, 5 inte provade, 7 saknas. Behöver åtgärd: Stripe – hemlig nyckel, Google – klient-id");
  assert.equal(syncDetailText("klar ok=12 fel=0 ejprovad=0 saknas=0 kopior=1"), "Allt synkroniserat: 12 fungerar, 1 kopia skriven");
  assert.equal(syncDetailText("stoppad ok=0 fel=2 ejprovad=0 saknas=0 kopior=0"), "Stoppad: 2 fungerar inte");
  // The log keeps 120 characters: a name cut in half is not shown, only that there are more.
  const cut = `${raw},google.clientSecret,openai.apiKey,azure.apiKey,smtp.password,scb.apiKey`.slice(0, 120);
  assert.equal(cut.length, 120);
  assert.match(syncDetailText(cut), / med flera$/);
  assert.doesNotMatch(syncDetailText(cut), /=|\w\.\w/);
  assert.equal(syncDetailText("något annat"), "något annat", "another text is left as it is");
  assert.equal(securityDetailText("central_key_saved", "smtp.password"), "E-post – SMTP-lösenord");
  assert.equal(securityDetailText("login_ok", "password+totp"), "Lösenord och kod");
  assert.equal(securityDetailText("login_failed", "Fel lösenord"), "Fel lösenord");
});

test("the search finds what is shown: the type's name as a whole type, a detail by its shown text", () => {
  const kinds = [{ type: "login_ok", detail: "password" }, { type: "login_ok", detail: "google" }, { type: "login_failed", detail: "Fel lösenord" }, { type: "central_sync_run", detail: "ej-klar ok=4 fel=0 ejprovad=5 saknas=7 kopior=0" }];
  assert.deepEqual(securityMatches(kinds, "inloggning"), [{ type: { in: ["login_ok", "login_failed"] } }]);
  assert.deepEqual(securityMatches(kinds, "google"), [{ type: "login_ok", detail: { in: ["google"] } }]);
  assert.deepEqual(securityMatches(kinds, "lösenord").map((match) => "detail" in match ? match.detail.in[0] : ""), ["password", "Fel lösenord"]);
  assert.deepEqual(securityMatches(kinds, "saknas"), [{ type: "central_sync_run", detail: { in: [kinds[3].detail] } }]);
  assert.deepEqual(securityMatches(kinds, "kopior"), [], "what is not shown is not found");
});

test("the same event in a row is one group; only neighbours, and the order is kept", () => {
  const groups = groupActivity([row("1"), row("2", { at: "2026-12-13T08:00:00.000Z" }), row("3", { person: "Bo" }), row("4"), row("5", { client: "Safari på Mac" })]);
  assert.deepEqual(groups.map((group) => group.rows.map((item) => item.id)), [["1", "2"], ["3"], ["4"], ["5"]]);
  assert.deepEqual(groupActivity([]), []);
});

test("the choices go in the address and are read back; anything strange reads as no choice", () => {
  assert.equal(activityHref("/api/security?part=log", EMPTY_ACTIVITY_QUERY), "/api/security?part=log");
  const query = { q: "fel lösenord", type: "login_failed", person: "u1", period: "7" } as const;
  const href = activityHref("/api/security?part=log", query);
  assert.deepEqual(activityQuery(new URL(href, "http://x").searchParams), query);
  assert.equal(activityQuery(new URLSearchParams("period=999")).period, "");
  assert.equal(activityQuery(new URLSearchParams({ q: "x".repeat(500) })).q.length, 100);
  assert.deepEqual(activityWords("  Fel   Lösenord "), ["fel", "lösenord"]);
  assert.equal(activitySince("7", new Date("2026-12-14T12:00:00Z"))?.toISOString(), "2026-12-07T12:00:00.000Z");
  assert.equal(activitySince(""), null);
});

test("who did it: a name only for the people the viewer may see", () => {
  const names = new Map([["u1", "Anna"]]);
  assert.equal(actorName("u1", names), "Anna");
  assert.equal(actorName("u2", names), "administratör");
  assert.equal(actorName("operator:o1", names), "operatör");
  assert.equal(actorName("system:history-retention", names), "Workflow");
  assert.equal(actorName(null, names), null);
});

test("Administrationshistorik in words, gathered kinds, search and pages", () => {
  assert.equal(administrationText("invitation_create", "Förberedde inbjudan: a@b.invalid (MEMBER)"), "Förberedde inbjudan: a@b.invalid (Medarbetare)");
  assert.equal(administrationText("person_erased", "En medarbetares personuppgifter raderades: {\"a\":1,\"b\":2}."), "En medarbetares personuppgifter raderades.");
  assert.equal(administrationText("central_store_sync", "Inte klart: stripe.secretKey (Saknas i kopian)."), "Inte klart: Stripe – hemlig nyckel (Saknas i kopian).");
  assert.equal(administrationKind("member_save").value, "users");
  assert.equal(administrationKind("central_store_sync").value, "keys");
  assert.equal(administrationKind("log_retention_setting").value, "history");
  assert.equal(administrationKind("something_new").label, "Övrigt");
  assert.deepEqual(administrationKinds(["something_new", "member_save"]).map((kind) => kind.value), ["users", "other"]);
  assert.ok(administrationNeedles("hemlig").contains.includes("stripe.secretKey"));
  assert.ok(administrationNeedles("medarbetare").contains.includes("(MEMBER)"));
  const events = Array.from({ length: 12 }, (_, index) => ({ id: `e${index}`, action: index % 2 ? "member_save" : "mail_settings", detail: `Händelse ${index}`, createdAt: `2026-12-${String(index + 1).padStart(2, "0")}T08:00:00.000Z` }));
  const now = new Date("2026-12-14T08:00:00Z");
  const page = administrationPageOf(events, EMPTY_ACTIVITY_QUERY, pageRequest(null, 5), now);
  assert.deepEqual([page.items[0].id, page.items.length, page.total, page.next], ["e11", 5, 12, "5"]);
  assert.equal(administrationPageOf(events, { ...EMPTY_ACTIVITY_QUERY, type: "users", period: "7" }, pageRequest(null, 5), now).total, 3);
  assert.deepEqual(administrationPageOf(events, { ...EMPTY_ACTIVITY_QUERY, q: "händelse 3" }, pageRequest(null, 5), now).items.map((item) => item.id), ["e3"]);
});

test("one log list for the four logs, read a page at a time; the server's checks come before the log", () => {
  for (const file of ["features/security/platform-security.tsx", "features/security/security-settings.tsx", "features/kfid/administration-users.tsx"]) assert.match(read(file), /<ActivityLogPanel /, file);
  assert.match(read("features/security/company-security.tsx"), /<ActivityLog /);
  const list = read("features/workflow/activity-log.tsx");
  assert.match(list, /<ListFilterBar /);
  assert.match(list, /<ShowMore always /);
  assert.match(list, /collapsible defaultCollapsed/);
  for (const [file, check] of [["app/api/superadmin/security/route.ts", "await superadmin();"], ["app/api/security/company/route.ts", "await admin();"], ["app/api/security/route.ts", "await signedIn();"], ["app/api/administration/route.ts", "await administrator();"]] as const) {
    const get = read(file).slice(read(file).indexOf("export async function GET"));
    assert.ok(get.indexOf(check) > 0 && get.indexOf(check) < get.indexOf('params.get("part") === "log"'), `${file}: the person is checked first`);
  }
  // What the viewer may see stands beside every choice, so a search can never reach outside it.
  assert.match(read("lib/security/security-log.ts"), /filters: Prisma\.SecurityEventWhereInput\[\] = \[scope\]/);
  assert.match(read("lib/activity-log/administration-server.ts"), /filters: Prisma\.AdministrationEventWhereInput\[\] = \[\{ organizationId \}\]/);
});
