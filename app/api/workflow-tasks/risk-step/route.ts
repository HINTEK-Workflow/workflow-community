import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, context, failure, requireCloudStorage } from "@/lib/kfid/server";
import { hasWorkflowPermission, workflowSubjectForTask } from "@/lib/workflow/permissions";
import { readRiskExceptionAllowed, riskStepOf } from "@/lib/workflow/risk-step-server";
import { riskQuestionsForStep, riskStepOffForTask } from "@/lib/workflow/risk-questions-server";
import { roundSafetyRequired } from "@/lib/workflow/round-safety";
import { loadRoundSafetyRisk } from "@/lib/workflow/round-safety-server";
import { carriedRiskOffer } from "@/lib/workflow/round-risk-server";

export const dynamic = "force-dynamic";

/**
 * Riskbedömning som steg (2026-10-08): the task's risk step as the server sees it – the risk class, the linked
 * extended risk assessment and the work order the task belongs to – so the page explains the step exactly as the route
 * will decide it. Read within the company and the reader's permission to read the task; a linked task the reader may not
 * read is shown without its title. A round occurrence also gets its work order's risk assessment for the short check
 * (Säkerhetsavstämning, 2026-10-27, punkt 4): when it was last confirmed or completed. Every answer also says whether the company
 * allows Arbetet är redan utfört; a new work order, which has no id to ask about, asks for that alone with ?setting=1.
 */
export async function GET(request: Request) {
  try {
    const ctx = await context();
    requireCloudStorage(ctx);
    const params = new URL(request.url).searchParams;
    const canRead = (kind: string, formArea: string | null | undefined) => ctx.admin || hasWorkflowPermission(ctx.workflowPermissions, workflowSubjectForTask(kind, formArea), "read");
    const exceptionAllowed = await readRiskExceptionAllowed(ctx.organizationId);
    // Riskfrågor (2026-11-30): the questions drawn for the step – a task's form's own bank or the company's. A page that
    // opens a task of a form not saved yet names the form (templateId) and a seed of its own, so its draw stays put while open.
    const optional = (name: string) => { const value = params.get(name); return value ? z.string().trim().min(1).max(100).parse(value) : null; };
    const hintTemplateId = optional("templateId");
    // A new protocol of a form the company turned the step off for (Ingen riskbedömning) gets riskOff in its context.
    const newTask = { kind: "FORM", status: "PLANNED", data: {}, formTemplateId: hintTemplateId };
    if (params.get("setting") === "1") return NextResponse.json({ exceptionAllowed, questions: await riskQuestionsForStep(ctx.organizationId, null, { hintTemplateId, seed: optional("seed") }),
      ...(hintTemplateId && await riskStepOffForTask(ctx.organizationId, newTask) ? { context: { extended: null, workOrder: null, riskOff: true } } : {}) });
    // A new, unsaved task opened in a work order (Starta ronden, Ny uppgift, Koppla till arbetsorder) has no row yet: it
    // follows its work order's risk step, so the page asks with the order's id and gets the context a saved task in that
    // order gets (2026-10-29; "riskbedömning görs i arbetsordern och gäller dess uppgifter och ronder", 2026-10-27).
    if (!params.get("taskId") && params.get("workOrderId")) {
      const workOrderId = z.string().min(1).max(100).parse(params.get("workOrderId"));
      const order = await prisma.workflowTask.findFirst({ where: { id: workOrderId, organizationId: ctx.organizationId, kind: "WORK_ORDER" }, select: { id: true } });
      if (!order) throw new ApiError(404, "Arbetsordern hittades inte.");
      const { context: riskContext } = await riskStepOf(ctx.organizationId, { ...newTask, workOrderId });
      const roundRisk = await loadRoundSafetyRisk(ctx.organizationId, workOrderId);
      const readable = canRead("WORK_ORDER", null);
      const workOrder = riskContext.workOrder && !readable ? { ...riskContext.workOrder, title: "" } : riskContext.workOrder;
      return NextResponse.json({ exceptionAllowed, context: { extended: null, workOrder, ...(riskContext.riskOff ? { riskOff: true } : {}) }, roundRisk: roundRisk && !readable ? { ...roundRisk, title: "" } : roundRisk });
    }
    const taskId = z.string().min(1).max(100).parse(params.get("taskId"));
    const task = await prisma.workflowTask.findFirst({ where: { id: taskId, organizationId: ctx.organizationId } });
    if (!task || !canRead(task.kind, task.formArea)) throw new ApiError(404, "Uppgiften hittades inte.");
    const { state, context: riskContext } = await riskStepOf(ctx.organizationId, task);
    const visible = async <T extends { id: string; title: string }>(linked: T | null) => {
      if (!linked) return null;
      const row = await prisma.workflowTask.findFirst({ where: { id: linked.id, organizationId: ctx.organizationId }, select: { kind: true, formArea: true } });
      return row && canRead(row.kind, row.formArea) ? linked : { ...linked, title: "" };
    };
    const roundRisk = roundSafetyRequired(task) ? await loadRoundSafetyRisk(ctx.organizationId, task.workOrderId) : null;
    const workOrder = await visible(riskContext.workOrder);
    // The step's own questions only where the step is answered: the work order, or a draft not yet in one.
    const questions = task.kind === "WORK_ORDER" || (task.kind === "FORM" && !task.workOrderId) ? await riskQuestionsForStep(ctx.organizationId, task, { hintTemplateId }) : null;
    // Använd gällande riskbedömning (2026-12-02): a new period of a round whose earlier work order's assessment was made for the same grund.
    const carry = task.kind === "WORK_ORDER" && !state.done ? await carriedRiskOffer(ctx.organizationId, task) : null;
    return NextResponse.json({ exceptionAllowed, state, questions, context: { ...riskContext, extended: await visible(riskContext.extended), workOrder }, roundRisk: roundRisk && workOrder && !workOrder.title ? { ...roundRisk, title: "" } : roundRisk, ...(carry ? { carry } : {}) });
  } catch (error) {
    return failure(error);
  }
}
