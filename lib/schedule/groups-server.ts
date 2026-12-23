import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/kfid/errors";
import { ACTIVE_STATUSES } from "./labels";
import {
  appendPositions, cleanGroupSettings, groupChannels, groupNameProblem, groupPostDefaults, groupSettingsProblem, groupState, GROUP_POSTS_MAX, inheritedChanges, inOrder,
  mergePlan, reorderTimes, respreadByRhythm, splitPlan, type GroupSettings, type GroupShared, type GroupState, type OrderedPost,
} from "./groups";
import { confirmQueue, rhythmColumns, rhythmFrom, rhythmProblem, rhythmText, sameRhythm, withStartDay, type Rhythm } from "./rhythm";
import { takenPostTimes } from "./rhythm-server";
import { cancelItem, postOf, postScheduleProblem, schedulePost, type Actor } from "./server";

/**
 * Grupper av inlägg (2026-12-01) on the server (the rules: lib/schedule/groups.ts). Every function takes the company the API
 * checked, and every row read or written is that company's: a group, its posts and their schedules. Scheduling goes through the same
 * Schemalägg as one post (its content's hash, its own item under Schemalagt, a time that has passed refused, the admin's tick), and
 * the spread is refused when the times are no longer the ones the admin saw. Every change is in the company's audit, never a text.
 */
async function audit(actor: Actor, action: string, detail: string) {
  await prisma.administrationEvent.create({ data: { actorId: actor.userId, organizationId: actor.organizationId, action, detail: detail.slice(0, 500) } });
}

const groupSelect = {
  id: true, name: true, weekdays: true, time: true, everyDays: true, startDay: true, toFacebook: true, toInstagram: true, toLinkedIn: true, hashtags: true, link: true, campaignLinks: true, aiGenerated: true,
  template: true, logoVariant: true, logoSize: true, logoPlate: true, createdAt: true,
} as const;
type GroupRow = { id: string; name: string; weekdays: number[]; time: string; everyDays: number | null; startDay: string | null; createdAt: Date } & GroupShared & { template: string | null; logoVariant: string | null; logoSize: string | null; logoPlate: string | null };
const sharedOf = (row: GroupShared): GroupShared => ({ toFacebook: row.toFacebook, toInstagram: row.toInstagram, toLinkedIn: row.toLinkedIn, hashtags: row.hashtags, link: row.link, campaignLinks: row.campaignLinks, aiGenerated: row.aiGenerated });

/** One group as the page shows it. */
export type GroupView = {
  id: string; name: string; weekdays: number[]; time: string;
  /** Var N:e dag (2026-12-20): every N:th day from startDay, or null (the weekdays). */
  everyDays: number | null; startDay: string | null;
  channels: string[]; postIds: string[]; count: number;
  /** The first planned time of the group's posts, or null. */
  next: string | null; planned: number; state: GroupState;
} & GroupShared & { template: string | null; logoVariant: string | null; logoSize: string | null; logoPlate: string | null };

async function groupOf(organizationId: string, id: string): Promise<GroupRow> {
  const row = await prisma.postGroup.findFirst({ where: { id, organizationId }, select: groupSelect });
  if (!row) throw new ApiError(404, "Gruppen finns inte.");
  return row;
}

/** The group's posts with their planned times (an active, not running schedule), in the group's order. */
async function orderedPosts(organizationId: string, groupId: string) {
  const posts = await prisma.socialPost.findMany({ where: { organizationId, groupId }, select: { id: true, groupPosition: true, status: true, heading: true } });
  const items = await prisma.scheduledPublish.findMany({ where: { organizationId, kind: "post", targetId: { in: posts.map((post) => post.id) }, status: { in: ["scheduled", "needs_approval"] } }, select: { id: true, targetId: true, runAt: true } });
  const at = new Map(items.map((item) => [item.targetId, item.runAt]));
  return inOrder(posts.map((post) => ({ id: post.id, position: post.groupPosition, at: at.get(post.id) ?? null, status: post.status, heading: post.heading })));
}

export async function listGroups(organizationId: string): Promise<GroupView[]> {
  const groups = await prisma.postGroup.findMany({ where: { organizationId }, orderBy: { createdAt: "desc" }, take: 100, select: groupSelect });
  if (!groups.length) return [];
  const posts = await prisma.socialPost.findMany({ where: { organizationId, groupId: { in: groups.map((group) => group.id) } }, select: { id: true, groupId: true, groupPosition: true, status: true } });
  const items = await prisma.scheduledPublish.findMany({ where: { organizationId, kind: "post", targetId: { in: posts.map((post) => post.id) }, status: { in: [...ACTIVE_STATUSES, "failed"] } }, select: { targetId: true, status: true, runAt: true }, orderBy: { runAt: "asc" } });
  return groups.map((group) => {
    const mine = posts.filter((post) => post.groupId === group.id);
    const ids = new Set(mine.map((post) => post.id));
    const own = items.filter((item) => ids.has(item.targetId));
    const active = own.filter((item) => (ACTIVE_STATUSES as readonly string[]).includes(item.status));
    const at = new Map(active.map((item) => [item.targetId, item.runAt]));
    const ordered = inOrder(mine.map((post) => ({ id: post.id, position: post.groupPosition, at: at.get(post.id) ?? null })));
    // Ärende #14 (2026-12-03): the next one is the first approved item, whenever its time is – the same rule as the summary and the
    // list under Schemalagt (lib/schedule/summary.ts). It used to leave out an item more than an hour late, so the group could say
    // "Inget schemalagt" while the list showed the post as Schemalagt.
    const upcoming = active.filter((item) => item.status === "scheduled");
    const { createdAt: _created, ...rest } = group; void _created;
    return {
      ...rest, channels: groupChannels(group), postIds: ordered.map((post) => post.id), count: mine.length,
      next: upcoming[0]?.runAt.toISOString() ?? null, planned: active.length, state: groupState(mine, own),
    };
  });
}

/** Posts that have left every group leave nothing behind: an empty group is removed (only the company's own). */
export async function dropEmptyGroups(organizationId: string) {
  await prisma.postGroup.deleteMany({ where: { organizationId, posts: { none: {} } } });
}

/** The defaults a new post in the group starts with, and its place last in the group. */
export async function groupPostStart(organizationId: string, groupId: string) {
  const group = await groupOf(organizationId, groupId);
  const count = await prisma.socialPost.count({ where: { organizationId, groupId } });
  if (count >= GROUP_POSTS_MAX) throw new ApiError(409, `En grupp kan ha högst ${GROUP_POSTS_MAX} inlägg.`);
  return groupPostDefaults(group);
}

/** A new post joins the group last (Nytt inlägg i gruppen). */
export async function joinGroup(actor: Actor, postId: string, groupId: string) {
  const group = await groupOf(actor.organizationId, groupId);
  const last = await prisma.socialPost.findFirst({ where: { organizationId: actor.organizationId, groupId: group.id }, orderBy: { groupPosition: "desc" }, select: { groupPosition: true } });
  await prisma.socialPost.updateMany({ where: { id: postId, organizationId: actor.organizationId }, data: { groupId: group.id, groupPosition: (last?.groupPosition ?? -1) + 1 } });
}

export type GroupScheduleInput = {
  /** An existing group, or a new one by its name. */
  groupId?: string | null; name?: string | null;
  weekdays: number[]; time: string; fromDay?: string | null;
  /** Var N:e dag (2026-12-20); a missing start is the first day (fromDay). */
  everyDays?: number | null; startDay?: string | null;
  /** The ticked posts in their order, each with the time the admin saw. */
  items: { postId: string; at: string }[];
};

/**
 * Schemalägg with ticked posts: the posts join the group (a new one with its name, or the chosen one, whose rhythm becomes the one
 * chosen in the dialog) and each is scheduled at the time the admin saw – the server spreads them again by the rhythm and the other
 * posts' times, and nothing is scheduled when the times differ. Every post is checked first (the same rules as Publicera).
 */
export async function scheduleGroup(actor: Actor, input: GroupScheduleInput) {
  const { organizationId } = actor;
  const chosenRhythm: Rhythm = { weekdays: input.weekdays, time: input.time, everyDays: input.everyDays ?? null, startDay: input.startDay ?? null };
  const rhythmIssue = rhythmProblem(chosenRhythm);
  if (rhythmIssue) throw new ApiError(400, rhythmIssue);
  const rhythm = withStartDay(chosenRhythm, { fromDay: input.fromDay ?? null });
  const postIds = input.items.map((item) => item.postId);
  if (!postIds.length) throw new ApiError(400, "Markera minst ett inlägg.");
  const existing = input.groupId ? await groupOf(organizationId, input.groupId) : null;
  if (!existing) { const problem = groupNameProblem(input.name ?? ""); if (problem) throw new ApiError(400, problem); }
  const headings = new Map<string, string>();
  const first = await postOf(organizationId, postIds[0]);
  for (const postId of postIds) {
    const post = postId === postIds[0] ? first : await postOf(organizationId, postId);
    if (!post) throw new ApiError(409, "Ett av inläggen är borttaget. Ladda om sidan.");
    const problem = await postScheduleProblem(organizationId, post);
    if (problem) throw new ApiError(409, `${post.heading || "Utan rubrik"}: ${problem}`);
    headings.set(postId, post.heading || "Utan rubrik");
  }
  const members = existing ? await prisma.socialPost.findMany({ where: { organizationId, groupId: existing.id }, select: { id: true, groupPosition: true } }) : [];
  const joining = postIds.filter((id) => !members.some((member) => member.id === id));
  if (members.length + joining.length > GROUP_POSTS_MAX) throw new ApiError(409, `En grupp kan ha högst ${GROUP_POSTS_MAX} inlägg.`);
  const plan = confirmQueue(input.items, rhythm, { taken: await takenPostTimes(organizationId, postIds), fromDay: input.fromDay ?? null });
  if ("error" in plan) throw new ApiError(409, plan.error);
  const normalized = rhythmColumns(rhythm);
  const group = existing
    ? await prisma.postGroup.update({ where: { id: existing.id, organizationId }, data: normalized, select: { id: true, name: true } })
    : await prisma.postGroup.create({ data: {
      organizationId, name: (input.name ?? "").trim().slice(0, 80), ...normalized, createdById: actor.userId,
      toFacebook: first!.toFacebook, toInstagram: first!.toInstagram, toLinkedIn: Boolean((first as unknown as { toLinkedIn?: boolean }).toLinkedIn), hashtags: first!.hashtags, link: first!.link,
      campaignLinks: first!.campaignLinks, aiGenerated: first!.aiGenerated, template: first!.template, logoVariant: first!.logoVariant, logoSize: first!.logoSize, logoPlate: first!.logoPlate,
    }, select: { id: true, name: true } });
  // New members join last in the order they were ticked; posts already in the group keep their place.
  for (const entry of appendPositions(members.map((member) => ({ id: member.id, position: member.groupPosition })), postIds))
    await prisma.socialPost.updateMany({ where: { id: entry.id, organizationId }, data: { groupId: group.id, groupPosition: entry.position } });
  let scheduled = 0;
  const skipped: string[] = [];
  for (const entry of plan) {
    try { await schedulePost(actor, entry.postId, input.items.find((item) => item.postId === entry.postId)!.at); scheduled += 1; }
    catch (error) { skipped.push(`${headings.get(entry.postId)}: ${error instanceof Error ? error.message : "kunde inte schemaläggas"}`); }
  }
  await dropEmptyGroups(organizationId);
  await audit(actor, "group_schedule", `Schemalade ${scheduled} inlägg i gruppen ${group.name} (${rhythmText(rhythm)})${skipped.length ? `, ${skipped.length} inte` : ""}.`);
  return { groupId: group.id, scheduled, skipped };
}

/**
 * Inställningar: the group's name, rhythm and shared settings. A post that still has the group's old value follows the new one (its
 * schedule then waits for approval, as after any change); a post with its own value keeps it. A new rhythm moves the group's planned
 * posts to the rhythm's next free times, in the group's order.
 */
export async function updateGroup(actor: Actor, id: string, input: GroupSettings) {
  const { organizationId } = actor;
  const settings = cleanGroupSettings(input);
  const problem = groupSettingsProblem(settings);
  if (problem) throw new ApiError(400, problem);
  const group = await groupOf(organizationId, id);
  const before = sharedOf(group);
  const after = sharedOf(settings);
  const posts = await prisma.socialPost.findMany({ where: { organizationId, groupId: group.id, status: { in: ["draft", "failed"] } }, select: { id: true, toFacebook: true, toInstagram: true, toLinkedIn: true, hashtags: true, link: true, campaignLinks: true, aiGenerated: true } });
  const { updatePost } = await import("@/lib/meta/server");
  let changed = 0;
  for (const post of posts) {
    const changes = inheritedChanges(post, before, after);
    if (!Object.keys(changes).length) continue;
    try { await updatePost(actor, post.id, changes); changed += 1; } catch { /* a post being published keeps its value */ }
  }
  const oldRhythm = rhythmFrom(group);
  const ordered = await orderedPosts(organizationId, group.id);
  const planned = ordered.filter((post) => post.at).map((post) => post.id);
  const plannedAt = new Map(ordered.flatMap((post) => (post.at ? [[post.id, post.at] as const] : [])));
  const firstPlanned = [...plannedAt.values()].sort((left, right) => left.getTime() - right.getTime())[0] ?? null;
  // Var N:e dag (2026-12-20): a start kept from before, else the group's first planned day ahead, else today.
  const newRhythm = withStartDay(rhythmFrom(settings), { previous: oldRhythm, firstPlanned });
  let moved = 0;
  if (!sameRhythm(oldRhythm, newRhythm)) {
    const spread = respreadByRhythm(planned, newRhythm, { taken: await takenPostTimes(organizationId, planned) });
    if ("error" in spread) throw new ApiError(409, spread.error);
    // Only a post whose time changes is moved: a rhythm that gives the same times moves nothing.
    for (const entry of spread.filter((one) => plannedAt.get(one.id)?.getTime() !== one.at.getTime())) {
      const done = await prisma.scheduledPublish.updateMany({ where: { organizationId, kind: "post", targetId: entry.id, status: { in: ["scheduled", "needs_approval"] } }, data: { runAt: entry.at, nextAttemptAt: entry.at, attempts: 0 } });
      moved += done.count;
    }
  }
  await prisma.postGroup.update({ where: { id: group.id, organizationId }, data: { name: settings.name, ...rhythmColumns(newRhythm), ...after } });
  await audit(actor, "group_settings", `Ändrade gruppen ${settings.name} (${rhythmText(newRhythm)}): ${changed} inlägg följde de nya inställningarna, ${moved} fick nya tider.`);
  return { changed, moved };
}

/** Dra och släpp: the group's new order; its planned times are given out again in that order (the group's own times only). */
export async function reorderGroup(actor: Actor, id: string, order: string[]) {
  const { organizationId } = actor;
  const group = await groupOf(organizationId, id);
  const posts: OrderedPost[] = await orderedPosts(organizationId, group.id);
  const plan = reorderTimes(order, posts);
  if ("error" in plan) throw new ApiError(409, plan.error);
  await prisma.$transaction(async (tx) => {
    for (const entry of plan.positions) await tx.socialPost.updateMany({ where: { id: entry.id, organizationId, groupId: group.id }, data: { groupPosition: entry.position } });
    for (const entry of plan.moved) {
      const done = await tx.scheduledPublish.updateMany({ where: { organizationId, kind: "post", targetId: entry.id, status: { in: ["scheduled", "needs_approval"] } }, data: { runAt: entry.at, nextAttemptAt: entry.at, attempts: 0 } });
      if (!done.count) throw new ApiError(409, "Ett av inläggen publiceras just nu. Försök igen om en stund.");
    }
  });
  await audit(actor, "group_order", `Ändrade ordningen i gruppen ${group.name}; ${plan.moved.length} inlägg fick nya tider.`);
  return { moved: plan.moved.length };
}

/** The chosen posts that are the company's, with their groups (each group with all its posts). */
async function chosenWithGroups(organizationId: string, postIds: string[]) {
  const chosen = await prisma.socialPost.findMany({ where: { organizationId, id: { in: [...new Set(postIds)] } }, select: { id: true, groupId: true } });
  const groupIds = [...new Set(chosen.flatMap((post) => (post.groupId ? [post.groupId] : [])))];
  const groups = await prisma.postGroup.findMany({ where: { organizationId, id: { in: groupIds } }, select: { id: true, name: true, createdAt: true, posts: { select: { id: true } } } });
  return { chosen, groups };
}

/** Dela upp: the chosen posts leave their groups; a group whose every post is chosen is dissolved. Schedules stay as they are. */
export async function splitGroups(actor: Actor, postIds: string[]) {
  const { organizationId } = actor;
  const { chosen, groups } = await chosenWithGroups(organizationId, postIds);
  if (!chosen.some((post) => post.groupId)) throw new ApiError(400, "Markera inlägg som ligger i en grupp.");
  const plan = splitPlan(groups.map((group) => ({ id: group.id, postIds: group.posts.map((post) => post.id) })), chosen.map((post) => post.id));
  await prisma.$transaction(async (tx) => {
    if (plan.dissolve.length) await tx.socialPost.updateMany({ where: { organizationId, groupId: { in: plan.dissolve } }, data: { groupId: null, groupPosition: 0 } });
    if (plan.out.length) await tx.socialPost.updateMany({ where: { organizationId, id: { in: plan.out } }, data: { groupId: null, groupPosition: 0 } });
    if (plan.dissolve.length) await tx.postGroup.deleteMany({ where: { organizationId, id: { in: plan.dissolve }, posts: { none: {} } } });
  });
  const names = groups.filter((group) => plan.dissolve.includes(group.id)).map((group) => group.name);
  await audit(actor, "group_split", `Delade upp ${names.length ? `gruppen ${names.join(", ")}` : "grupper"}${plan.out.length ? `; ${plan.out.length} inlägg togs ur sin grupp` : ""}.`);
  return { dissolved: plan.dissolve.length, out: plan.out.length };
}

/** Dela upp hela gruppen: every post leaves it, and the group is removed. */
export async function dissolveGroup(actor: Actor, id: string) {
  const group = await groupOf(actor.organizationId, id);
  const posts = await prisma.socialPost.findMany({ where: { organizationId: actor.organizationId, groupId: group.id }, select: { id: true } });
  if (!posts.length) { await dropEmptyGroups(actor.organizationId); return { dissolved: 1, out: 0 }; }
  return splitGroups(actor, posts.map((post) => post.id));
}

/** Slå ihop: the chosen posts' groups and the chosen loose posts become one group, ordered by their planned times. */
export async function mergeGroups(actor: Actor, postIds: string[]) {
  const { organizationId } = actor;
  const { chosen, groups } = await chosenWithGroups(organizationId, postIds);
  const allIds = [...new Set([...groups.flatMap((group) => group.posts.map((post) => post.id)), ...chosen.map((post) => post.id)])];
  const items = await prisma.scheduledPublish.findMany({ where: { organizationId, kind: "post", targetId: { in: allIds }, status: { in: ["scheduled", "needs_approval"] } }, select: { targetId: true, runAt: true } });
  const at = new Map(items.map((item) => [item.targetId, item.runAt]));
  const positions = new Map((await prisma.socialPost.findMany({ where: { organizationId, id: { in: allIds } }, select: { id: true, groupPosition: true } })).map((post) => [post.id, post.groupPosition]));
  const ordered = (id: string): OrderedPost => ({ id, position: positions.get(id) ?? 0, at: at.get(id) ?? null });
  const plan = mergePlan(groups.map((group) => ({ id: group.id, createdAt: group.createdAt, posts: group.posts.map((post) => ordered(post.id)) })), chosen.filter((post) => !post.groupId).map((post) => ordered(post.id)));
  if ("error" in plan) throw new ApiError(400, plan.error);
  await prisma.$transaction(async (tx) => {
    for (const [position, id] of plan.order.entries()) await tx.socialPost.updateMany({ where: { id, organizationId }, data: { groupId: plan.target, groupPosition: position } });
    await tx.postGroup.deleteMany({ where: { organizationId, id: { in: groups.map((group) => group.id).filter((id) => id !== plan.target) }, posts: { none: {} } } });
  });
  const target = groups.find((group) => group.id === plan.target)!;
  await audit(actor, "group_merge", `Slog ihop ${groups.length} grupper${chosen.some((post) => !post.groupId) ? " och inlägg utanför" : ""} till gruppen ${target.name} (${plan.order.length} inlägg).`);
  return { groupId: plan.target, count: plan.order.length };
}

/** Avbryt gruppen: every planned post of the group is cancelled (the drafts stay, in the group); one being published is left. */
export async function cancelGroup(actor: Actor, id: string) {
  const { organizationId } = actor;
  const group = await groupOf(organizationId, id);
  const posts = await prisma.socialPost.findMany({ where: { organizationId, groupId: group.id }, select: { id: true } });
  const done = await prisma.scheduledPublish.updateMany({ where: { organizationId, kind: "post", targetId: { in: posts.map((post) => post.id) }, status: { in: ["scheduled", "needs_approval"] } },
    data: { status: "cancelled", cancelledById: actor.userId, cancelledAt: new Date(), result: "Gruppen avbröts. Utkastet finns kvar." } });
  await audit(actor, "group_cancel", `Avbröt gruppen ${group.name}: ${done.count} schemalagda inlägg avbröts.`);
  return { cancelled: done.count };
}

/** Avbryt markerade: each chosen item as Avbryt does it; one that cannot be cancelled (running, done) is counted as skipped. */
export async function cancelMany(actor: Actor, ids: string[]) {
  let cancelled = 0;
  let skipped = 0;
  for (const id of [...new Set(ids)]) {
    try { await cancelItem(actor, id); cancelled += 1; } catch (error) { if (error instanceof ApiError && (error.status === 404 || error.status === 409)) skipped += 1; else throw error; }
  }
  return { cancelled, skipped };
}

