import { Prisma as PrismaSql, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/kfid/errors";
import { WORK_GROUP_LIMIT, workGroupInputSchema, workGroupProblem, type WorkGroupView } from "./work-groups";

/**
 * Grupper on the server (2026-12-04; the rules: ./work-groups.ts). Every read and write is bound to the caller's company,
 * and the database checks it again (composite keys to the company's groups and memberships). Only an admin changes a group;
 * every active member reads the groups (the pickers and "Mina" need them). People are counted only while their membership and
 * account are active.
 */

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * SQL for "Mina" (Grupper, 2026-12-04): the job `alias` is an open job of one of the person's groups that nobody has taken – the
 * person is an active member of the group in the company. One uncorrelated subquery, as the lists' booked set.
 */
export function myGroupJobSql(alias: string, organizationId: string, userId: string) {
  const column = (name: string) => PrismaSql.raw(`${alias}."${name}"`);
  return PrismaSql.sql`(${column("assignedToUserId")} is null and ${column("assignedGroupId")} in (select g."groupId" from "WorkGroupMember" g
    join "OrganizationMember" m on m."organizationId" = g."organizationId" and m."userId" = g."userId" and m."isActive"
    where g."organizationId" = ${organizationId} and g."userId" = ${userId}))`;
}
const activeMember = { isActive: true, user: { isActive: true } } as const;
const NOT_FOUND = "Gruppen hittades inte.";

/** The company's groups with their active members, by name. */
export async function listWorkGroups(organizationId: string, db: Db = prisma): Promise<WorkGroupView[]> {
  const rows = await db.workGroup.findMany({
    where: { organizationId }, orderBy: { name: "asc" }, take: WORK_GROUP_LIMIT,
    select: { id: true, name: true, version: true, leadUserId: true, members: { where: { member: activeMember }, select: { userId: true, member: { select: { user: { select: { name: true, email: true } } } } }, take: 500 } },
  });
  return rows.map((row) => {
    const members = row.members.map((item) => ({ id: item.userId, name: item.member.user.name || item.member.user.email || "" })).sort((a, b) => a.name.localeCompare(b.name, "sv"));
    const lead = row.leadUserId ? members.find((member) => member.id === row.leadUserId) ?? null : null;
    return { id: row.id, name: row.name, version: row.version, leadUserId: lead?.id ?? null, leadName: lead?.name ?? "", members };
  });
}

/** The groups the person is an active member of (for "Mina", the notices and "Jag tar den"). */
export async function myWorkGroupIds(organizationId: string, userId: string, db: Db = prisma): Promise<string[]> {
  const rows = await db.workGroupMember.findMany({ where: { organizationId, userId, member: activeMember }, select: { groupId: true }, take: WORK_GROUP_LIMIT });
  return rows.map((row) => row.groupId);
}

/** The groups the person leads (Gruppansvarig) while still an active member of them. */
export async function ledWorkGroupIds(organizationId: string, userId: string, db: Db = prisma): Promise<string[]> {
  const rows = await db.workGroup.findMany({ where: { organizationId, leadUserId: userId, members: { some: { userId, member: activeMember } } }, select: { id: true }, take: WORK_GROUP_LIMIT });
  return rows.map((row) => row.id);
}

/** A group of the company (404 otherwise), with its name. */
export async function requireWorkGroup(organizationId: string, groupId: string, db: Db = prisma) {
  const group = await db.workGroup.findFirst({ where: { id: groupId, organizationId }, select: { id: true, name: true, leadUserId: true } });
  if (!group) throw new ApiError(404, NOT_FOUND);
  return group;
}

/** The active members of a group (user ids). */
export async function workGroupMemberIds(organizationId: string, groupId: string, db: Db = prisma): Promise<string[]> {
  const rows = await db.workGroupMember.findMany({ where: { organizationId, groupId, member: activeMember }, select: { userId: true }, take: 500 });
  return rows.map((row) => row.userId);
}

export async function isWorkGroupMember(organizationId: string, groupId: string, userId: string, db: Db = prisma) {
  return Boolean(await db.workGroupMember.findFirst({ where: { organizationId, groupId, userId, member: activeMember }, select: { id: true } }));
}

/** The Gruppansvarig of a group while still an active member of it, else null (the admins). */
export async function workGroupLead(organizationId: string, groupId: string, db: Db = prisma): Promise<string | null> {
  const group = await db.workGroup.findFirst({ where: { id: groupId, organizationId }, select: { leadUserId: true } });
  if (!group?.leadUserId) return null;
  return (await isWorkGroupMember(organizationId, groupId, group.leadUserId, db)) ? group.leadUserId : null;
}

/**
 * The people a group's job tells (the notice "Tilldelad dig" to a group): its active members, never the person who saved it.
 */
export async function workGroupRecipients(organizationId: string, groupId: string, actorId: string, db: Db = prisma) {
  return (await workGroupMemberIds(organizationId, groupId, db)).filter((userId) => userId !== actorId);
}

type Admin = { organizationId: string; userId: string; admin: boolean };
const requireAdmin = (caller: Admin) => { if (!caller.admin) throw new ApiError(403, "Bara en företagsadministratör kan ändra grupper."); };

/** Ny grupp and Ändra grupp: the name, who is in it and the Gruppansvarig. Admin only; every person must be an active member. */
export async function saveWorkGroup(caller: Admin, raw: unknown) {
  requireAdmin(caller);
  const input = workGroupInputSchema.parse(raw);
  const memberIds = [...new Set(input.memberIds)];
  const problem = workGroupProblem({ leadUserId: input.leadUserId, memberIds });
  if (problem) throw new ApiError(422, problem);
  const members = memberIds.length ? await prisma.organizationMember.findMany({ where: { organizationId: caller.organizationId, userId: { in: memberIds }, ...activeMember }, select: { userId: true } }) : [];
  if (members.length !== memberIds.length) throw new ApiError(400, "Någon i gruppen är inte aktiv medarbetare i företaget.");
  const name = input.name.replace(/\s+/g, " ").trim();
  const same = await prisma.workGroup.findFirst({ where: { organizationId: caller.organizationId, name: { equals: name, mode: "insensitive" }, ...(input.id ? { id: { not: input.id } } : {}) }, select: { id: true } });
  if (same) throw new ApiError(409, "Det finns redan en grupp med det namnet.");
  return prisma.$transaction(async (tx) => {
    let groupId = input.id ?? null;
    if (groupId) {
      const changed = await tx.workGroup.updateMany({ where: { id: groupId, organizationId: caller.organizationId, ...(input.version ? { version: input.version } : {}) }, data: { name, leadUserId: input.leadUserId, updatedById: caller.userId, version: { increment: 1 } } });
      if (!changed.count) {
        if (await tx.workGroup.findFirst({ where: { id: groupId, organizationId: caller.organizationId }, select: { id: true } })) throw new ApiError(409, "Gruppen har ändrats av någon annan. Läs in den igen.");
        throw new ApiError(404, NOT_FOUND);
      }
      await tx.workGroupMember.deleteMany({ where: { organizationId: caller.organizationId, groupId, userId: { notIn: memberIds } } });
    } else {
      if (await tx.workGroup.count({ where: { organizationId: caller.organizationId } }) >= WORK_GROUP_LIMIT) throw new ApiError(422, `Högst ${WORK_GROUP_LIMIT} grupper.`);
      groupId = (await tx.workGroup.create({ data: { organizationId: caller.organizationId, name, leadUserId: input.leadUserId, createdById: caller.userId, updatedById: caller.userId }, select: { id: true } })).id;
    }
    if (memberIds.length) await tx.workGroupMember.createMany({ data: memberIds.map((userId) => ({ organizationId: caller.organizationId, groupId: groupId!, userId })), skipDuplicates: true });
    // A group's name follows its open jobs that nobody has taken yet (the name stands for Ansvarig there).
    if (input.id) await renameOpenGroupJobs(tx, caller.organizationId, groupId, name);
    await tx.administrationEvent.create({ data: { organizationId: caller.organizationId, actorId: caller.userId, action: input.id ? "work_group_updated" : "work_group_created",
      detail: `${input.id ? "Ändrade" : "Skapade"} gruppen ${name} (${memberIds.length} ${memberIds.length === 1 ? "person" : "personer"}${input.leadUserId ? ", med gruppansvarig" : ""}).` } });
    return { id: groupId };
  });
}

async function renameOpenGroupJobs(tx: Prisma.TransactionClient, organizationId: string, groupId: string, name: string) {
  await tx.workflowTask.updateMany({ where: { organizationId, assignedGroupId: groupId, assignedToUserId: null }, data: { assignedToName: name } });
  await tx.formSchedule.updateMany({ where: { organizationId, assignedGroupId: groupId, assignedToUserId: null }, data: { assignedToName: name } });
  await tx.maintenancePlan.updateMany({ where: { organizationId, assignedGroupId: groupId, assignedToUserId: null }, data: { assignedToName: name } });
  await tx.plannedActivity.updateMany({ where: { organizationId, assignedGroupId: groupId, assignedToUserId: null }, data: { assignedToName: name } });
}

/**
 * Ta bort gruppen (admin): the jobs let go of it first. An open job nobody has taken has no responsible afterwards (its notices
 * are no longer shown, since they follow the job); a job someone took keeps that person. Everything else is unchanged.
 */
export async function deleteWorkGroup(caller: Admin, groupId: string) {
  requireAdmin(caller);
  return prisma.$transaction(async (tx) => {
    const group = await requireWorkGroup(caller.organizationId, groupId, tx);
    const where = { organizationId: caller.organizationId, assignedGroupId: groupId };
    const open = { ...where, assignedToUserId: null };
    await tx.workflowTask.updateMany({ where: open, data: { assignedGroupId: null, assignedToName: "" } });
    await tx.workflowTask.updateMany({ where, data: { assignedGroupId: null } });
    await tx.formSchedule.updateMany({ where: open, data: { assignedGroupId: null, assignedToName: "" } });
    await tx.formSchedule.updateMany({ where, data: { assignedGroupId: null } });
    await tx.maintenancePlan.updateMany({ where: open, data: { assignedGroupId: null, assignedToName: "" } });
    await tx.maintenancePlan.updateMany({ where, data: { assignedGroupId: null } });
    await tx.plannedActivity.updateMany({ where: open, data: { assignedGroupId: null, assignedToName: "" } });
    await tx.plannedActivity.updateMany({ where, data: { assignedGroupId: null } });
    await tx.selfInspectionDeviation.updateMany({ where: { organizationId: caller.organizationId, responsibleGroupId: groupId }, data: { responsibleGroupId: null } });
    await tx.workGroup.deleteMany({ where: { id: groupId, organizationId: caller.organizationId } });
    await tx.administrationEvent.create({ data: { organizationId: caller.organizationId, actorId: caller.userId, action: "work_group_removed", detail: `Tog bort gruppen ${group.name}.` } });
    return { ok: true };
  });
}

/**
 * Ansvarig as a save sends it (a person, a group, or both when a person in the group has it), against what is stored. `groupId`
 * left out (an older caller, or the picker showing the person who took a group's job) keeps the stored group while the person is
 * in it. A group must be the company's; a person sent with a group must be in it. The person themself is checked by the caller's
 * own member rules. Returns the pair to store and the name Ansvarig shows (the group's while nobody has taken it).
 */
export async function resolveJobAssignment(organizationId: string, chosen: { userId: string | null; groupId?: string | null; name: string }, current: { assignedToUserId: string | null; assignedGroupId: string | null } | null, db: Db = prisma) {
  let pair: { assignedToUserId: string | null; assignedGroupId: string | null };
  if (chosen.groupId) {
    await requireWorkGroup(organizationId, chosen.groupId, db).catch(() => { throw new ApiError(400, "Gruppen finns inte i företaget."); });
    // A job saved as it is (the person who took it, the same group) is never refused because the person has left the group since.
    const unchanged = current?.assignedGroupId === chosen.groupId && current.assignedToUserId === chosen.userId;
    if (chosen.userId && !unchanged && !(await isWorkGroupMember(organizationId, chosen.groupId, chosen.userId, db))) throw new ApiError(400, "Personen är inte med i gruppen.");
    pair = { assignedToUserId: chosen.userId, assignedGroupId: chosen.groupId };
  } else if (chosen.groupId === null) {
    pair = { assignedToUserId: chosen.userId, assignedGroupId: null };
  } else {
    const keep = Boolean(chosen.userId && current?.assignedGroupId && (chosen.userId === current.assignedToUserId || await isWorkGroupMember(organizationId, current.assignedGroupId, chosen.userId, db)));
    pair = { assignedToUserId: chosen.userId, assignedGroupId: chosen.userId ? (keep ? current!.assignedGroupId : null) : current?.assignedGroupId && !current.assignedToUserId ? current.assignedGroupId : null };
  }
  const groupName = pair.assignedGroupId && !pair.assignedToUserId ? await groupAssigneeName(organizationId, pair.assignedGroupId, db) : null;
  return { ...pair, assignedToName: groupName ?? (pair.assignedToUserId ? chosen.name : "") };
}

/**
 * The choice of Ansvarig on the server: a group must be the company's; returns the name it gives the job. A person is checked by
 * the caller's own rules (the existing member checks), so this only handles the group.
 */
export async function groupAssigneeName(organizationId: string, groupId: string | null | undefined, db: Db = prisma) {
  if (!groupId) return null;
  const group = await db.workGroup.findFirst({ where: { id: groupId, organizationId }, select: { name: true } });
  if (!group) throw new ApiError(400, "Gruppen finns inte i företaget.");
  return group.name;
}
