import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/kfid/errors";
import { ACTIVE_STATUSES } from "@/lib/schedule/labels";
import {
  appendPositions, groupNameProblem, groupState, GROUP_NAME_MAX, GROUP_POSTS_MAX, inOrder, mergePlan, reorderTimes, respreadByRhythm, splitPlan, type GroupState, type OrderedPost,
} from "@/lib/schedule/groups";
import { confirmQueue, rhythmColumns, rhythmFrom, rhythmProblem, rhythmText, sameRhythm, withStartDay, type Rhythm } from "@/lib/schedule/rhythm";
import { takenPostTimes } from "@/lib/schedule/rhythm-server";
import { scheduleVideo, type Actor } from "@/lib/schedule/server";

/**
 * Grupper av filmer (2026-12-20: "schemaläggningen skall fungera som för inlägg sidan") on the server. The rules are the
 * posts' groups' (lib/schedule/groups.ts – the same pure functions): ticked films become a group with a name (or join one) and are
 * spread by its rhythm with the same Schemalägg as one film; a drop gives the group's own times out again in the new order; a new
 * rhythm moves the planned films to its next free times; Dela upp, Slå ihop and Avbryt gruppen. A film group has a name and a
 * rhythm only – a film has no channels, hashtags or links to share.
 *
 * Its own table (YouTubeVideoGroup), not PostGroup with a kind: every query of the posts' groups (the list, the empty groups that
 * go away, Slå ihop) stays exactly as it is, and the films' 11 scheduled publications in production are never touched – a film
 * outside a group is a film as before. Every function takes the company the API checked, and every row read or written is that
 * company's. Every change is in the company's audit, never a text.
 */
async function audit(actor: Actor, action: string, detail: string) {
  await prisma.administrationEvent.create({ data: { actorId: actor.userId, organizationId: actor.organizationId, action, detail: detail.slice(0, 500) } });
}

const groupSelect = { id: true, name: true, weekdays: true, time: true, everyDays: true, startDay: true, createdAt: true } as const;
/** The group's rhythm, the step and the start null for weekdays (Var N:e dag, 2026-12-20). */
const rhythmOf = (row: { weekdays: number[]; time: string; everyDays: number | null; startDay: string | null }) => {
  const rhythm = rhythmFrom(row);
  return { weekdays: rhythm.weekdays, time: rhythm.time, everyDays: rhythm.everyDays ?? null, startDay: rhythm.startDay ?? null };
};
const PLANNED = ["scheduled", "needs_approval"];

/**
 * One film group as the page shows it: the fields of a post group's view that a film group has (features/schedule/post-groups.tsx
 * reads both). `postIds` are the group's films, in its order.
 */
export type VideoGroupView = {
  id: string; name: string; weekdays: number[]; time: string;
  /** Var N:e dag (2026-12-20): every N:th day from startDay, or null (the weekdays). */
  everyDays: number | null; startDay: string | null;
  channels: string[]; postIds: string[]; count: number;
  /** The first planned time of the group's films, or null. */
  next: string | null; planned: number; state: GroupState;
};

async function groupOf(organizationId: string, id: string) {
  const row = await prisma.youTubeVideoGroup.findFirst({ where: { id, organizationId }, select: groupSelect });
  if (!row) throw new ApiError(404, "Gruppen finns inte.");
  return row;
}

/** The group's films with their planned times (an active, not running schedule), in the group's order. */
async function orderedVideos(organizationId: string, groupId: string) {
  const videos = await prisma.youTubeVideo.findMany({ where: { organizationId, groupId }, select: { id: true, groupPosition: true } });
  const items = await prisma.scheduledPublish.findMany({ where: { organizationId, kind: "video", targetId: { in: videos.map((video) => video.id) }, status: { in: PLANNED } }, select: { targetId: true, runAt: true } });
  const at = new Map(items.map((item) => [item.targetId, item.runAt]));
  return inOrder(videos.map((video) => ({ id: video.id, position: video.groupPosition, at: at.get(video.id) ?? null })));
}

export async function listVideoGroups(organizationId: string): Promise<VideoGroupView[]> {
  const groups = await prisma.youTubeVideoGroup.findMany({ where: { organizationId }, orderBy: { createdAt: "desc" }, take: 100, select: groupSelect });
  if (!groups.length) return [];
  const videos = await prisma.youTubeVideo.findMany({ where: { organizationId, groupId: { in: groups.map((group) => group.id) } }, select: { id: true, groupId: true, groupPosition: true, status: true } });
  const items = await prisma.scheduledPublish.findMany({ where: { organizationId, kind: "video", targetId: { in: videos.map((video) => video.id) }, status: { in: [...ACTIVE_STATUSES, "failed"] } }, select: { targetId: true, status: true, runAt: true }, orderBy: { runAt: "asc" } });
  return groups.map((group) => {
    const mine = videos.filter((video) => video.groupId === group.id);
    const ids = new Set(mine.map((video) => video.id));
    const own = items.filter((item) => ids.has(item.targetId));
    const active = own.filter((item) => (ACTIVE_STATUSES as readonly string[]).includes(item.status));
    const at = new Map(active.map((item) => [item.targetId, item.runAt]));
    const ordered = inOrder(mine.map((video) => ({ id: video.id, position: video.groupPosition, at: at.get(video.id) ?? null })));
    const upcoming = active.filter((item) => item.status === "scheduled");
    return {
      id: group.id, name: group.name, ...rhythmOf(group), channels: ["youtube"], postIds: ordered.map((video) => video.id), count: mine.length,
      next: upcoming[0]?.runAt.toISOString() ?? null, planned: active.length, state: groupState(mine, own),
    };
  });
}

/** Films that have left every group leave nothing behind: an empty group is removed (only the company's own). */
export async function dropEmptyVideoGroups(organizationId: string) {
  await prisma.youTubeVideoGroup.deleteMany({ where: { organizationId, videos: { none: {} } } });
}

/** Ny film i gruppen: the new film joins the group last (at most GROUP_POSTS_MAX films). */
export async function joinVideoGroup(actor: Actor, videoId: string, groupId: string) {
  const group = await groupOf(actor.organizationId, groupId);
  const count = await prisma.youTubeVideo.count({ where: { organizationId: actor.organizationId, groupId: group.id } });
  if (count >= GROUP_POSTS_MAX) throw new ApiError(409, `En grupp kan ha högst ${GROUP_POSTS_MAX} filmer.`);
  const last = await prisma.youTubeVideo.findFirst({ where: { organizationId: actor.organizationId, groupId: group.id }, orderBy: { groupPosition: "desc" }, select: { groupPosition: true } });
  await prisma.youTubeVideo.updateMany({ where: { id: videoId, organizationId: actor.organizationId }, data: { groupId: group.id, groupPosition: (last?.groupPosition ?? -1) + 1 } });
}

export type VideoGroupScheduleInput = {
  /** An existing group, or a new one by its name. */
  groupId?: string | null; name?: string | null;
  weekdays: number[]; time: string; fromDay?: string | null;
  /** Var N:e dag (2026-12-20); a missing start is the first day (fromDay). */
  everyDays?: number | null; startDay?: string | null;
  /** The ticked films in their order, each with the time the admin saw. */
  items: { videoId: string; at: string }[];
};

/**
 * Schemalägg with ticked films: they join the group (a new one with its name, or the chosen one, whose rhythm becomes the one chosen
 * in the dialog) and each is scheduled at the time the admin saw – the server spreads them again by the rhythm and the other films'
 * times, and nothing is scheduled when the times differ. Every film is checked first (the same rules as Publicera).
 */
export async function scheduleVideoGroup(actor: Actor, input: VideoGroupScheduleInput) {
  const { organizationId } = actor;
  const chosenRhythm: Rhythm = { weekdays: input.weekdays, time: input.time, everyDays: input.everyDays ?? null, startDay: input.startDay ?? null };
  const rhythmIssue = rhythmProblem(chosenRhythm);
  if (rhythmIssue) throw new ApiError(400, rhythmIssue);
  const rhythm = withStartDay(chosenRhythm, { fromDay: input.fromDay ?? null });
  const videoIds = input.items.map((item) => item.videoId);
  if (!videoIds.length) throw new ApiError(400, "Markera minst en film.");
  const existing = input.groupId ? await groupOf(organizationId, input.groupId) : null;
  if (!existing) { const problem = groupNameProblem(input.name ?? ""); if (problem) throw new ApiError(400, problem); }
  const { videoForSchedule, videoPublishProblem } = await import("./videos-server");
  const titles = new Map<string, string>();
  for (const videoId of videoIds) {
    const video = await videoForSchedule(organizationId, videoId);
    if (!video) throw new ApiError(409, "En av filmerna är borttagen. Ladda om sidan.");
    const problem = await videoPublishProblem(organizationId, video);
    if (problem) throw new ApiError(409, `${video.title || "Utan titel"}: ${problem}`);
    titles.set(videoId, video.title || "Utan titel");
  }
  const members = existing ? await prisma.youTubeVideo.findMany({ where: { organizationId, groupId: existing.id }, select: { id: true, groupPosition: true } }) : [];
  const joining = videoIds.filter((id) => !members.some((member) => member.id === id));
  if (members.length + joining.length > GROUP_POSTS_MAX) throw new ApiError(409, `En grupp kan ha högst ${GROUP_POSTS_MAX} filmer.`);
  const shown = input.items.map((item) => ({ postId: item.videoId, at: item.at }));
  const plan = confirmQueue(shown, rhythm, { taken: await takenPostTimes(organizationId, videoIds, "video"), fromDay: input.fromDay ?? null });
  if ("error" in plan) throw new ApiError(409, plan.error);
  const normalized = rhythmColumns(rhythm);
  const group = existing
    ? await prisma.youTubeVideoGroup.update({ where: { id: existing.id, organizationId }, data: normalized, select: { id: true, name: true } })
    : await prisma.youTubeVideoGroup.create({ data: { organizationId, name: (input.name ?? "").trim().slice(0, GROUP_NAME_MAX), ...normalized, createdById: actor.userId }, select: { id: true, name: true } });
  // New members join last in the order they were ticked; films already in the group keep their place.
  for (const entry of appendPositions(members.map((member) => ({ id: member.id, position: member.groupPosition })), videoIds))
    await prisma.youTubeVideo.updateMany({ where: { id: entry.id, organizationId }, data: { groupId: group.id, groupPosition: entry.position } });
  let scheduled = 0;
  const skipped: string[] = [];
  for (const entry of plan) {
    try { await scheduleVideo(actor, entry.postId, input.items.find((item) => item.videoId === entry.postId)!.at); scheduled += 1; }
    catch (error) { skipped.push(`${titles.get(entry.postId)}: ${error instanceof Error ? error.message : "kunde inte schemaläggas"}`); }
  }
  await dropEmptyVideoGroups(organizationId);
  await audit(actor, "video_group_schedule", `Schemalade ${scheduled} filmer i gruppen ${group.name} (${rhythmText(rhythm)})${skipped.length ? `, ${skipped.length} inte` : ""}.`);
  return { groupId: group.id, scheduled, skipped };
}

/** Inställningar: the group's name and rhythm. A new rhythm moves the group's planned films to its next free times, in the group's order. */
export async function updateVideoGroup(actor: Actor, id: string, input: { name: string } & Rhythm) {
  const { organizationId } = actor;
  const name = input.name.trim().slice(0, GROUP_NAME_MAX);
  const problem = groupNameProblem(name) ?? rhythmProblem(input);
  if (problem) throw new ApiError(400, problem);
  const group = await groupOf(organizationId, id);
  const oldRhythm = rhythmFrom(group);
  const ordered = await orderedVideos(organizationId, group.id);
  const planned = ordered.filter((video) => video.at).map((video) => video.id);
  const plannedAt = new Map(ordered.flatMap((video) => (video.at ? [[video.id, video.at] as const] : [])));
  const firstPlanned = [...plannedAt.values()].sort((left, right) => left.getTime() - right.getTime())[0] ?? null;
  // Var N:e dag (2026-12-20): a start kept from before, else the group's first planned day ahead, else today.
  const newRhythm = withStartDay(rhythmFrom({ weekdays: input.weekdays, time: input.time, everyDays: input.everyDays ?? null, startDay: input.startDay ?? null }), { previous: oldRhythm, firstPlanned });
  let moved = 0;
  if (!sameRhythm(oldRhythm, newRhythm)) {
    const spread = respreadByRhythm(planned, newRhythm, { taken: await takenPostTimes(organizationId, planned, "video") });
    if ("error" in spread) throw new ApiError(409, spread.error);
    // Only a film whose time changes is moved: a rhythm that gives the same times moves nothing.
    for (const entry of spread.filter((one) => plannedAt.get(one.id)?.getTime() !== one.at.getTime())) {
      const done = await prisma.scheduledPublish.updateMany({ where: { organizationId, kind: "video", targetId: entry.id, status: { in: PLANNED } }, data: { runAt: entry.at, nextAttemptAt: entry.at, attempts: 0 } });
      moved += done.count;
    }
  }
  await prisma.youTubeVideoGroup.update({ where: { id: group.id, organizationId }, data: { name, ...rhythmColumns(newRhythm) } });
  await audit(actor, "video_group_settings", `Ändrade filmgruppen ${name} (${rhythmText(newRhythm)}): ${moved} filmer fick nya tider.`);
  return { changed: 0, moved };
}

/** Dra och släpp: the group's new order; its planned times are given out again in that order (the group's own times only). */
export async function reorderVideoGroup(actor: Actor, id: string, order: string[]) {
  const { organizationId } = actor;
  const group = await groupOf(organizationId, id);
  const videos: OrderedPost[] = await orderedVideos(organizationId, group.id);
  const plan = reorderTimes(order, videos);
  if ("error" in plan) throw new ApiError(409, plan.error === "Ett inlägg finns två gånger i listan." ? "En film finns två gånger i listan." : plan.error);
  await prisma.$transaction(async (tx) => {
    for (const entry of plan.positions) await tx.youTubeVideo.updateMany({ where: { id: entry.id, organizationId, groupId: group.id }, data: { groupPosition: entry.position } });
    for (const entry of plan.moved) {
      const done = await tx.scheduledPublish.updateMany({ where: { organizationId, kind: "video", targetId: entry.id, status: { in: PLANNED } }, data: { runAt: entry.at, nextAttemptAt: entry.at, attempts: 0 } });
      if (!done.count) throw new ApiError(409, "En av filmerna laddas upp just nu. Försök igen om en stund.");
    }
  });
  await audit(actor, "video_group_order", `Ändrade ordningen i filmgruppen ${group.name}; ${plan.moved.length} filmer fick nya tider.`);
  return { moved: plan.moved.length };
}

/** The chosen films that are the company's, with their groups (each group with all its films). */
async function chosenWithGroups(organizationId: string, videoIds: string[]) {
  const chosen = await prisma.youTubeVideo.findMany({ where: { organizationId, id: { in: [...new Set(videoIds)] } }, select: { id: true, groupId: true } });
  const groupIds = [...new Set(chosen.flatMap((video) => (video.groupId ? [video.groupId] : [])))];
  const groups = await prisma.youTubeVideoGroup.findMany({ where: { organizationId, id: { in: groupIds } }, select: { id: true, name: true, createdAt: true, videos: { select: { id: true } } } });
  return { chosen, groups };
}

/** Dela upp: the chosen films leave their groups; a group whose every film is chosen is dissolved. Schedules stay as they are. */
export async function splitVideoGroups(actor: Actor, videoIds: string[]) {
  const { organizationId } = actor;
  const { chosen, groups } = await chosenWithGroups(organizationId, videoIds);
  if (!chosen.some((video) => video.groupId)) throw new ApiError(400, "Markera filmer som ligger i en grupp.");
  const plan = splitPlan(groups.map((group) => ({ id: group.id, postIds: group.videos.map((video) => video.id) })), chosen.map((video) => video.id));
  await prisma.$transaction(async (tx) => {
    if (plan.dissolve.length) await tx.youTubeVideo.updateMany({ where: { organizationId, groupId: { in: plan.dissolve } }, data: { groupId: null, groupPosition: 0 } });
    if (plan.out.length) await tx.youTubeVideo.updateMany({ where: { organizationId, id: { in: plan.out } }, data: { groupId: null, groupPosition: 0 } });
    if (plan.dissolve.length) await tx.youTubeVideoGroup.deleteMany({ where: { organizationId, id: { in: plan.dissolve }, videos: { none: {} } } });
  });
  const names = groups.filter((group) => plan.dissolve.includes(group.id)).map((group) => group.name);
  await audit(actor, "video_group_split", `Delade upp ${names.length ? `filmgruppen ${names.join(", ")}` : "filmgrupper"}${plan.out.length ? `; ${plan.out.length} filmer togs ur sin grupp` : ""}.`);
  return { dissolved: plan.dissolve.length, out: plan.out.length };
}

/** Slå ihop: the chosen films' groups and the chosen loose films become one group, ordered by their planned times. */
export async function mergeVideoGroups(actor: Actor, videoIds: string[]) {
  const { organizationId } = actor;
  const { chosen, groups } = await chosenWithGroups(organizationId, videoIds);
  const allIds = [...new Set([...groups.flatMap((group) => group.videos.map((video) => video.id)), ...chosen.map((video) => video.id)])];
  const items = await prisma.scheduledPublish.findMany({ where: { organizationId, kind: "video", targetId: { in: allIds }, status: { in: PLANNED } }, select: { targetId: true, runAt: true } });
  const at = new Map(items.map((item) => [item.targetId, item.runAt]));
  const positions = new Map((await prisma.youTubeVideo.findMany({ where: { organizationId, id: { in: allIds } }, select: { id: true, groupPosition: true } })).map((video) => [video.id, video.groupPosition]));
  const ordered = (id: string): OrderedPost => ({ id, position: positions.get(id) ?? 0, at: at.get(id) ?? null });
  const plan = mergePlan(groups.map((group) => ({ id: group.id, createdAt: group.createdAt, posts: group.videos.map((video) => ordered(video.id)) })), chosen.filter((video) => !video.groupId).map((video) => ordered(video.id)));
  if ("error" in plan) throw new ApiError(400, plan.error.replace("inlägg utanför", "filmer utanför").replace("Markera inlägg", "Markera filmer").replace("inlägg.", "filmer."));
  await prisma.$transaction(async (tx) => {
    for (const [position, id] of plan.order.entries()) await tx.youTubeVideo.updateMany({ where: { id, organizationId }, data: { groupId: plan.target, groupPosition: position } });
    await tx.youTubeVideoGroup.deleteMany({ where: { organizationId, id: { in: groups.map((group) => group.id).filter((id) => id !== plan.target) }, videos: { none: {} } } });
  });
  const target = groups.find((group) => group.id === plan.target)!;
  await audit(actor, "video_group_merge", `Slog ihop ${groups.length} filmgrupper${chosen.some((video) => !video.groupId) ? " och filmer utanför" : ""} till gruppen ${target.name} (${plan.order.length} filmer).`);
  return { groupId: plan.target, count: plan.order.length };
}

/** Avbryt gruppen: every planned film of the group is cancelled (the films stay, in the group); one being uploaded is left. */
export async function cancelVideoGroup(actor: Actor, id: string) {
  const { organizationId } = actor;
  const group = await groupOf(organizationId, id);
  const videos = await prisma.youTubeVideo.findMany({ where: { organizationId, groupId: group.id }, select: { id: true } });
  const done = await prisma.scheduledPublish.updateMany({ where: { organizationId, kind: "video", targetId: { in: videos.map((video) => video.id) }, status: { in: PLANNED } },
    data: { status: "cancelled", cancelledById: actor.userId, cancelledAt: new Date(), result: "Gruppen avbröts. Filmen finns kvar." } });
  await audit(actor, "video_group_cancel", `Avbröt filmgruppen ${group.name}: ${done.count} schemalagda filmer avbröts.`);
  return { cancelled: done.count };
}
