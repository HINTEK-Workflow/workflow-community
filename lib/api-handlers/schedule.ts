import { NextResponse } from "next/server";
import { z } from "zod";
import { ApiError, body, checkOrigin, failure, requireCloudWriteAccess, requireModule } from "@/lib/kfid/server";
import { hitRateLimit, RATE_RULES } from "@/lib/security/rate-limit";
import { SCHEDULE_KINDS } from "@/lib/schedule/labels";
import { EVERY_DAYS_MAX, EVERY_DAYS_MIN, QUEUE_MAX } from "@/lib/schedule/rhythm";
import { GROUP_POSTS_MAX } from "@/lib/schedule/groups";
import { HASHTAG_STORE_MAX, LINK_MAX } from "@/lib/meta/text";
import { approveScheduled, cancelItem, listScheduled, publishItemNow, removeItem, rescheduleItem, scheduleCheck, schedulePost, scheduleVideo, scheduleWebsite } from "@/lib/schedule/server";
import { actorOf, metaAdmin, noStore, type MetaContext } from "./meta";
import { postPeriod } from "@/lib/schedule/period";

/**
 * Schemalägg och grupper (2026-11-11; grupper 2026-12-01): the same people and checks as Publicera today – the signed-in person
 * (or an API key's member, with the same checks), an active membership in the active company, ADMIN or OWNER there and Cloud
 * (metaAdmin); on every change the app's Origin, the company's write access and the rate. Schemalägg, Godkänn, Publicera nu and
 * Schemalägg for a group also need `confirm: true` (the page's confirmation card): the press is the admin's own approval.
 * Everything read or written is the active company's own (lib/schedule/groups-server.ts checks every group and post).
 */
async function rate(ctx: MetaContext, kind: "change" | "read" | "publish") {
  const rule = kind === "change" ? RATE_RULES.metaChange : kind === "read" ? RATE_RULES.metaRead : RATE_RULES.metaPublish;
  const hit = await hitRateLimit(rule, `schedule-${kind}:${ctx.organizationId}`);
  if (!hit.allowed) throw new ApiError(429, "Många ändringar den senaste timmen. Vänta en stund.");
}

const id = z.string().min(1).max(40);
const at = z.string().max(20);
const weekdays = z.array(z.number().int().min(0).max(6)).min(1).max(7);
// Var N:e dag (2026-12-20): every N:th day from a start day instead of the weekdays; missing or null is the weekdays.
const everyDays = z.number().int().min(EVERY_DAYS_MIN).max(EVERY_DAYS_MAX).nullable().optional();
const startDay = z.string().max(10).nullable().optional();

export async function GET(request: Request) {
  try {
    const ctx = await metaAdmin();
    const url = new URL(request.url);
    const kind = z.enum(SCHEDULE_KINDS).optional().parse(url.searchParams.get("kind") ?? undefined);
    const target = z.string().max(40).optional().parse(url.searchParams.get("target") ?? undefined);
    const { getRhythm } = await import("@/lib/schedule/rhythm-server");
    // Grupper (2026-12-01): the company's groups with Inlägg's whole list (not with one page's or one film's).
    const { listGroups } = await import("@/lib/schedule/groups-server");
    // Schemalagt i korthet (ärende #14): when the schedule was last checked, for the summary at the top of Inlägg's list.
    // Inlägg per period (Visa fler, 2026-12-06): the shown period's publications come too, also those done long ago.
    const period = url.searchParams.get("from") || url.searchParams.get("to") ? postPeriod(url.searchParams.get("from"), url.searchParams.get("to")) : undefined;
    // Filmer som Inlägg (2026-12-20): the films' own list (?kind=video) comes with the film groups and the check, as Inlägg's.
    const films = kind === "video" && !target;
    const { listVideoGroups } = await import("@/lib/youtube/groups-server");
    const [items, rhythm, groups, check] = await Promise.all([listScheduled(ctx.organizationId, { kind, targetId: target, period }), getRhythm(ctx.organizationId),
      films ? listVideoGroups(ctx.organizationId) : kind || target ? Promise.resolve(undefined) : listGroups(ctx.organizationId), (kind && !films) || target ? Promise.resolve(undefined) : scheduleCheck()]);
    return NextResponse.json({ items, rhythm, ...(groups ? { groups } : {}), ...(check ? { check } : {}) }, { headers: noStore });
  } catch (error) {
    return failure(error);
  }
}

const seo = z.object({ title: z.string().max(400), description: z.string().max(1000), noindex: z.boolean(), image: z.number().int().min(0).max(1_000_000_000) });
const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("schedule-post"), postId: id, at, confirm: z.literal(true) }),
  z.object({ action: z.literal("schedule-website"), pageId: z.number().int().positive().max(1_000_000_000), content: z.string().max(1_600_000), baseModified: z.string().min(1).max(40),
    seo: seo.nullable().optional(), seoBase: seo.nullable().optional(), at, confirm: z.literal(true) }),
  // Filmer (2026-11-20): a film to the company's YouTube channel at the chosen time.
  z.object({ action: z.literal("schedule-video"), videoId: id, at, confirm: z.literal(true) }),
  z.object({ action: z.literal("reschedule"), id, at }),
  z.object({ action: z.literal("cancel"), id }),
  // Ta bort ur listan (2026-11-13): a cancelled or failed item only; the draft stays.
  z.object({ action: z.literal("remove"), id }),
  z.object({ action: z.literal("approve"), id, confirm: z.literal(true) }),
  z.object({ action: z.literal("publish-now"), id, confirm: z.literal(true) }),
  // Återkommande (2026-11-12): the company's rhythm, the suggestion for a post outside a group.
  z.object({ action: z.literal("rhythm-set"), weekdays, time: z.string().max(5), everyDays, startDay }),
  // Grupper (2026-12-01): Schemalägg with ticked posts (a new group by its name, or an existing one), the group's settings, the
  // order after a drop, Dela upp, Slå ihop, Avbryt gruppen and Avbryt markerade.
  z.object({ action: z.literal("group-schedule"), groupId: id.nullable().optional(), name: z.string().max(120).nullable().optional(), weekdays, time: z.string().max(5), everyDays, startDay, fromDay: z.string().max(10).nullable().optional(),
    items: z.array(z.object({ postId: id, at })).min(1).max(QUEUE_MAX), confirm: z.literal(true) }),
  z.object({ action: z.literal("group-settings"), groupId: id, name: z.string().max(120), weekdays, time: z.string().max(5), everyDays, startDay, toFacebook: z.boolean(), toInstagram: z.boolean(), toLinkedIn: z.boolean(),
    hashtags: z.string().max(HASHTAG_STORE_MAX + 500), link: z.string().max(LINK_MAX).nullable(), campaignLinks: z.boolean(), aiGenerated: z.boolean() }),
  z.object({ action: z.literal("group-reorder"), groupId: id, postIds: z.array(id).min(1).max(GROUP_POSTS_MAX) }),
  z.object({ action: z.literal("group-split"), postIds: z.array(id).min(1).max(200) }),
  z.object({ action: z.literal("group-dissolve"), groupId: id }),
  z.object({ action: z.literal("group-merge"), postIds: z.array(id).min(1).max(200) }),
  z.object({ action: z.literal("group-cancel"), groupId: id }),
  z.object({ action: z.literal("cancel-many"), ids: z.array(id).min(1).max(200) }),
  // Grupper av filmer (2026-12-20): the same for the films on Filmer – a group has a name and a rhythm only.
  z.object({ action: z.literal("video-group-schedule"), groupId: id.nullable().optional(), name: z.string().max(120).nullable().optional(), weekdays, time: z.string().max(5), everyDays, startDay, fromDay: z.string().max(10).nullable().optional(),
    items: z.array(z.object({ videoId: id, at })).min(1).max(QUEUE_MAX), confirm: z.literal(true) }),
  z.object({ action: z.literal("video-group-settings"), groupId: id, name: z.string().max(120), weekdays, time: z.string().max(5), everyDays, startDay }),
  z.object({ action: z.literal("video-group-reorder"), groupId: id, videoIds: z.array(id).min(1).max(GROUP_POSTS_MAX) }),
  z.object({ action: z.literal("video-group-split"), videoIds: z.array(id).min(1).max(200) }),
  z.object({ action: z.literal("video-group-merge"), videoIds: z.array(id).min(1).max(200) }),
  z.object({ action: z.literal("video-group-cancel"), groupId: id }),
]);

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const ctx = await metaAdmin();
    const input = requestSchema.parse(await body(request));
    await rate(ctx, input.action === "publish-now" ? "publish" : "change");
    await requireCloudWriteAccess(ctx);
    // Webb och inlägg (2026-11-20): nothing new while the module is off; a scheduled item can always be cancelled.
    if (input.action !== "cancel") requireModule(ctx, "web_posts");
    const actor = actorOf(ctx);
    const list = async () => ({ items: await listScheduled(ctx.organizationId) });
    switch (input.action) {
      case "schedule-post": { const item = await schedulePost(actor, input.postId, input.at); return NextResponse.json({ id: item.id, ...(await list()) }, { headers: noStore }); }
      case "schedule-website": {
        const { action: _action, at: when, confirm: _confirm, ...page } = input; void _action; void _confirm;
        const item = await scheduleWebsite(actor, { ...page, at: when });
        return NextResponse.json({ id: item.id, items: await listScheduled(ctx.organizationId, { kind: "website", targetId: String(input.pageId) }) }, { headers: noStore });
      }
      case "schedule-video": { const item = await scheduleVideo(actor, input.videoId, input.at); return NextResponse.json({ id: item.id, items: await listScheduled(ctx.organizationId, { kind: "video" }) }, { headers: noStore }); }
      case "reschedule": await rescheduleItem(actor, input.id, input.at); return NextResponse.json(await list(), { headers: noStore });
      case "cancel": await cancelItem(actor, input.id); return NextResponse.json(await list(), { headers: noStore });
      case "remove": await removeItem(actor, input.id); return NextResponse.json(await list(), { headers: noStore });
      case "approve": await approveScheduled(actor, input.id); return NextResponse.json(await list(), { headers: noStore });
      case "publish-now": { const result = await publishItemNow(actor, input.id); return NextResponse.json({ ...result, ...(await list()) }, { headers: noStore }); }
      case "rhythm-set": { const { setRhythm } = await import("@/lib/schedule/rhythm-server"); return NextResponse.json({ rhythm: await setRhythm(actor, { weekdays: input.weekdays, time: input.time, everyDays: input.everyDays ?? null, startDay: input.startDay ?? null }) }, { headers: noStore }); }
      default: break;
    }
    const groups = await import("@/lib/schedule/groups-server");
    switch (input.action) {
      case "group-schedule": return NextResponse.json({ ...(await groups.scheduleGroup(actor, { groupId: input.groupId ?? null, name: input.name ?? null, weekdays: input.weekdays, time: input.time, everyDays: input.everyDays ?? null, startDay: input.startDay ?? null, fromDay: input.fromDay ?? null, items: input.items })), ...(await list()) }, { headers: noStore });
      case "group-settings": {
        const { action: _action, groupId, ...settings } = input; void _action;
        return NextResponse.json(await groups.updateGroup(actor, groupId, settings), { headers: noStore });
      }
      case "group-reorder": return NextResponse.json(await groups.reorderGroup(actor, input.groupId, input.postIds), { headers: noStore });
      case "group-split": return NextResponse.json(await groups.splitGroups(actor, input.postIds), { headers: noStore });
      case "group-dissolve": return NextResponse.json(await groups.dissolveGroup(actor, input.groupId), { headers: noStore });
      case "group-merge": return NextResponse.json(await groups.mergeGroups(actor, input.postIds), { headers: noStore });
      case "group-cancel": return NextResponse.json(await groups.cancelGroup(actor, input.groupId), { headers: noStore });
      case "cancel-many": return NextResponse.json(await groups.cancelMany(actor, input.ids), { headers: noStore });
      default: break;
    }
    const films = await import("@/lib/youtube/groups-server");
    switch (input.action) {
      case "video-group-schedule": return NextResponse.json({ ...(await films.scheduleVideoGroup(actor, { groupId: input.groupId ?? null, name: input.name ?? null, weekdays: input.weekdays, time: input.time, everyDays: input.everyDays ?? null, startDay: input.startDay ?? null, fromDay: input.fromDay ?? null, items: input.items })), items: await listScheduled(ctx.organizationId, { kind: "video" }) }, { headers: noStore });
      case "video-group-settings": return NextResponse.json(await films.updateVideoGroup(actor, input.groupId, { name: input.name, weekdays: input.weekdays, time: input.time, everyDays: input.everyDays ?? null, startDay: input.startDay ?? null }), { headers: noStore });
      case "video-group-reorder": return NextResponse.json(await films.reorderVideoGroup(actor, input.groupId, input.videoIds), { headers: noStore });
      case "video-group-split": return NextResponse.json(await films.splitVideoGroups(actor, input.videoIds), { headers: noStore });
      case "video-group-merge": return NextResponse.json(await films.mergeVideoGroups(actor, input.videoIds), { headers: noStore });
      case "video-group-cancel": return NextResponse.json(await films.cancelVideoGroup(actor, input.groupId), { headers: noStore });
      default: break;
    }
    throw new ApiError(400, "Okänd åtgärd.");
  } catch (error) {
    return failure(error);
  }
}
