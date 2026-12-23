import { prisma } from "@/lib/db";
import { ApiError, context, failureFor, requireCloudStorage, requireWorkflowPermission } from "@/lib/kfid/server";
import { workflowSubjectForTask } from "@/lib/workflow/permissions";
import { freezeMissingProtocolReport, readFrozenProtocolReport } from "@/lib/workflow/frozen-report-server";

export const dynamic = "force-dynamic";

/**
 * Fryst protokoll (#83 B6, 2026-12-19): the PDF of a completed protocol exactly as it was frozen at completion, with its
 * SHA-256 in a header. Read by those who may take out the protocol's report, within the company; a protocol of another
 * company does not exist here. A completed protocol without one yet is frozen now (best effort).
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await context(); requireCloudStorage(ctx);
    const { id } = await params;
    const task = await prisma.workflowTask.findFirst({ where: { id, organizationId: ctx.organizationId }, select: { id: true, kind: true, formArea: true, status: true, title: true } });
    if (!task) throw new ApiError(404, "Uppgiften hittades inte.");
    requireWorkflowPermission(ctx, workflowSubjectForTask(task.kind, task.formArea), "report");
    if (task.kind === "FORM" && task.status === "COMPLETED") await freezeMissingProtocolReport({ organizationId: ctx.organizationId, taskId: task.id, userId: ctx.user.id, fallbackName: ctx.organization.name });
    const frozen = await readFrozenProtocolReport(ctx.organizationId, task.id);
    if (!frozen) throw new ApiError(404, "Protokollet har ingen fryst PDF. Den sparas när protokollet färdigställs.");
    if (!frozen.bytes) throw new ApiError(404, "Filen för den frysta PDF:en finns inte längre.");
    if (!frozen.intact) throw new ApiError(409, "Den frysta PDF:en stämmer inte med sin kontrollsumma.");
    const disposition = new URL(request.url).searchParams.get("inline") === "1" ? "inline" : "attachment";
    return new Response(frozen.bytes, { headers: {
      "Content-Type": "application/pdf", "Cache-Control": "private, no-store",
      "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(`${frozen.entry.title || task.title}-slutford.pdf`)}`,
      "X-Content-SHA256": frozen.entry.sha256, "X-Frozen-At": frozen.entry.createdAt.toISOString(),
    } });
  } catch (error) { return failureFor(request, error); }
}
