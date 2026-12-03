import { addSwedishDays, formatSwedish, startOfSwedishDay, swedishDayKey } from "@/lib/swedish-time";
import { ACTIVE_STATUSES, channelText, type ScheduledView } from "./labels";

/**
 * Schemalagt i korthet (ärende #14, 2026-12-03), pure – shared by the page and the tests. What the top of Schemalagt says:
 * the next publication, how many wait for approval, how many failed, and when the schedule was last checked; and what a group (a
 * queue) says about its own posts. Everything is worked out from the SAME list the page shows below it, so the summary, the groups
 * and the list can never say different things.
 */

/** Said under the summary: an update of Workflow never changes what was approved (lib/schedule/model.ts, postContentHash). */
export const UPDATE_SAFE_TEXT = "Schemalagda inlägg publiceras som de godkändes, även om Workflow uppdateras.";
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

/** "i dag kl. 21:00", "i morgon kl. 08:00", "i går kl. 21:00" or "fredag 4 december kl. 21:00" (the year when it is not this year's). */
export function whenText(at: Date | string, now = new Date()): string {
  const when = new Date(at);
  const day = swedishDayKey(when);
  const clock = `kl. ${formatSwedish(when, { hour: "2-digit", minute: "2-digit" })}`;
  if (day === dayAfter(now, 0)) return `i dag ${clock}`;
  if (day === dayAfter(now, 1)) return `i morgon ${clock}`;
  if (day === dayAfter(now, -1)) return `i går ${clock}`;
  const sameYear = day.slice(0, 4) === swedishDayKey(now).slice(0, 4);
  return `${formatSwedish(when, { weekday: "long", day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) })} ${clock}`;
}

export type ScheduleSummary = {
  /** The next item that will be published by itself (approved, not running), or null. */
  next: ScheduledView | null;
  /** Approved items that wait for their time (the panel's count). */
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

/** "Nästa publicering: i dag kl. 21:00 – Daglig tillsyn (Facebook, Instagram)." or what stands instead. */
export function nextText(summary: ScheduleSummary, now = new Date()): string {
  const next = summary.next;
  if (!next) return summary.running ? "Publiceras just nu. Inget mer väntar på sin tid." : summary.waiting ? "Inget publiceras förrän ändringarna är godkända." : "Inget väntar på att publiceras.";
  const title = next.title.trim() || (next.kind === "video" ? "Utan titel" : "Utan rubrik");
  const channels = channelText(next.channels);
  return `Nästa publicering: ${whenText(dueAt(next), now)} – ${title}${channels ? ` (${channels})` : ""}.`;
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

/** The group's own items in the list: a post of the group (by its group, or among its posts) that is planned, waiting or running. */
export function groupSchedule(group: { id: string; postIds: readonly string[] }, items: readonly ScheduledView[]): GroupSchedule {
  const posts = new Set(group.postIds);
  const mine = items.filter((item) => item.kind === "post" && (item.groupId === group.id || posts.has(item.targetId)) && isActive(item)).sort(byDue);
  return { next: mine.find((item) => item.status === "scheduled") ?? null, planned: mine.length, waiting: mine.filter((item) => item.status === "needs_approval").length };
}

/** The group's line: "Nästa: i dag kl. 21:00", "Väntar på godkännande" or "Inga av gruppens inlägg är schemalagda". */
export function groupNextText(schedule: GroupSchedule, now = new Date()): string {
  if (schedule.next) return `Nästa: ${whenText(dueAt(schedule.next), now)}`;
  if (schedule.waiting) return "Väntar på godkännande";
  if (schedule.planned) return "Publiceras just nu";
  return "Inga av gruppens inlägg är schemalagda";
}
