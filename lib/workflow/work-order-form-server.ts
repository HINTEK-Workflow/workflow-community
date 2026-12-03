import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { visibleFormsWhere } from "@/lib/kfid/form-scope";
import { formUsedAs, inspectionRunningReason, type WorkOrderFormTask } from "./work-order-form";

/**
 * Arbetsorderns form in Cloud (2026-12-02): what the protocols in a work order are used as, read within the company (a
 * company's version of a built-in form by its original), and the refusal for Signera and Färdigställ while a Kontroll's
 * protocol is open. The rule: ./work-order-form.ts.
 */
type Db = Prisma.TransactionClient | typeof prisma;

export async function workOrderFormTasks(organizationId: string, workOrderId: string, db: Db = prisma): Promise<WorkOrderFormTask[]> {
  const rows = await db.$queryRaw<{ kind: string; status: string; formTemplateId: string | null; usedAs: string | null }[]>`
    select t.kind, t.status, t."formTemplateId", t.data #>> '{details,document,task,usedAs}' as "usedAs" from "WorkflowTask" t
    where t."organizationId" = ${organizationId} and t."workOrderId" = ${workOrderId} and t.status <> 'CANCELLED' limit 500`;
  const ids = [...new Set(rows.flatMap((row) => row.kind === "FORM" && row.formTemplateId ? [row.formTemplateId] : []))];
  const families = new Map((ids.length ? await db.formTemplate.findMany({ where: { id: { in: ids }, ...visibleFormsWhere(organizationId) }, select: { id: true, baseTemplateId: true } }) : [])
    .map((template) => [template.id, template.baseTemplateId ?? template.id]));
  return rows.map((row) => ({ kind: row.kind, status: row.status, usedAs: row.kind === "FORM" ? formUsedAs({ task: { usedAs: row.usedAs } }, row.formTemplateId ? families.get(row.formTemplateId) ?? row.formTemplateId : null) : null }));
}

/** Kontrollen pågår: the refusal while an inspection protocol in a Kontroll's work order is open, or null. */
export async function inspectionRunningRefusal(organizationId: string, order: { id: string; roundScheduleId?: string | null; machinePartId?: string | null; maintenancePlanId?: string | null }, db: Db = prisma) {
  if (order.roundScheduleId || order.machinePartId || order.maintenancePlanId) return null;
  return inspectionRunningReason(order, await workOrderFormTasks(organizationId, order.id, db));
}
