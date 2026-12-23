import { addSwedishDays, formatSwedish, startOfSwedishDay, swedishDayKey, swedishParts } from "@/lib/swedish-time";
import { ACTIVE_STATUSES, channelText, type ScheduledView } from "./labels";

/**
 * Schemalagt i korthet (ärende #14, 2026-12-03), pure – shared by the page and the tests. What the top of Inlägg says:
 * the next publication, how many wait for approval, how many failed, and when the schedule was last checked; what a group (a
 * queue) says about its own posts; and (2026-12-03, "otroligt klumpig") what each post in the tree and each day in the
 * calendar says – its state, its planned time and its channels. Everything is worked out from the SAME list, so the top line, the
 * groups, the tree, the calendar and the editor can never say different things.
 */

/** Said with the top line: an update of Workflow never changes what was approved (lib/schedule/model.ts, postContentHash). */
// One sentence for Inlägg and Filmer alike (2026-12-20).
export const UPDATE_SAFE_TEXT = "Det schemalagda publiceras som det godkändes, även om Workflow uppdateras.";
/** A check older than this is late (the job runs every five minutes). */
export const CHECK_LATE_MS = 20 * 60_000;

/** The schedule job's last run (Installation → Drift och säkerhet, ServerJob "schedule:publish"): when, whether it went well, paused. */
export type ScheduleCheck = { at: string | null; ok: boolean; paused: boolean };

const isActive = (item: ScheduledView) => (ACTIVE_STATUSES as readonly string[]).includes(item.status);

/** When the item is next tried: its new attempt after a failure that may pass, else its chosen time. */
export const dueAt = (item: Pick<ScheduledView, "status" | "attempts" | "runAt" | "nextAttemptAt">) =>
  new Date(item.status === "scheduled" && item.attempts > 0 ? item.nextAttemptAt : item.runAt);

const byDue = (left: ScheduledView, right: ScheduledView) => dueAt(left).getTime() - dueAt(right).getTime();
const dayAfter = (now: Date, days: number) => swedishDayKey(addSwedishDays(startOfSwedishDay(now), days));
const clockOf = (at: Date) => formatSwedish(at, { hour: "2-digit", minute: "2-digit" });

/** "i dag kl. 21:00", "i morgon kl. 08:00", "i går kl. 21:00" or "fredag 4 december kl. 21:00" (the year when it is not this year's). */
export function whenText(at: Date | string, now = new Date()): string {
  const when = new Date(at);
  const day = swedishDayKey(when);
  const clock = `kl. ${clockOf(when)}`;
  if (day === dayAfter(now, 0)) return `i dag ${clock}`;
  if (day === dayAfter(now, 1)) return `i morgon ${clock}`;
  if (day === dayAfter(now, -1)) return `i går ${clock}`;
  const sameYear = day.slice(0, 4) === swedishDayKey(now).slice(0, 4);
  return `${formatSwedish(when, { weekday: "long", day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) })} ${clock}`;
}

/** The short weekday of the tree and the calendar ("to 3/12 21:00"). */
const WEEKDAY_TWO = ["må", "ti", "on", "to", "fr", "lö", "sö"] as const;

/** "to 3/12 21:00" (the year after the date when it is not this year's): a time in a row of the tree or the calendar. */
export function shortWhen(at: Date | string, now = new Date()): string {
  const when = new Date(at);
  const parts = swedishParts(when);
  const year = parts.year === swedishParts(now).year ? "" : ` ${parts.year}`;
  return `${WEEKDAY_TWO[parts.weekday]} ${parts.day}/${parts.month}${year} ${clockOf(when)}`;
}

/** "i kväll 21:00", "i dag 14:00", "i morgon 08:00", "i går 21:00", else as `shortWhen` – the top line's and a group's next time. */
export function nearWhen(at: Date | string, now = new Date()): string {
  const when = new Date(at);
  const day = swedishDayKey(when);
  if (day === dayAfter(now, 0)) return `${swedishParts(when).hour >= 18 ? "i kväll" : "i dag"} ${clockOf(when)}`;
  if (day === dayAfter(now, 1)) return `i morgon ${clockOf(when)}`;
  if (day === dayAfter(now, -1)) return `i går ${clockOf(when)}`;
  return shortWhen(when, now);
}

export type ScheduleSummary = {
  /** The next item that will be published by itself (approved, not running), or null. */
  next: ScheduledView | null;
  /** Approved items that wait for their time. */
  planned: number;
  /** Changed after they were scheduled: they are not published until someone approves them. */
  waiting: number;
  failed: number;
  running: number;
};

export function scheduleSummary(items: readonly ScheduledView[]): ScheduleSummary {
  const scheduled = items.filter((item) => item.status === "scheduled").sort(byDue);
  return {
    next: scheduled[0] ?? null,
    planned: scheduled.length,
    waiting: items.filter((item) => item.status === "needs_approval").length,
    failed: items.filter((item) => item.status === "failed").length,
    running: items.filter((item) => item.status === "running").length,
  };
}

/** The top line's parts: the next publication's time, title and channels, or what stands instead (`text`). */
export type NextParts = { when: string; title: string; channels: string; item: ScheduledView } | { text: string };

export function nextParts(summary: ScheduleSummary, now = new Date()): NextParts {
  const next = summary.next;
  if (!next) return { text: summary.running ? "Publiceras just nu. Inget mer väntar på sin tid." : summary.waiting ? "Inget publiceras förrän ändringarna är godkända." : "Inget väntar på att publiceras." };
  return { when: nearWhen(dueAt(next), now), title: next.title.trim() || (next.kind === "video" ? "Utan titel" : "Utan rubrik"), channels: channelText(next.channels), item: next };
}

/** "Nästa: i kväll 21:00 · Daglig tillsyn · Facebook, Instagram" or what stands instead (2026-12-03: one line at the top). */
export function nextLine(summary: ScheduleSummary, now = new Date()): string {
  const parts = nextParts(summary, now);
  if ("text" in parts) return parts.text;
  return [`Nästa: ${parts.when}`, parts.title, parts.channels].filter(Boolean).join(" · ");
}

/** "2 väntar på godkännande", "1 misslyckades". */
export const waitingText = (count: number) => `${count} väntar på godkännande`;
export const failedText = (count: number) => `${count} misslyckades`;

/**
 * When the schedule was last checked, as it really stands: not yet, paused, late, failed or on time. `warning` when the person
 * should know that a publication may be delayed.
 */
export function checkText(check: ScheduleCheck | null | undefined, now = new Date()): { text: string; warning: boolean } {
  if (check?.paused) return { text: "Publiceringen är pausad av driften just nu. Det som är schemalagt publiceras när den startar igen.", warning: true };
  if (!check?.at) return { text: "Schemat har inte kontrollerats än. Det kontrolleras var femte minut när servern kör.", warning: true };
  const when = whenText(check.at, now);
  if (now.getTime() - Date.parse(check.at) > CHECK_LATE_MS) return { text: `Schemat kontrollerades senast ${when}. Kontrollen är försenad, så en publicering kan dröja.`, warning: true };
  if (!check.ok) return { text: `Den senaste kontrollen av schemat (${when}) gick inte igenom. Den görs om inom fem minuter.`, warning: true };
  return { text: `Schemat kontrollerades senast ${when} och kontrolleras var femte minut.`, warning: false };
}

/** What a group (a queue) has in the schedule: its next approved publication, how many are planned and how many wait for approval. */
export type GroupSchedule = { next: ScheduledView | null; planned: number; waiting: number };

/**
 * The group's own items in the list: a post of the group (by its group, or among its posts) that is planned, waiting or running.
 * `kind` video (Grupper av filmer, 2026-12-20): a film group's films, whose ids stand in `postIds`.
 */
export function groupSchedule(group: { id: string; postIds: readonly string[] }, items: readonly ScheduledView[], kind: "post" | "video" = "post"): GroupSchedule {
  const posts = new Set(group.postIds);
  const mine = items.filter((item) => item.kind === kind && ((kind === "post" && item.groupId === group.id) || posts.has(item.targetId)) && isActive(item)).sort(byDue);
  return { next: mine.find((item) => item.status === "scheduled") ?? null, planned: mine.length, waiting: mine.filter((item) => item.status === "needs_approval").length };
}

/** The group's line: "Nästa: i kväll 21:00", "Väntar på godkännande" or "Inget schemalagt" (2026-12-03). */
export function groupNextText(schedule: GroupSchedule, now = new Date()): string {
  if (schedule.next) return `Nästa: ${nearWhen(dueAt(schedule.next), now)}`;
  if (schedule.waiting) return "Väntar på godkännande";
  if (schedule.planned) return "Publiceras just nu";
  return "Inget schemalagt";
}

// ---------- the tree, the editor and the calendar (2026-12-03) ----------

/**
 * A post's state as the tree shows it. "Avbrutet" is never shown: a cancelled or replaced publication leaves the post as it is
 * (a draft, or what it was before). A post with a time is never "Utkast" (it confused).
 */
export type PostState = "scheduled" | "needs_approval" | "running" | "published" | "partial" | "failed" | "draft";
export const POST_STATE_LABEL: Record<PostState, { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" }> = {
  scheduled: { label: "Schemalagt", tone: "info" },
  needs_approval: { label: "Väntar på godkännande", tone: "warning" },
  running: { label: "Publiceras", tone: "info" },
  published: { label: "Publicerat ✓", tone: "success" },
  partial: { label: "Delvis publicerat", tone: "warning" },
  failed: { label: "Misslyckades", tone: "danger" },
  draft: { label: "Utkast", tone: "neutral" },
};

/** What the tree needs of a post. */
export type PostLike = { id: string; status: string; publishedAt: string | null; toFacebook: boolean; toInstagram: boolean; toLinkedIn: boolean };

/** The post's own channels in the schedule's words (for a draft: where it would go). */
export const postChannels = (post: Pick<PostLike, "toFacebook" | "toInstagram" | "toLinkedIn">) =>
  [post.toFacebook ? "facebook" : null, post.toInstagram ? "instagram" : null, post.toLinkedIn ? "linkedin" : null].filter((value): value is string => Boolean(value));

const latest = (left: ScheduledView, right: ScheduledView) => right.scheduledAt.localeCompare(left.scheduledAt) || right.runAt.localeCompare(left.runAt);

/**
 * The post's publication that matters: its active one (planned, waiting for approval or running), else its latest one when that
 * failed (Försök igen). A cancelled, replaced or published publication is not one to act on.
 */
export function postItem(postId: string, items: readonly ScheduledView[], kind: "post" | "video" = "post"): ScheduledView | null {
  const own = items.filter((item) => item.kind === kind && item.targetId === postId);
  const active = own.filter(isActive).sort(byDue)[0];
  if (active) return active;
  // Only when the failure is the latest word: a newer plan that was cancelled, or a publication that went out, makes it old news.
  const last = [...own].sort(latest)[0];
  return last?.status === "failed" ? last : null;
}

/**
 * The post's row: its state, the time it has (planned, or published) and the channels – a publication's OWN channels (what was
 * approved), the post's only when it has none.
 */
export function postState(post: PostLike, items: readonly ScheduledView[]): { state: PostState; at: string | null; channels: string[]; item: ScheduledView | null } {
  const item = postItem(post.id, items);
  if (item && isActive(item)) return { state: item.status as PostState, at: dueAt(item).toISOString(), channels: item.channels, item };
  if (post.status === "publishing") return { state: "running", at: null, channels: postChannels(post), item };
  if (post.status === "published" || post.status === "partial") {
    const done = items.filter((one) => one.kind === "post" && one.targetId === post.id && one.status === "published").sort(latest)[0];
    return { state: post.status, at: post.publishedAt ?? done?.publishedAt ?? null, channels: done?.channels ?? postChannels(post), item };
  }
  if (item?.status === "failed") return { state: "failed", at: item.runAt, channels: item.channels, item };
  if (post.status === "failed") return { state: "failed", at: null, channels: postChannels(post), item: null };
  return { state: "draft", at: null, channels: postChannels(post), item: null };
}

/** The same states in a film's words ("en film": Schemalagd, Publicerad), on Filmer. */
export const VIDEO_STATE_LABEL: Record<PostState, { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" }> = {
  ...POST_STATE_LABEL,
  scheduled: { label: "Schemalagd", tone: "info" },
  running: { label: "Laddas upp", tone: "info" },
  published: { label: "Publicerad ✓", tone: "success" },
  partial: { label: "Delvis publicerad", tone: "warning" },
};

/** What the film list needs of a film (Filmer som Inlägg, 2026-12-20). */
export type VideoLike = { id: string; status: string; publishedAt: string | null };

/**
 * A film's row on Filmer, in the same words as a post's (2026-12-20: "schemaläggningen skall fungera som för inlägg sidan"):
 * its active publication first, then the film's own state – being uploaded, published (with its time), failed (the failed
 * publication's time, or the upload's failure), else a draft. The channel is always YouTube.
 */
export function videoState(video: VideoLike, items: readonly ScheduledView[]): { state: PostState; at: string | null; channels: string[]; item: ScheduledView | null } {
  const item = postItem(video.id, items, "video");
  const channels = ["youtube"];
  if (item && isActive(item)) return { state: item.status as PostState, at: dueAt(item).toISOString(), channels, item };
  if (video.status === "uploading") return { state: "running", at: null, channels, item };
  if (video.status === "published") return { state: "published", at: video.publishedAt, channels, item };
  if (item?.status === "failed") return { state: "failed", at: item.runAt, channels, item };
  if (video.status === "failed") return { state: "failed", at: null, channels, item: null };
  return { state: "draft", at: null, channels, item: null };
}

/** One publication on its day in the calendar: a post (by its state) or a page or a film (by its publication). */
export type CalendarEntry = {
  key: string; kind: ScheduledView["kind"]; targetId: string; title: string; at: string; state: PostState; channels: string[];
  /** The publication behind it, or null (a post published by hand). */
  itemId: string | null;
  /** Dragging it to another day is Ändra tid: only a planned publication or one waiting for approval. */
  movable: boolean;
};

const itemState = (item: ScheduledView): PostState => (item.status === "cancelled" ? "draft" : item.status as PostState);

/** Every publication with a time: the posts by their state, the pages and the films by their own publications (cancelled ones never). */
export function calendarEntries(posts: readonly (PostLike & { heading: string })[], items: readonly ScheduledView[]): CalendarEntry[] {
  const entries: CalendarEntry[] = [];
  for (const post of posts) {
    const row = postState(post, items);
    if (!row.at) continue;
    entries.push({ key: `post:${post.id}`, kind: "post", targetId: post.id, title: post.heading.trim() || "Utan rubrik", at: row.at, state: row.state, channels: row.channels,
      itemId: row.item?.id ?? null, movable: Boolean(row.item) && (row.state === "scheduled" || row.state === "needs_approval") });
  }
  for (const item of items) {
    if (item.kind === "post" || item.status === "cancelled") continue;
    entries.push({ key: `item:${item.id}`, kind: item.kind, targetId: item.targetId, title: item.title.trim() || (item.kind === "video" ? "Utan titel" : "Sidan"), at: item.publishedAt ?? dueAt(item).toISOString(),
      state: itemState(item), channels: item.channels, itemId: item.id, movable: item.status === "scheduled" || item.status === "needs_approval" });
  }
  return entries.sort((left, right) => left.at.localeCompare(right.at));
}

/** Filmer's calendar (2026-12-20): every film with a time, by its state – as the posts in `calendarEntries`. */
export function videoCalendarEntries(videos: readonly (VideoLike & { title: string })[], items: readonly ScheduledView[]): CalendarEntry[] {
  return videos.flatMap((video): CalendarEntry[] => {
    const row = videoState(video, items);
    if (!row.at) return [];
    return [{ key: `video:${video.id}`, kind: "video", targetId: video.id, title: video.title.trim() || "Utan titel", at: row.at, state: row.state, channels: row.channels,
      itemId: row.item?.id ?? null, movable: Boolean(row.item) && (row.state === "scheduled" || row.state === "needs_approval") }];
  }).sort((left, right) => left.at.localeCompare(right.at));
}

/** A page's or a film's publication as a row of the tree (cancelled ones are not shown). */
export const otherItems = (items: readonly ScheduledView[]) => items.filter((item) => item.kind !== "post" && item.status !== "cancelled").sort(byDue);
export const otherItemState = itemState;

/**
 * Dragging to another day keeps the clock (2026-12-03): the time to send with Ändra tid ("2026-12-04T21:00"), or null
 * when the day is the same.
 */
export function movedTo(at: Date | string, day: string): string | null {
  const when = new Date(at);
  if (swedishDayKey(when) === day) return null;
  return `${day}T${clockOf(when)}`;
}
