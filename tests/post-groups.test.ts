import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  appendPositions, cleanGroupSettings, groupChannels, groupNameProblem, groupPostDefaults, groupSettingsProblem, groupState, GROUP_POSTS_MAX, inheritedChanges, inOrder, mergePlan,
  reorderTimes, respreadByRhythm, splitPlan, type GroupShared,
} from "../lib/schedule/groups";
import { confirmQueue, DEFAULT_RHYTHM, spreadQueue, withStartDay } from "../lib/schedule/rhythm";
import { autoPublishDecision, keyIsOn, keyRuleFor, keyRuleProblem, keyRulesOf, ruleOf, OFF_RULE } from "../lib/content-assignments/auto-publish";
import { swedishDayKey, toSwedishDateTimeInput } from "../lib/swedish-time";

// Grupper av inlägg (2026-12-01): the group's name, its shared settings that posts follow until changed, the spread by the
// rhythm, the order after a drop, Slå ihop and Dela upp – and the automatic approval set on each API key.
// 2026-11-16 is a Monday; in November Swedish time is UTC+1, so 08:00 is 07:00Z.

const at = (iso: string) => new Date(iso);
const shared: GroupShared = { toFacebook: true, toInstagram: false, toLinkedIn: false, hashtags: "#el", link: null, campaignLinks: true, aiGenerated: false };

test("a group needs a name, a rhythm, a channel and a safe link", () => {
  assert.equal(groupNameProblem("  "), "Skriv ett namn på gruppen.");
  assert.match(groupNameProblem("x".repeat(81)) ?? "", /högst 80/);
  assert.equal(groupNameProblem("Tips i december"), null);
  const settings = { ...shared, name: "Tips", ...DEFAULT_RHYTHM };
  assert.equal(groupSettingsProblem(settings), null);
  assert.equal(groupSettingsProblem({ ...settings, weekdays: [] }), "Välj minst en veckodag.");
  assert.match(groupSettingsProblem({ ...settings, toFacebook: false }) ?? "", /Välj Facebook/);
  assert.match(groupSettingsProblem({ ...settings, link: "javascript:alert(1)" }) ?? "", /https/);
  const clean = cleanGroupSettings({ ...settings, name: "  Tips  ", hashtags: "el, #Solceller", link: "  ", weekdays: [4, 0, 4] });
  assert.deepEqual([clean.name, clean.hashtags, clean.link, clean.weekdays], ["Tips", "#el #Solceller", null, [0, 4]]);
  assert.deepEqual(groupChannels({ toFacebook: true, toInstagram: false, toLinkedIn: true }), ["facebook", "linkedin"]);
});

test("a post follows the group's new settings only where it still has the group's old value", () => {
  const after = { ...shared, hashtags: "#solceller", toLinkedIn: true, aiGenerated: true };
  // Untouched post: follows every changed field.
  assert.deepEqual(inheritedChanges(shared, shared, after), { toLinkedIn: true, hashtags: "#solceller", aiGenerated: true });
  // A post with its own hashtags keeps them; the other changes follow.
  assert.deepEqual(inheritedChanges({ ...shared, hashtags: "#eget" }, shared, after), { toLinkedIn: true, aiGenerated: true });
  // Nothing changed in the group: nothing changes in the post.
  assert.deepEqual(inheritedChanges({ ...shared, hashtags: "#eget" }, shared, shared), {});
  // A link: null and "" are the same "no link".
  assert.deepEqual(inheritedChanges(shared, shared, { ...shared, link: "https://example.se/" }), { link: "https://example.se/" });
});

test("a new post in the group starts with the group's channels, hashtags, link and look", () => {
  const defaults = groupPostDefaults({ ...shared, link: "https://example.se/", template: "black", logoVariant: "onDark", logoSize: null, logoPlate: null });
  assert.deepEqual(defaults, { toFacebook: true, toInstagram: false, toLinkedIn: false, hashtags: "#el", link: "https://example.se/", campaignLinks: true, aiGenerated: false, template: "black", logoVariant: "onDark" });
});

test("Schemalägg with ticked posts spreads them by the group's rhythm, never in another post's slot, and only at the times the admin saw", () => {
  const now = at("2026-11-17T10:00:00Z"); // Tuesday
  const plan = spreadQueue(["b", "a", "c"], { weekdays: [1, 3], time: "12:00" }, { now, taken: [at("2026-11-19T11:30:00Z")], fromDay: "2026-11-18" });
  assert.ok(!("error" in plan));
  assert.deepEqual(plan.map((entry) => [entry.postId, swedishDayKey(entry.at), toSwedishDateTimeInput(entry.at).slice(11)]), [
    ["b", "2026-11-24", "12:00"], ["a", "2026-11-26", "12:00"], ["c", "2026-12-01", "12:00"],
  ], "Thursday the 19th is taken by another post; Tuesday and Thursday at 12:00 from the 18th");
  const shown = plan.map((entry) => ({ postId: entry.postId, at: toSwedishDateTimeInput(entry.at) }));
  assert.ok(!("error" in confirmQueue(shown, { weekdays: [1, 3], time: "12:00" }, { now, taken: [at("2026-11-19T11:30:00Z")], fromDay: "2026-11-18" })));
  assert.ok("error" in confirmQueue(shown, { weekdays: [1, 3], time: "12:00" }, { now, taken: [at("2026-11-24T11:00:00Z")], fromDay: "2026-11-18" }), "a slot taken since: nothing is scheduled");
});

test("after a drop the group's own times are given out again in the new order; posts without a time keep none", () => {
  const posts = [
    { id: "a", position: 0, at: at("2026-11-18T07:00:00Z") },
    { id: "b", position: 1, at: at("2026-11-20T07:00:00Z") },
    { id: "c", position: 2, at: null },
    { id: "d", position: 3, at: at("2026-11-23T07:00:00Z") },
  ];
  const plan = reorderTimes(["d", "a", "c", "b"], posts);
  assert.ok(!("error" in plan));
  assert.deepEqual(plan.positions, [{ id: "d", position: 0 }, { id: "a", position: 1 }, { id: "c", position: 2 }, { id: "b", position: 3 }]);
  assert.deepEqual(plan.moved.map((entry) => [entry.id, entry.at.toISOString()]), [
    ["d", "2026-11-18T07:00:00.000Z"], ["a", "2026-11-20T07:00:00.000Z"], ["b", "2026-11-23T07:00:00.000Z"],
  ], "the same three times, no new slot");
  assert.deepEqual(reorderTimes(["a", "b", "c", "d"], posts), { positions: [{ id: "a", position: 0 }, { id: "b", position: 1 }, { id: "c", position: 2 }, { id: "d", position: 3 }], moved: [] });
  assert.ok("error" in reorderTimes(["a", "b", "c"], posts), "a post missing: the group changed");
  assert.ok("error" in reorderTimes(["a", "a", "b", "c"], posts));
  assert.ok("error" in reorderTimes(["a", "b", "c", "x"], posts), "a post of another group");
});

test("the group's order is its positions, then the planned time", () => {
  const ordered = inOrder([{ id: "x", position: 1, at: null }, { id: "y", position: 0, at: at("2026-11-20T07:00:00Z") }, { id: "z", position: 1, at: at("2026-11-18T07:00:00Z") }]);
  assert.deepEqual(ordered.map((post) => post.id), ["y", "z", "x"]);
  assert.deepEqual(appendPositions([{ id: "a", position: 0 }, { id: "b", position: 4 }], ["b", "c", "d"]), [{ id: "c", position: 5 }, { id: "d", position: 6 }], "new posts join last; posts already in the group stay");
});

test("Slå ihop: one group, ordered by the planned times, into the group with the most posts", () => {
  const small = { id: "g1", createdAt: at("2026-11-01T00:00:00Z"), posts: [{ id: "a", position: 0, at: at("2026-11-25T07:00:00Z") }] };
  const big = { id: "g2", createdAt: at("2026-11-05T00:00:00Z"), posts: [{ id: "b", position: 0, at: at("2026-11-18T07:00:00Z") }, { id: "c", position: 1, at: null }] };
  const plan = mergePlan([small, big], [{ id: "d", position: 0, at: at("2026-11-20T07:00:00Z") }]);
  assert.ok(!("error" in plan));
  assert.equal(plan.target, "g2");
  assert.deepEqual(plan.order, ["b", "d", "a", "c"], "by time; the one without a time last");
  assert.ok("error" in mergePlan([small], []), "one group alone has nothing to merge");
  assert.ok(!("error" in mergePlan([small], [{ id: "e", position: 0, at: null }])), "a group and a loose post");
  assert.ok("error" in mergePlan([], [{ id: "e", position: 0, at: null }]));
  const many = Array.from({ length: GROUP_POSTS_MAX }, (_, index) => ({ id: `p${index}`, position: index, at: null }));
  assert.ok("error" in mergePlan([{ ...big, posts: many }], [{ id: "extra", position: 0, at: null }]), "never more than the group's ceiling");
});

test("Dela upp: ticked posts leave their group; a group whose every post is ticked is dissolved", () => {
  const groups = [{ id: "g1", postIds: ["a", "b"] }, { id: "g2", postIds: ["c", "d", "e"] }];
  assert.deepEqual(splitPlan(groups, ["a", "b", "d", "x"]), { dissolve: ["g1"], out: ["d"] });
  assert.deepEqual(splitPlan(groups, ["x"]), { dissolve: [], out: [] });
});

test("a new rhythm moves the group's planned posts to its next free times, in order", () => {
  const now = at("2026-11-17T10:00:00Z");
  const spread = respreadByRhythm(["a", "b"], { weekdays: [4], time: "17:00" }, { now, taken: [at("2026-11-20T16:30:00Z")] });
  assert.ok(!("error" in spread));
  assert.deepEqual(spread.map((entry) => [entry.id, entry.at.toISOString()]), [["a", "2026-11-27T16:00:00.000Z"], ["b", "2026-12-04T16:00:00.000Z"]]);
  assert.deepEqual(respreadByRhythm([], DEFAULT_RHYTHM), []);
});

test("the group's state: waiting first, then planned, failed, all published, else drafts", () => {
  assert.equal(groupState([{ status: "draft" }], [{ status: "scheduled" }, { status: "needs_approval" }]), "waiting");
  assert.equal(groupState([{ status: "draft" }], [{ status: "scheduled" }]), "scheduled");
  assert.equal(groupState([{ status: "draft" }], [{ status: "failed" }]), "failed");
  assert.equal(groupState([{ status: "published" }, { status: "published" }], [{ status: "published" }]), "published");
  assert.equal(groupState([{ status: "draft" }], []), "draft");
  assert.equal(groupState([], []), "draft");
});

test("Får publicera inlägg utan godkännande is set on each key: its own channels and caps; an old key keeps the company's", () => {
  const rule = ruleOf({ enabled: true, channels: ["linkedin"], keyIds: ["k1", "k2"], caps: { linkedin: { day: 1, week: 3 } }, keyRules: { k2: { channels: ["facebook"], caps: { facebook: { day: 2, week: 5 } } }, bad: { channels: ["myspace"] } }, stoppedAt: null, updatedAt: new Date() });
  assert.deepEqual(Object.keys(rule.keyRules ?? {}), ["k2"], "an unreadable key rule is left out");
  assert.deepEqual(keyRuleFor(rule, "k1"), { channels: ["linkedin"], caps: { linkedin: { day: 1, week: 3 } } });
  assert.deepEqual(keyRuleFor(rule, "k2").channels, ["facebook"]);
  assert.equal(keyIsOn(rule, "k2"), true);
  assert.equal(keyIsOn(rule, "k3"), false);
  assert.equal(keyIsOn({ ...rule, stoppedAt: "2026-12-01T10:00:00Z" }, "k2"), false);
  const decide = (keyId: string, platform: string, counts = { day: 0, week: 0 }) => autoPublishDecision({ rule, requested: true, principal: { kind: "API", keyId, scopes: ["posts:autopublish"] }, platform, counts }).auto;
  assert.equal(decide("k2", "facebook"), true);
  assert.equal(decide("k2", "linkedin"), false, "k2's own channels, not the company's");
  assert.equal(decide("k1", "linkedin"), true);
  assert.equal(decide("k2", "facebook", { day: 2, week: 2 }), false, "k2's own day cap");
  assert.deepEqual(keyRulesOf(null), {});
  assert.equal(OFF_RULE.enabled, false);
  assert.equal(keyRuleProblem({ on: true, channels: [], caps: {} }), "Välj minst en kanal.");
  assert.match(keyRuleProblem({ on: true, channels: ["linkedin"], caps: { linkedin: { day: 0, week: 3 } } }) ?? "", /tak/);
  assert.equal(keyRuleProblem({ on: true, channels: ["linkedin"], caps: { linkedin: { day: 1, week: 3 } } }), null);
  assert.equal(keyRuleProblem({ on: false, channels: [], caps: {} }), null, "turning it off needs nothing");
});

test("the migration makes every series a group with the same id, its posts joining in order, and copies the rule onto each key", () => {
  const sql = readFileSync("prisma/migrations/20261202100000_post_groups/migration.sql", "utf8");
  assert.match(sql, /CREATE TABLE "PostGroup"/);
  assert.match(sql, /FOREIGN KEY \("groupId", "organizationId"\) REFERENCES "PostGroup"\("id", "organizationId"\)/, "a post and its group are always the same company");
  assert.match(sql, /INSERT INTO "PostGroup"[\s\S]*FROM "ContentSeries" s/);
  assert.match(sql, /SET "groupId" = i\."seriesId", "groupPosition" = i\."position"[\s\S]*p\."organizationId" = s\."organizationId"/);
  assert.match(sql, /"keyRules" = COALESCE/);
  assert.equal(/\b(DROP|TRUNCATE|DELETE FROM)\b/i.test(sql.replace(/^--.*$/gm, "")), false, "additive: the old tables stay");
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  assert.match(schema, /model PostGroup \{[\s\S]*?@@unique\(\[id, organizationId\]\)/);
  assert.match(schema, /group\s+PostGroup\?\s+@relation\(fields: \[groupId, organizationId\], references: \[id, organizationId\], onDelete: NoAction\)/);
});

test("the posts page has no Ny serie, I tur och ordning, Ändra rytm or Uppdrag via API; the setting is on each key", () => {
  const page = readFileSync("features/meta/posts-page.tsx", "utf8");
  for (const gone of ["post-series-new", "post-queue-new", "SeriesPage", "QueuePage", "AutoPublishSettings", "Ändra rytm"]) assert.equal(page.includes(gone), false, gone);
  assert.match(page, /keepScroll/, "opening a post keeps the page where it is");
  assert.match(page, /scroll: false/);
  assert.match(page, /DISCARD_QUESTION/, "Nytt inlägg asks before unsaved changes are lost");
  assert.match(page, /useUnsavedGuard\(dirty && !locked, confirm\)/, "another post asks too");
  assert.match(page, /notice\(active \? "Sparat\. Ändringen behöver godkännas – tryck Godkänn\." : "Sparat"\)/);
  const list = readFileSync("features/schedule/scheduled-list.tsx", "utf8");
  assert.equal(list.includes("Ändra rytm"), false, "no rhythm button in Schemalagt's header");
  // 2026-12-03: no Schemalagt panel on Inlägg – one line at the top, Avbryt markerade in the tree's head row, the open post's
  // publication acted on in its own row, and Lista | Kalender in the header.
  assert.equal(page.includes("<ScheduledPanel"), false, "no Schemalagt panel on Inlägg");
  assert.match(page, /<ScheduleLine /);
  assert.match(page, /data-testid="posts-cancel-marked"[^\n]*Avbryt markerade/);
  assert.match(page, /<ScheduleItemButtons item=\{item\} actions=\{actions\} id=\{\(name\) => `post-schedule-\$\{name\}`\}/);
  assert.match(page, /visa=kalender/);
  assert.match(readFileSync("features/schedule/schedule-actions.tsx", "utf8"), /action: "cancel-many"/);
  // A publication keeps its own channels when the post changes (the bug of 2026-12-03): only Godkänn takes the post's anew.
  const server = readFileSync("lib/schedule/server.ts", "utf8");
  const changed = server.slice(server.indexOf("export async function postChanged"), server.indexOf("export async function approveScheduled"));
  assert.equal(/channels:/.test(changed), false, "postChanged never writes the post's channels onto a publication");
  const keys = readFileSync("features/integrations/integration-keys.tsx", "utf8");
  assert.match(keys, /<KeyAutoPublish keyId=\{key\.id\} \/>/);
  // The group's posts use the shared drag and drop (#84, components/sortable-list.tsx): mouse, finger and keyboard, read aloud in Swedish.
  const sortable = readFileSync("features/schedule/post-groups.tsx", "utf8");
  // Filmer (2026-12-20) uses the same list as the variant video: `post-group-…` and `video-group-…`.
  assert.match(sortable, /<SortableList id=\{`\$\{variant\}-group-/);
  assert.match(sortable, /variant = "post"/, "the posts' list is the default");
  const films = readFileSync("features/youtube/videos-page.tsx", "utf8");
  assert.match(films, /<SortableGroupPosts variant="video"/, "Filmer drags with the same list");
  assert.match(films, /<GroupBar variant="video"/);
  assert.match(films, /<GroupScheduleDialog variant="video"/);
  assert.match(films, /<ScheduleLine /);
  assert.equal(films.includes("<ScheduledPanel"), false, "no Schemalagt panel on Filmer either");
  for (const action of ["video-group-schedule", "video-group-settings", "video-group-reorder", "video-group-split", "video-group-merge", "video-group-cancel"]) assert.ok(readFileSync("lib/api-handlers/schedule.ts", "utf8").includes(`"${action}"`), action);
  assert.match(sortable, /useSortableItem\(id,/);
  assert.match(sortable, /GripVertical/);
  const shared = readFileSync("components/sortable-list.tsx", "utf8");
  assert.match(shared, /useSensor\(PointerSensor, \{ activationConstraint: \{ distance: 4 \} \}\)/);
  assert.match(shared, /useSensor\(KeyboardSensor/);
  assert.match(shared, /onDragStart: \(\{ active \}\) => `Lyfte/, "announcements in Swedish");
  const handler = readFileSync("lib/api-handlers/schedule.ts", "utf8");
  for (const gone of ["series-create", "series-posts", "queue-schedule"]) assert.equal(handler.includes(gone), false, gone);
  for (const action of ["group-schedule", "group-settings", "group-reorder", "group-split", "group-merge", "group-cancel", "cancel-many"]) assert.ok(handler.includes(`"${action}"`), action);
  assert.match(handler, /action: z\.literal\("group-schedule"\)[^\n]*\n[^\n]*confirm: z\.literal\(true\)/, "Schemalägg for a group is the admin's approval");
});

test("Varannan dag: reels at 24, 26 and 28 Dec at 21:00 set to every other day from 24 Dec at 21:00 keep exactly their times", () => {
  // 2026-12-20: the group's own times are not taken (the respread leaves them out), so the same rhythm moves nothing.
  const now = at("2026-12-20T12:00:00Z");
  const reels = [at("2026-12-24T20:00:00Z"), at("2026-12-26T20:00:00Z"), at("2026-12-28T20:00:00Z")];
  const rhythm = withStartDay({ weekdays: [0, 1, 2, 3, 4, 5, 6], time: "21:00", everyDays: 2, startDay: null }, { previous: { weekdays: [2, 4, 6], time: "21:00" }, firstPlanned: reels[0], now });
  assert.equal(rhythm.startDay, "2026-12-24", "the start is the group's first planned day");
  const spread = respreadByRhythm(["r1", "r2", "r3"], rhythm, { now, taken: [at("2026-12-25T09:00:00Z")] });
  assert.ok(!("error" in spread));
  assert.deepEqual(spread.map((entry) => entry.at.toISOString()), reels.map((one) => one.toISOString()));
  assert.ok(spread.every((entry, index) => entry.at.getTime() === reels[index].getTime()), "no reel moves");
  // Var tredje dag from the same start moves the second and the third.
  const third = respreadByRhythm(["r1", "r2", "r3"], { ...rhythm, everyDays: 3 }, { now });
  assert.ok(!("error" in third));
  assert.deepEqual(third.map((entry) => entry.at.toISOString()), ["2026-12-24T20:00:00.000Z", "2026-12-27T20:00:00.000Z", "2026-12-30T20:00:00.000Z"]);
  assert.deepEqual(respreadByRhythm(Array.from({ length: 30 }, (_, index) => `r${index}`), { ...rhythm, everyDays: 14 }, { now }), { error: "Det finns inte tillräckligt många tider inom ett år. Välj färre dagar mellan publiceringarna." });
});
