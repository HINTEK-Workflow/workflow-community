import { evaluateForm, type FormDocument, type FormValues } from "@/lib/workflow/form-document";

// A file of its own (2026-12-13): the menu and the job page ask this on the app's first page, and lib/ai/proposals.ts brings the
// whole tool catalogue with it.
type TaskRow = Record<string, unknown>;

/**
 * What there is to act on in a task, by the rules: a work order's own deviations, a protocol's deviations (limits,
 * failed assessments) with the person's comment, a risk assessment's risks that are still high after the measures.
 * Empty when there is nothing – then no proposal is made and no credits are spent.
 */
export function taskDeviations(task: TaskRow): string[] {
  const data = task.data as { kind?: string; details?: Record<string, unknown> } | undefined;
  const details = data?.details ?? {};
  const lines: string[] = [];
  if (data?.kind === "WORK_ORDER") {
    const text = String(details.deviations ?? "").trim();
    if (text) lines.push(...text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean));
  } else if (data?.kind === "FORM") {
    const document = details.document as FormDocument | undefined;
    const values = details.values as FormValues | undefined;
    if (document && values) {
      for (const deviation of evaluateForm(document, values).deviations) lines.push(deviation.message);
      const comment = String(values.deviationComment ?? "").trim();
      if (comment && lines.length) lines.push(`Kommentar: ${comment}`);
    }
  } else if (data?.kind === "RISK_ASSESSMENT") {
    for (const risk of (details.risks as { hazard?: string; residualLikelihood?: number; residualConsequence?: number; protectiveMeasure?: string }[] | undefined) ?? []) {
      const residual = Number(risk.residualLikelihood ?? 0) * Number(risk.residualConsequence ?? 0);
      if (residual >= 10 && String(risk.hazard ?? "").trim()) lines.push(`Hög kvarvarande risk (${residual}): ${String(risk.hazard).trim()}${String(risk.protectiveMeasure ?? "").trim() ? ` – nuvarande åtgärd: ${String(risk.protectiveMeasure).trim()}` : ""}`);
    }
  }
  return lines.slice(0, 40).map((line) => line.slice(0, 400));
}
