import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/kfid/errors";
import { riskCheckOf } from "./risk-step";
import { riskStepOffForTask } from "./risk-questions-server";
import { CLOSED_TASK_STATUSES } from "./task-cancel";
import { orderRoundSafetyRefusal, roundSafetyRefusal, roundSafetyRequired, roundSafetyState, roundSafetyWorkGate, stampRoundSafety, workOrderRiskUpdatedAt, type RoundSafetyRisk } from "./round-safety";
import { roundOfProtocolValues } from "./round-work-orders";
import { roundRiskReview } from "./round-risk-server";

/**
 * Säkerhetsavstämning (2026-10-27, punkt 4) in Cloud: the work order's risk assessment the check is made against,
 * read within the caller's company, the stamp on save and the gates for Starta tid and Färdigställ. The rule:
 * lib/workflow/round-safety.ts. Since 2026-12-02: no check at all for a protocol of a form the company has turned the risk
 * step off for (Ingen riskbedömning), and the work order's assessment says when it needs to be looked over (Behöver ses över).
 */
type Db = Prisma.TransactionClient | typeof prisma;

async function loadOrder(organizationId: string, workOrderId: string | null | undefined, db: Db) {
  if (!workOrderId) return null;
  return db.workflowTask.findFirst({ where: { id: workOrderId, organizationId, kind: "WORK_ORDER" }, select: { id: true, title: true, data: true, roundScheduleId: true, roundOccurrence: true } });
}

/** The work order's risk assessment as the check needs it: when it was last confirmed or completed, and what has changed since. */
export async function loadRoundSafetyRisk(organizationId: string, workOrderId: string | null | undefined, db: Db = prisma): Promise<RoundSafetyRisk | null> {
  const order = await loadOrder(organizationId, workOrderId, db);
  if (!order) return null;
  const extendedId = riskCheckOf(order.data)?.extendedTaskId;
  const extended = extendedId ? await db.workflowTask.findFirst({ where: { id: extendedId, organizationId }, select: { status: true, completedAt: true, updatedAt: true } }) : null;
  const review = await roundRiskReview(organizationId, order.id, db);
  return { workOrderId: order.id, title: order.title, updatedAt: workOrderRiskUpdatedAt(order, extended), ...(review.length ? { review } : {}) };
}

/** Ingen riskbedömning for the protocol's form (2026-11-30): then no check is asked before the occurrence (fixed 2026-12-02). */
const safetyOff = (organizationId: string, task: { kind: string; formTemplateId?: string | null; data: unknown }, db: Db) =>
  task.kind === "FORM" ? riskStepOffForTask(organizationId, task, db) : Promise.resolve(false);

/**
 * The save of a protocol: a new one started from the round in the round's work order gets the check (not when the company has
 * turned the risk step off for its form); who confirmed, when and against which risk assessment are set here. `task.data` is
 * replaced in place.
 */
export async function applyRoundSafetyOnSave(organizationId: string, actor: { id: string; name?: string | null; email?: string | null }, task: { id?: string; kind: string; workOrderId?: string | null; formTemplateId?: string | null; data: object }, db: Db = prisma) {
  if (task.kind !== "FORM") return;
  const stored = task.id ? await db.workflowTask.findFirst({ where: { id: task.id, organizationId }, select: { data: true } }) : null;
  const order = await loadOrder(organizationId, task.workOrderId, db);
  const inRound = Boolean(order?.roundScheduleId && !order.roundOccurrence && roundOfProtocolValues(task.data));
  // Only a new protocol is flagged (the stamp keeps what a saved one has), so the company's choice is read only then.
  const inRoundOrder = inRound && !task.id && !(await safetyOff(organizationId, task, db));
  const check = order ? riskCheckOf(order.data) : null;
  task.data = stampRoundSafety(task.data, {
    created: !task.id, stored: stored?.data ?? null, inRoundOrder,
    actor: { id: actor.id, name: actor.name?.trim() || actor.email || "" }, now: new Date().toISOString(),
    risk: order ? { workOrderId: order.id, riskConfirmedAt: check?.confirmedAt ?? null, extendedTaskId: check?.extendedTaskId ?? null } : null,
  });
}

/** The status a saved protocol gets; throws 409 when the save would start the work before the check is done. */
export async function roundSafetyOnSave(organizationId: string, task: { kind: string; data: unknown; workOrderId?: string | null; formTemplateId?: string | null }, input: { chosen: string; documented: boolean; stored: { status: string; data: unknown } | null }, db: Db = prisma) {
  // A protocol flagged before its form was turned off asks nothing either: it is saved as one without the check.
  const asked = roundSafetyRequired(task) && !(await safetyOff(organizationId, task, db));
  const gate = asked ? roundSafetyWorkGate(task, await loadRoundSafetyRisk(organizationId, task.workOrderId, db), input)
    : roundSafetyWorkGate({ kind: task.kind, data: {} }, null, input);
  if (gate.refusal) throw new ApiError(409, gate.refusal);
  return gate.status;
}

/** Throws 409 when Starta tid on a round's work order would pass an open occurrence whose check is not done. */
export async function requireOrderRoundSafety(organizationId: string, order: { id: string; roundScheduleId?: string | null }, db: Db = prisma) {
  if (!order.roundScheduleId) return;
  // Open ones only, and all of them: one work order gathers every occurrence of a period of up to five years, so a limit on the
  // rows read would soon hold only finished occurrences and the gate would stop refusing.
  const occurrences = await db.workflowTask.findMany({
    where: { organizationId, workOrderId: order.id, kind: "FORM", status: { notIn: [...CLOSED_TASK_STATUSES] }, data: { path: ["roundSafetyStep"], equals: true } },
    orderBy: { createdAt: "asc" }, select: { kind: true, title: true, status: true, data: true, formTemplateId: true },
  });
  const asked: typeof occurrences = [];
  for (const occurrence of occurrences) if (!(await safetyOff(organizationId, occurrence, db))) asked.push(occurrence);
  if (!asked.length) return;
  const refusal = orderRoundSafetyRefusal(asked, await loadRoundSafetyRisk(organizationId, order.id, db));
  if (refusal) throw new ApiError(409, refusal);
}

/** Throws 409 with the reason when the time may not start, or the occurrence not be completed, before the check is done. */
export async function requireRoundSafety(organizationId: string, task: { kind: string; status: string; data: unknown; workOrderId?: string | null; formTemplateId?: string | null }, action: "start" | "complete", db: Db = prisma) {
  if (!roundSafetyRequired(task) || task.status === "COMPLETED") return;
  if (await safetyOff(organizationId, task, db)) return;
  const state = roundSafetyState(task, await loadRoundSafetyRisk(organizationId, task.workOrderId, db));
  const refusal = roundSafetyRefusal(state, action);
  if (refusal) throw new ApiError(409, refusal);
}
