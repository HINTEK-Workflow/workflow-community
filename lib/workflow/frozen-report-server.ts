import { Prisma } from "@prisma/client";
import { frozenKeepUntil, sha256Hex } from "./frozen-report";
import { prisma } from "@/lib/db";
import { read, remove, store } from "@/lib/kfid/storage";
import { createWorkflowPdfReport, workflowReportSectionKeys, type WorkflowReportOptions } from "./report";
import { cloudWorkflowReportTask, workflowReportFont, workflowReportIdentity } from "./report-server";

/**
 * Fryst protokoll (#83 B6, 2026-12-19): when a protocol is completed the server makes its PDF once, as it is then, and keeps the
 * file with its SHA-256 (FrozenProtocolReport). Later changes to the form, the PDF templates, the company's look or the data
 * never touch it; the database refuses to change it or remove it within its time. Made after the completing save has been
 * written: a PDF that cannot be made never stops the completion – it is logged and made at the next read of the protocol's
 * report (freezeMissingProtocolReport). Every read is bound to the company. Prices are never printed in it.
 */
type FreezeInput = { organizationId: string; taskId: string; userId: string; fallbackName: string };

/**
 * Freezes the protocol's current completed version, or returns the one already frozen. Null when the task is not a completed
 * protocol of the company.
 */
export async function freezeProtocolReport(input: FreezeInput) {
  const row = await prisma.workflowTask.findFirst({ where: { id: input.taskId, organizationId: input.organizationId }, select: { id: true, kind: true, status: true, version: true, title: true, completedAt: true } });
  if (!row || row.kind !== "FORM" || row.status !== "COMPLETED") return null;
  // One per completion: a later change of the task's version without a new completion (a comment, a picture) freezes nothing new.
  const existing = await prisma.frozenProtocolReport.findFirst({ where: { organizationId: input.organizationId, taskId: row.id, ...(row.completedAt ? { completedAt: row.completedAt } : { taskVersion: row.version }) }, orderBy: { taskVersion: "desc" } });
  if (existing) return existing;
  const task = await cloudWorkflowReportTask(input.organizationId, row.id);
  if (!task) return null;
  const completedAt = row.completedAt ?? new Date();
  const identity = await workflowReportIdentity(input.organizationId, input.fallbackName);
  // Every part of the report except the prices (never printed in a document kept for others to read).
  const options = Object.fromEntries(workflowReportSectionKeys.map((key) => [key, key !== "prices"])) as WorkflowReportOptions;
  const bytes = new Uint8Array(await createWorkflowPdfReport({ ...identity, blank: false, tasks: [task], options, hourlyRate: null, fontBytes: await workflowReportFont(), createdAt: completedAt }));
  const storagePath = await store(bytes, "pdf");
  try {
    return await prisma.frozenProtocolReport.create({
      data: { organizationId: input.organizationId, taskId: row.id, taskVersion: row.version, title: row.title.slice(0, 200), storagePath, sha256: sha256Hex(bytes), size: bytes.length, completedAt, keepUntil: frozenKeepUntil(completedAt), createdBy: input.userId },
    });
  } catch (error) {
    await remove(storagePath).catch(() => undefined);
    // Two requests froze the same version at once: the first one's document is the one kept.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
      return prisma.frozenProtocolReport.findUnique({ where: { organizationId_taskId_taskVersion: { organizationId: input.organizationId, taskId: row.id, taskVersion: row.version } } });
    throw error;
  }
}

/** After the completing save: never fails the request; a failure is logged and tried again at the next read. */
export async function freezeAfterCompletion(input: FreezeInput) {
  try {
    await freezeProtocolReport(input);
  } catch (error) {
    console.error("[frozen-report] the completed protocol's PDF could not be frozen", input.taskId, error instanceof Error ? error.message : error);
  }
}

/** At a read of a completed protocol's report: freezes it when the completion could not (best effort, never fails the read). */
export const freezeMissingProtocolReport = freezeAfterCompletion;

/** The newest frozen document of a protocol in the company, with its bytes and whether they still match the stored hash. */
export async function readFrozenProtocolReport(organizationId: string, taskId: string) {
  const entry = await prisma.frozenProtocolReport.findFirst({ where: { organizationId, taskId }, orderBy: { taskVersion: "desc" } });
  if (!entry) return null;
  const bytes = await read(entry.storagePath).then((buffer) => new Uint8Array(buffer)).catch(() => null);
  return { entry, bytes, intact: Boolean(bytes) && sha256Hex(bytes!) === entry.sha256 };
}
