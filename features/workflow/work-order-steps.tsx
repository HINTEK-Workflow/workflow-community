"use client";

import { workflowTaskCompletion } from "@/lib/workflow/task-model";
import { stepRemaining, workOrderFlow, workOrderFromQuote } from "@/lib/workflow/task-flow";
import { FlowSteps } from "./flow-guide";
import { useRiskStep } from "./risk-step-panel";
import type { WorkflowTaskRecord } from "./workflow-task-editor";

/**
 * The work order's steps in the column beside the list (2026-12-14): the same line and the same rules as on its page. The
 * column only shows, so a step leads to the order's page, opened at that step (`&go=`).
 */
export function WorkOrderSteps({ record, href }: { record: WorkflowTaskRecord; href: string }) {
  const risk = useRiskStep({ task: record }).state;
  if (record.data.kind !== "WORK_ORDER") return null;
  const { executionNotes, signature } = record.data.details;
  const flow = workOrderFlow({ saved: true, title: record.title, status: record.status, assigned: Boolean(record.assignedToUserId || record.assignedToName?.trim()), dueDate: record.dueDate ?? "", timerRunning: Boolean(record.timerRunning),
    totalDurationSec: record.totalDurationSec ?? 0, executionNotes, signatureName: signature.name, signatureConfirmed: signature.confirmed, riskStep: risk.applies ? { met: risk.done, hint: risk.hint } : undefined, fromQuote: workOrderFromQuote(record.data.details) });
  // The page fills in the person's own name before it is signed, so a name that is not written yet is not counted here either.
  const issues = workflowTaskCompletion(record).issues.filter((issue) => issue.field !== "task-signature-name");
  return <FlowSteps flow={flow} label="Arbetsorderns steg" remaining={stepRemaining(flow, issues)} hrefOf={(step) => `${href}${href.includes("?") ? "&" : "?"}go=${step.key}`} />;
}
