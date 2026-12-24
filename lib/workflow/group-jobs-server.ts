import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/kfid/errors";
import { followWorkOrder, requireFollowingLevels } from "@/lib/kfid/work-order-link-server";
import { requireSavedTaskLevels } from "@/lib/self-inspection/levels-server";
import { taskSnapshot } from "@/lib/traceability/record-changes";
import { recordChange } from "@/lib/traceability/record-changes-server";
import { assigneeReadRefusal, memberMayReadJob } from "./assignee-access";
import { publishTaskChange } from "./live-bus";
import { hasWorkflowPermission, workflowSubjectForTask, type WorkflowPermissionProfile } from "./permissions";
import { recordAssignment } from "./task-assignment-notice";
import { handOutRefusal, takeRefusal } from "./work-groups";
import { isWorkGroupMember, workGroupLead } from "./work-groups-server";

/**
 * "Jag tar den" and Dela ut on a work order or task (Grupper, 2026-12-04; the rules: ./work-groups.ts). One of the group's
 * members takes the group's open job and becomes its only responsible person – it leaves the others' Mina and their notices go;
 * the Gruppansvarig (or an admin) hands it to a member of the group. The group stays on the job. A person's own act in the app,
 * never an API key's. Nothing else changes: the person still works with their own rights, and must be able to read the job.
 * A linked task's responsible is its work order's, so taking a task takes its work order.
 */
export type GroupJobCaller = { organizationId: string; user: { id: string; name: string | null; email: string }; admin: boolean; workflowPermissions: WorkflowPermissionProfile; integration?: unknown };

export async function takeGroupJob(caller: GroupJobCaller, taskId: string, handOutTo: string | null = null) {
  if (caller.integration) throw new ApiError(403, "Det här görs av en person i appen.");
  const clicked = await prisma.workflowTask.findFirst({ where: { id: taskId, organizationId: caller.organizationId }, select: { id: true, kind: true, workOrderId: true, formArea: true } });
  if (!clicked) throw new ApiError(404, "Arbetsordern hittades inte.");
  // Seeing the job comes first: someone who may not read it is told it is not there.
  const subject = workflowSubjectForTask(clicked.kind, clicked.formArea);
  if (!caller.admin && !hasWorkflowPermission(caller.workflowPermissions, subject, "read")) throw new ApiError(404, "Arbetsordern hittades inte.");
  const targetId = clicked.kind !== "WORK_ORDER" && clicked.workOrderId ? clicked.workOrderId : clicked.id;
  const job = await prisma.workflowTask.findFirst({ where: { id: targetId, organizationId: caller.organizationId } });
  if (!job) throw new ApiError(404, "Arbetsordern hittades inte.");
  const userId = handOutTo ?? caller.user.id;
  const inGroup = job.assignedGroupId ? await isWorkGroupMember(caller.organizationId, job.assignedGroupId, userId) : false;
  if (handOutTo) {
    const lead = job.assignedGroupId ? await workGroupLead(caller.organizationId, job.assignedGroupId) : null;
    const refusal = handOutRefusal({ job, admin: caller.admin, actorIsLead: lead === caller.user.id, targetInGroup: inGroup });
    if (refusal) throw new ApiError(job.assignedGroupId && !inGroup ? 400 : 409, refusal);
  } else {
    const refusal = takeRefusal(job, userId, inGroup);
    if (refusal) throw new ApiError(409, refusal);
    if (job.assignedToUserId === userId) return { ok: true, id: job.id, version: job.version, changed: false };
  }
  const member = await prisma.organizationMember.findFirst({ where: { organizationId: caller.organizationId, userId, isActive: true, user: { isActive: true } }, select: { role: true, workflowPermissions: true, user: { select: { name: true, email: true } } } });
  if (!member) throw new ApiError(400, "Personen är inte aktiv i företaget.");
  const name = member.user.name || member.user.email;
  const jobSubject = workflowSubjectForTask(job.kind, job.formArea);
  if (!memberMayReadJob(member, jobSubject)) throw new ApiError(400, assigneeReadRefusal(name, jobSubject));
  // Roller med nivå: the person must reach the job's class, and the work order's open tasks' classes (they follow it).
  await requireSavedTaskLevels(caller.organizationId, caller.user, { task: { id: job.id, kind: job.kind, status: job.status, assignedToUserId: userId, assignedToName: name, data: job.data }, formTemplateId: job.formTemplateId, documented: false });
  if (job.kind === "WORK_ORDER") await requireFollowingLevels(caller.organizationId, caller.user, { id: job.id, assignedToUserId: userId, assignedToName: name });
  const nextVersion = job.version + 1;
  const followed = await prisma.$transaction(async (tx) => {
    // Only while it is still as read: two who press "Jag tar den" at once – the second is told someone else took it.
    const changed = await tx.workflowTask.updateMany({
      where: { id: job.id, organizationId: caller.organizationId, version: job.version, assignedGroupId: job.assignedGroupId, ...(handOutTo ? {} : { assignedToUserId: null }), status: { notIn: ["COMPLETED", "CANCELLED"] } },
      data: { assignedToUserId: userId, assignedToName: name, version: { increment: 1 }, updatedBy: caller.user.id },
    });
    if (!changed.count) throw new ApiError(409, "Någon annan har redan tagit uppgiften, eller så har den ändrats. Läs in den igen.");
    await tx.workflowTaskRevision.create({ data: { taskId: job.id, version: nextVersion, createdBy: caller.user.id,
      snapshot: { title: job.title, description: job.description, status: job.status, progress: job.progress, data: job.data, assignedToUserId: userId, assignedToName: name, completedAt: null, note: handOutTo ? `Utdelat till ${name}.` : `${name} tog uppgiften.` } as Prisma.InputJsonValue } });
    await recordChange(tx, { organizationId: caller.organizationId, entityType: "TASK", entityId: job.id, actorId: caller.user.id, action: "UPDATED",
      before: taskSnapshot(job), after: taskSnapshot({ ...job, assignedToUserId: userId, assignedToName: name }) });
    await recordAssignment(tx, { organizationId: caller.organizationId, taskId: job.id, previousUserId: job.assignedToUserId, nextUserId: userId, actorId: caller.user.id, previousGroupId: job.assignedGroupId, nextGroupId: job.assignedGroupId });
    if (job.kind !== "WORK_ORDER") return [];
    return followWorkOrder(tx, caller.organizationId, { id: job.id, kind: "WORK_ORDER", status: job.status, projectId: job.projectId, customerId: job.customerId, facilityId: job.facilityId, assignedToUserId: userId, assignedToName: name,
      assignedGroupId: job.assignedGroupId, plannedStartDate: job.plannedStartDate, dueDate: job.dueDate, roundScheduleId: job.roundScheduleId }, caller.user.id);
  });
  const byName = caller.user.name || caller.user.email;
  publishTaskChange(job.id, { version: nextVersion, byUserId: caller.user.id, byName, reason: "save" });
  for (const item of followed) publishTaskChange(item.id, { version: item.version, byUserId: caller.user.id, byName, reason: "save" });
  return { ok: true, id: job.id, version: nextVersion, changed: true, assignedToUserId: userId, assignedToName: name };
}
