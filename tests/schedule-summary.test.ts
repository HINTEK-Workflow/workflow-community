import assert from "node:assert/strict";
import test from "node:test";
import { calendarEntries, checkText, CHECK_LATE_MS, dueAt, failedText, groupNextText, groupSchedule, movedTo, nearWhen, nextLine, otherItems, POST_STATE_LABEL, postItem, postState, scheduleSummary, shortWhen, UPDATE_SAFE_TEXT, waitingText, whenText } from "../lib/schedule/summary";
import { postContentHash } from "../lib/schedule/model";
import type { ScheduledView } from "../lib/schedule/labels";

// Ärende #14 (2026-12-03): Schemalagt i korthet, the group's line from the same list, and that an update of Workflow never
// changes what was approved.

// Thursday 3 December 2026, 15:00 Swedish time.
const NOW = new Date("2026-12-03T14:00:00Z");
const item = (over: Partial<ScheduledView> & Pick<ScheduledView, "id">): ScheduledView => ({
  kind: "post", targetId: `post-${over.id}`, title: "Daglig tillsyn av truckar", status: "scheduled", runAt: "2026-12-03T20:00:00.000Z", nextAttemptAt: "2026-12-03T20:00:00.000Z",
  attempts: 0, channels: ["facebook", "instagram"], groupId: null, scheduledByName: "Anna Exempel", scheduledAt: "2026-12-01T10:00:00.000Z", lastError: null, result: null, publishedAt: null, ...over,
});

test("a time in the summary's words: i dag, i morgon, i går, else the weekday and the date", () => {
  assert.equal(whenText("2026-12-03T20:00:00Z", NOW), "i dag kl. 21:00");
  assert.equal(whenText("2026-12-04T07:00:00Z", NOW), "i morgon kl. 08:00");
  assert.equal(whenText("2026-12-02T20:00:00Z", NOW), "i går kl. 21:00");
  assert.equal(whenText("2026-12-08T20:00:00Z", NOW), "tisdag 8 december kl. 21:00");
  assert.equal(whenText("2027-01-05T20:00:00Z", NOW), "tisdag 5 januari 2027 kl. 21:00");
});

test("the summary names the next approved publication and counts what waits and what failed", () => {
  const items = [
    item({ id: "b", runAt: "2026-12-05T20:00:00.000Z", nextAttemptAt: "2026-12-05T20:00:00.000Z", title: "Senare" }),
    item({ id: "a" }),
    item({ id: "w", status: "needs_approval", runAt: "2026-12-03T15:00:00.000Z" }),
    item({ id: "f", status: "failed" }),
    item({ id: "p", status: "published", publishedAt: "2026-12-02T20:00:00.000Z" }),
  ];
  const summary = scheduleSummary(items);
  assert.equal(summary.next?.id, "a", "the earliest approved one, not the one that waits for approval");
  assert.deepEqual([summary.planned, summary.waiting, summary.failed, summary.running], [2, 1, 1, 0]);
  assert.equal(nextLine(summary, NOW), "Nästa: i kväll 21:00 · Daglig tillsyn av truckar · Facebook, Instagram");
  assert.equal(waitingText(1), "1 väntar på godkännande");
  assert.equal(failedText(2), "2 misslyckades");
  assert.equal(nextLine(scheduleSummary([]), NOW), "Inget väntar på att publiceras.");
  assert.equal(nextLine(scheduleSummary([item({ id: "w", status: "needs_approval" })]), NOW), "Inget publiceras förrän ändringarna är godkända.");
  // A retry is next at its new attempt, not at the time that has passed.
  const retry = item({ id: "r", attempts: 1, runAt: "2026-12-03T13:00:00.000Z", nextAttemptAt: "2026-12-03T14:15:00.000Z" });
  assert.equal(dueAt(retry).toISOString(), "2026-12-03T14:15:00.000Z");
  assert.equal(scheduleSummary([items[1], retry]).next?.id, "r");
});

test("a group (a queue) says what the list says: its own scheduled post, never another post's", () => {
  const group = { id: "kö", postIds: ["post-1", "post-2", "post-3"] };
  // The case of the issue: a post outside the queue is scheduled today 21:00, the queue's own posts are not.
  const outside = item({ id: "x", targetId: "post-truck" });
  assert.equal(groupNextText(groupSchedule(group, [outside]), NOW), "Inget schemalagt");
  // One of the queue's posts is scheduled: the queue says when, as the list does.
  const own = item({ id: "1", targetId: "post-2", groupId: "kö" });
  assert.equal(groupNextText(groupSchedule(group, [outside, own]), NOW), "Nästa: i kväll 21:00");
  // Known by its group alone (a post that just joined) or by the group's posts alone (an older answer): both count.
  assert.equal(groupSchedule(group, [item({ id: "2", targetId: "post-new", groupId: "kö" })]).planned, 1);
  assert.equal(groupSchedule(group, [item({ id: "3", targetId: "post-3" })]).planned, 1);
  // A post more than an hour late (the job has not got to it) is still the group's next – before, the group then said Inget schemalagt.
  const late = item({ id: "4", targetId: "post-1", runAt: "2026-12-03T11:00:00.000Z", nextAttemptAt: "2026-12-03T11:00:00.000Z" });
  assert.equal(groupNextText(groupSchedule(group, [late]), NOW), "Nästa: i dag 12:00");
  // Only a changed post: it waits for approval; done and cancelled items are not the group's schedule.
  assert.equal(groupNextText(groupSchedule(group, [item({ id: "5", targetId: "post-1", status: "needs_approval" })]), NOW), "Väntar på godkännande");
  assert.equal(groupNextText(groupSchedule(group, [item({ id: "6", targetId: "post-1", status: "published" }), item({ id: "7", targetId: "post-2", status: "cancelled" })]), NOW), "Inget schemalagt");
  // A film or a page is never a group's post.
  assert.equal(groupSchedule(group, [item({ id: "8", kind: "video", targetId: "post-1" })]).planned, 0);
});

test("when the schedule was last checked, as it really stands", () => {
  const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
  assert.deepEqual(checkText({ at: minutesAgo(3), ok: true, paused: false }, NOW), { text: "Schemat kontrollerades senast i dag kl. 14:57 och kontrolleras var femte minut.", warning: false });
  assert.equal(checkText({ at: minutesAgo(CHECK_LATE_MS / 60_000 + 5), ok: true, paused: false }, NOW).warning, true);
  assert.match(checkText({ at: minutesAgo(CHECK_LATE_MS / 60_000 + 5), ok: true, paused: false }, NOW).text, /Kontrollen är försenad/);
  assert.match(checkText({ at: minutesAgo(3), ok: false, paused: false }, NOW).text, /gick inte igenom/);
  assert.match(checkText({ at: minutesAgo(3), ok: true, paused: true }, NOW).text, /pausad/);
  assert.match(checkText({ at: null, ok: true, paused: false }, NOW).text, /inte kontrollerats än/);
  assert.match(checkText(null, NOW).text, /inte kontrollerats än/);
  assert.equal(UPDATE_SAFE_TEXT, "Schemalagda inlägg publiceras som de godkändes, även om Workflow uppdateras.");
});

/**
 * An update of Workflow never changes an approval (ärende #14). The job publishes a post only while its content's hash is the one
 * stored when it was approved (lib/schedule/server.ts publishPostItem); a hash that changed with a new version would make every
 * scheduled post fail with "Inlägget har ändrats efter schemaläggningen" after a release. These values are fixed: a change of
 * postContentHash, of the fields it reads or of the newsletter's resolved mail must keep them – a new field is added only when it
 * is used, as every field since 0.57 has been.
 */
test("the approved content's hash is the same in every version of Workflow", () => {
  const plain = { heading: "Daglig tillsyn", body: "Kort text", caption: "Inlägget", link: "https://example.se/a", template: "color", toFacebook: true, toInstagram: true, backgroundSource: null, background: null };
  assert.equal(postContentHash(plain), "3159585ed24218eaf8c8e1d45a1a1e13d7dd06521da2e5704a646d366bcf446d");
  // Fields that came later and the defaults they have when unused: an older approval stays valid.
  assert.equal(postContentHash({ ...plain, hashtags: "", toStory: false, logoVariant: "auto", logoSize: "medium", logoPlate: null, instagramText: " ", campaignLinks: false, aiGenerated: false, images: [], videoKey: null, toNewsletter: false, toLinkedIn: true, groupId: "kö", groupPosition: 3 }),
    "3159585ed24218eaf8c8e1d45a1a1e13d7dd06521da2e5704a646d366bcf446d");
  const full = { ...plain, background: new Uint8Array([1, 2, 3]), hashtags: "#truck #tillsyn", toStory: true, logoVariant: "onDark", logoSize: "large", logoPlate: "none", instagramText: "Länk i bio", campaignLinks: true, aiGenerated: true,
    images: [{ bytes: new Uint8Array([4, 5]) }], videoKey: "film-1.mp4", toNewsletter: true, newsletterMail: { subject: "Eget ämne" } };
  assert.equal(postContentHash(full), "bade3a2ae075ee97f693f8b9c99f57c566f9e6712ca39f943448b76985770e28");
});

// Inlägg utan Schemalagt-panelen (2026-12-03): the tree, the editor and the calendar say each post's state, time and channels
// from the same list, a planned post is never Utkast, a cancelled publication is never shown, and dragging keeps the clock.
const post = (over: Partial<{ id: string; status: string; publishedAt: string | null; heading: string; toFacebook: boolean; toInstagram: boolean; toLinkedIn: boolean }> = {}) => ({
  id: "post-1", status: "draft", publishedAt: null, heading: "Daglig tillsyn", toFacebook: true, toInstagram: false, toLinkedIn: true, ...over,
});

test("a time in a row and the top line's near words", () => {
  assert.equal(shortWhen("2026-12-03T20:00:00Z", NOW), "to 3/12 21:00");
  assert.equal(shortWhen("2027-01-05T07:30:00Z", NOW), "ti 5/1 2027 08:30");
  assert.equal(nearWhen("2026-12-03T20:00:00Z", NOW), "i kväll 21:00");
  assert.equal(nearWhen("2026-12-03T15:00:00Z", NOW), "i dag 16:00");
  assert.equal(nearWhen("2026-12-04T07:00:00Z", NOW), "i morgon 08:00");
  assert.equal(nearWhen("2026-12-02T20:00:00Z", NOW), "i går 21:00");
  assert.equal(nearWhen("2026-12-08T20:00:00Z", NOW), "ti 8/12 21:00");
});

test("a post's state: planned is never Utkast, a cancelled publication is not shown, a failed one is", () => {
  const draft = post();
  assert.deepEqual(postState(draft, []), { state: "draft", at: null, channels: ["facebook", "linkedin"], item: null });
  // Planned: the publication's time and its OWN channels (what was approved), not the post's of today.
  const planned = item({ id: "s", targetId: "post-1", channels: ["facebook", "instagram"] });
  const row = postState(draft, [planned]);
  assert.equal(row.state, "scheduled");
  assert.equal(POST_STATE_LABEL[row.state].label, "Schemalagt");
  assert.equal(row.at, "2026-12-03T20:00:00.000Z");
  assert.deepEqual(row.channels, ["facebook", "instagram"]);
  assert.equal(postState(draft, [item({ id: "w", targetId: "post-1", status: "needs_approval" })]).state, "needs_approval");
  assert.equal(POST_STATE_LABEL.needs_approval.label, "Väntar på godkännande");
  // Cancelled (or replaced): the post is a draft again; Avbrutet never stands in the tree.
  assert.equal(postState(draft, [item({ id: "c", targetId: "post-1", status: "cancelled" })]).state, "draft");
  assert.equal(postItem("post-1", [item({ id: "c", targetId: "post-1", status: "cancelled" })]), null);
  // Failed and nothing newer: Misslyckades with its time, and it is the one Försök igen acts on.
  const failed = item({ id: "f", targetId: "post-1", status: "failed", scheduledAt: "2026-12-02T10:00:00.000Z" });
  assert.equal(postState(draft, [failed]).state, "failed");
  assert.equal(postItem("post-1", [failed])?.id, "f");
  // A newer cancelled one after the failure: the failure is old news.
  assert.equal(postItem("post-1", [failed, item({ id: "c2", targetId: "post-1", status: "cancelled", scheduledAt: "2026-12-03T10:00:00.000Z" })]), null);
  // A new plan after a failure wins.
  assert.equal(postState(draft, [failed, planned]).state, "scheduled");
  // Published: Publicerat ✓ with the publication's time.
  const done = postState(post({ status: "published", publishedAt: "2026-12-02T20:01:00.000Z" }), [item({ id: "p", targetId: "post-1", status: "published", publishedAt: "2026-12-02T20:01:00.000Z", channels: ["facebook"] })]);
  assert.deepEqual([done.state, done.at, done.channels], ["published", "2026-12-02T20:01:00.000Z", ["facebook"]]);
  assert.equal(POST_STATE_LABEL.published.label, "Publicerat ✓");
  // Another post's publication is never this post's.
  assert.equal(postState(draft, [item({ id: "o", targetId: "post-2" })]).state, "draft");
});

test("the calendar: every publication on its day, only planned ones can be moved, the clock is kept", () => {
  const posts = [post(), post({ id: "post-2", heading: "" }), post({ id: "post-3", status: "published", publishedAt: "2026-12-01T09:00:00.000Z" })];
  const items = [
    item({ id: "a", targetId: "post-1" }),
    item({ id: "web", kind: "website", targetId: "12", title: "Om oss", channels: ["website"], runAt: "2026-12-05T07:00:00.000Z", nextAttemptAt: "2026-12-05T07:00:00.000Z" }),
    item({ id: "gone", kind: "video", targetId: "v1", status: "cancelled" }),
  ];
  const entries = calendarEntries(posts, items);
  assert.deepEqual(entries.map((entry) => [entry.key, entry.state, entry.movable]), [["post:post-3", "published", false], ["post:post-1", "scheduled", true], ["item:web", "scheduled", true]]);
  assert.equal(entries[1].itemId, "a");
  assert.deepEqual(otherItems(items).map((one) => one.id), ["web"], "a cancelled film is not shown");
  assert.equal(movedTo("2026-12-03T20:00:00.000Z", "2026-12-07"), "2026-12-07T21:00");
  assert.equal(movedTo("2026-12-03T20:00:00.000Z", "2026-12-03"), null, "the same day is no move");
  // Across the change to summer time the clock is the same Swedish clock.
  assert.equal(movedTo("2027-03-27T20:00:00.000Z", "2027-03-29"), "2027-03-29T21:00");
});
