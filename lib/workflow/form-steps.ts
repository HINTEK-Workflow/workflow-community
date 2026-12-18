import type { EditorDocument } from "./form-editor";

/**
 * En punkt i taget (ärende #76, 2026-12-16): on a phone the form is edited one point at a time instead of on the sheet.
 * A point is a section or a block in it, in the order the form reads. These are only the positions; what is shown and changed
 * is the form builder's own (features/workflow/form-builder/step-editor.tsx), so the form and its files are the same as on the sheet.
 */
export type FormStep = {
  id: string;
  kind: "section" | "block";
  /** The section the point is in (the section itself for a section). */ sectionId: string;
  /** The section's place in the form, from 0. */ section: number;
  /** The block's place in its section, from 0; -1 for the section itself. */ index: number;
};

/** Every point in reading order: each section, then its blocks. */
export function formSteps(document: Pick<EditorDocument, "blocks">): FormStep[] {
  return document.blocks.flatMap((section, at): FormStep[] => [
    { id: section.id, kind: "section", sectionId: section.id, section: at, index: -1 },
    ...section.blocks.map((block, index): FormStep => ({ id: block.id, kind: "block", sectionId: section.id, section: at, index })),
  ]);
}

/**
 * Which point is shown: the chosen one while it is in the form; otherwise (nothing chosen yet, or it was just removed) the point
 * that now stands where the last shown one stood, so removing a point shows the next one, or the one before when it was the last.
 * -1 only when the form has no points.
 */
export function currentStep(steps: FormStep[], chosenId: string | null, lastIndex: number): number {
  if (!steps.length) return -1;
  const found = chosenId ? steps.findIndex((step) => step.id === chosenId) : -1;
  if (found >= 0) return found;
  return Math.min(Math.max(0, lastIndex), steps.length - 1);
}

/** Föregående (-1) and Nästa (1): the point next to it, or null at the first and the last. */
export function stepBeside(steps: FormStep[], index: number, delta: -1 | 1): FormStep | null {
  const next = index + delta;
  return index >= 0 && next >= 0 && next < steps.length ? steps[next] : null;
}

/** "Punkt 3 av 12": counted from 1. */
export const stepCount = (index: number, total: number) => total ? `Punkt ${Math.max(1, index + 1)} av ${total}` : "Inga punkter";
