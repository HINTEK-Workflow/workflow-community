import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/kfid/errors";
import { visibleFormsWhere } from "@/lib/kfid/form-scope";
import { riskCheckOf, type RiskCheck } from "./risk-step";
import { riskBasisChanges, roundRiskBasis, sameRiskBasis, type RiskBasis } from "./round-risk-basis";

/**
 * Riskbedömningen gäller tills något ändras (2026-12-02, beslut 4) in Cloud: the grund of a round's work order as it is
 * now, what has changed since its risk assessment was confirmed (Behöver ses över), and Använd gällande riskbedömning for a new
 * period of the same round and place. Everything is read within the caller's company. The rule: ./round-risk-basis.ts.
 */
type Db = Prisma.TransactionClient | typeof prisma;

export type RoundOrderFacts = { roundScheduleId?: string | null; roundOccurrence?: string | null; customerId?: string | null; facilityId?: string | null; machinePartId?: string | null; description?: string | null; data?: unknown };

/** The grund of a round's work order (one that holds a round for a period) as it is now; null for any other work order. */
export async function currentRoundRiskBasis(organizationId: string, order: RoundOrderFacts, db: Db = prisma): Promise<RiskBasis | null> {
  if (!order.roundScheduleId || order.roundOccurrence) return null;
  const schedule = await db.formSchedule.findFirst({ where: { id: order.roundScheduleId, organizationId }, select: { templateId: true } });
  const template = schedule ? await db.formTemplate.findFirst({ where: { id: schedule.templateId, ...visibleFormsWhere(organizationId) }, select: { publishedVersion: true } }) : null;
  return roundRiskBasis({ templateId: schedule?.templateId ?? null, formVersion: template?.publishedVersion ?? null, customerId: order.customerId, facilityId: order.facilityId, machinePartId: order.machinePartId, data: order.data, description: order.description });
}

const ORDER_FACTS = { id: true, title: true, status: true, data: true, roundScheduleId: true, roundOccurrence: true, customerId: true, facilityId: true, machinePartId: true, description: true, plannedStartDate: true } as const;

/** Behöver ses över: what has changed on a round's work order since its risk assessment was confirmed (empty: it still holds). */
export async function roundRiskReview(organizationId: string, workOrderId: string, db: Db = prisma): Promise<string[]> {
  const order = await db.workflowTask.findFirst({ where: { id: workOrderId, organizationId, kind: "WORK_ORDER" }, select: ORDER_FACTS });
  const check = order ? riskCheckOf(order.data) : null;
  // The grund is there only after a confirmation or a färdigställd extended assessment (the boundaries set it).
  if (!order || !check?.basis || check.exception) return [];
  return riskBasisChanges(check.basis, await currentRoundRiskBasis(organizationId, order, db));
}

/**
 * Den utökade riskbedömningen (2026-12-02): when an extended risk assessment linked to a round's work order is färdigställd, the
 * work order's grund is stamped as it is now – the same as a confirmation does for the simplified one. Only the work order's
 * `riskCheck.basis` changes (no new version, so an open page's save is not refused; its save keeps the stored grund), and only
 * when the work order is unchanged since it was read.
 */
export async function stampExtendedRiskBasis(organizationId: string, riskTask: { id: string; workOrderId?: string | null }, db: Db = prisma) {
  if (!riskTask.workOrderId) return;
  const order = await db.workflowTask.findFirst({ where: { id: riskTask.workOrderId, organizationId, kind: "WORK_ORDER" }, select: { ...ORDER_FACTS, version: true } });
  const check = order ? riskCheckOf(order.data) : null;
  if (!order || !check || check.extendedTaskId !== riskTask.id || check.exception) return;
  const basis = await currentRoundRiskBasis(organizationId, order, db);
  if (!basis) return;
  const data = order.data && typeof order.data === "object" && !Array.isArray(order.data) ? order.data as Record<string, unknown> : {};
  const raw = data.riskCheck && typeof data.riskCheck === "object" ? data.riskCheck as Record<string, unknown> : {};
  await db.workflowTask.updateMany({ where: { id: order.id, organizationId, version: order.version }, data: { data: { ...data, riskCheck: { ...raw, basis } } as Prisma.InputJsonObject } });
}

/**
 * Använd gällande riskbedömning: the round's latest other work order whose confirmed risk assessment was made for the same grund
 * as this one has now – offered on a new period of the same round and place. Null when there is none (or this one has its own).
 */
export async function carriedRiskOffer(organizationId: string, order: RoundOrderFacts & { id: string }, db: Db = prisma): Promise<{ workOrderId: string; title: string; confirmedAt: string; answers: RiskCheck["answers"]; questions?: RiskCheck["questions"] } | null> {
  if (!order.roundScheduleId || order.roundOccurrence || riskCheckOf(order.data)?.confirmedAt) return null;
  const basis = await currentRoundRiskBasis(organizationId, order, db);
  if (!basis) return null;
  const others = await db.workflowTask.findMany({
    where: { organizationId, kind: "WORK_ORDER", roundScheduleId: order.roundScheduleId, roundOccurrence: null, id: { not: order.id }, status: { not: "CANCELLED" } },
    orderBy: [{ plannedStartDate: "desc" }, { createdAt: "desc" }], take: 5, select: { id: true, title: true, data: true },
  });
  for (const other of others) {
    const check = riskCheckOf(other.data);
    if (check?.confirmedAt && !check.exception && check.level === "simplified" && sameRiskBasis(check.basis, basis))
      return { workOrderId: other.id, title: other.title, confirmedAt: check.confirmedAt, answers: check.answers, ...(check.questions ? { questions: check.questions } : {}) };
  }
  return null;
}

/**
 * The save of a work order that takes over an earlier period's risk assessment (`riskCheck.carriedFrom`, new on this save): the
 * source must be another work order of the same round in the company whose confirmed assessment was made for the grund this one
 * has. The answers and questions are the source's; the confirmation is this save's (the person confirms that it still holds).
 * Returns the check to save, or throws 409.
 */
export async function carriedRiskCheck(organizationId: string, order: RoundOrderFacts & { id?: string }, sent: RiskCheck, basis: RiskBasis | null, db: Db = prisma): Promise<RiskCheck> {
  const source = sent.carriedFrom ? await db.workflowTask.findFirst({ where: { id: sent.carriedFrom, organizationId, kind: "WORK_ORDER" }, select: { id: true, data: true, roundScheduleId: true } }) : null;
  const check = source ? riskCheckOf(source.data) : null;
  if (!source || source.id === order.id || !order.roundScheduleId || source.roundScheduleId !== order.roundScheduleId || !check?.confirmedAt || check.exception || !basis || !sameRiskBasis(check.basis, basis))
    throw new ApiError(409, "Den gällande riskbedömningen gäller inte den här arbetsordern. Gör riskbedömningen här.");
  return { level: check.level, answers: check.answers, ...(check.questions ? { questions: check.questions } : {}), confirmedBy: "", confirmedAt: sent.confirmedAt ?? new Date().toISOString(), carriedFrom: source.id, reconfirm: true };
}
