import type { FormLeafBlock, FormValues } from "./form-document";

type Checklist = Extract<FormLeafBlock, { type: "checklist" }>;
type Answers = FormValues["checklists"][string];

/**
 * "Allt i ordning" (2026-11-30: the daily truck check must be no slower than ticking boxes in Excel): one press
 * answers the checklist. Tick boxes ("check") are all ticked; a judged checklist ("assessment") gets OK on every point not
 * yet answered, so a point already judged Ej OK or Ej aktuellt keeps its answer. Comments and pictures stay. Each point
 * can then be changed one by one as before.
 */
export function checklistAllOk(block: Checklist, answers: Answers | undefined): Answers {
  const current = answers ?? {};
  const next: Answers = { ...current };
  for (const item of block.items) {
    const answer = current[item.id];
    if (answer?.state === "OK") continue;
    if (block.mode === "assessment" && answer?.state) continue;
    next[item.id] = { comment: answer?.comment ?? "", ...(answer?.images ? { images: answer.images } : {}), state: "OK" };
  }
  return next;
}

/** Whether "Allt i ordning" would change anything: false once every point it would answer is answered. */
export function checklistAllOkChanges(block: Checklist, answers: Answers | undefined): boolean {
  return block.items.some((item) => {
    const state = answers?.[item.id]?.state ?? null;
    return block.mode === "check" ? state !== "OK" : state === null;
  });
}

/** The values with "Allt i ordning" pressed on one checklist. */
export function withChecklistAllOk(block: Checklist, values: FormValues): FormValues {
  return { ...values, checklists: { ...values.checklists, [block.key]: checklistAllOk(block, values.checklists[block.key]) } };
}
