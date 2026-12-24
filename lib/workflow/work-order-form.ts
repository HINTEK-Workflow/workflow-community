import { KFID_FORM_ID } from "./builtin-originals";

// The planning form's id (lib/workflow/builtin-planning-form.ts), written out so the form document can import this file.
const PLANNING_FORM_ID = "hintek-planering-kravbestamning";

/**
 * Arbetsorderns fasta former (2026-12-02, beslut 1): a work order takes one of a few fixed forms – Jobb, Driftrond,
 * Underhåll, Kontroll – from the same ground form. The form is chosen by itself from the work order and the tasks in it; a
 * person never switches it on the work order and there is no rule builder. A company's own form says what it is used as
 * ("Används som" in the form's settings, `document.task.usedAs`); Workflow's built-in forms have it set here. The form only
 * decides which parts the work order shows and asks for (the round's period and occurrences only for Driftrond); the ground
 * is the same for every form. Pure rules shared by Cloud, Local and the demo.
 */
export const WORK_ORDER_FORMS = ["job", "round", "maintenance", "inspection"] as const;
export type WorkOrderForm = (typeof WORK_ORDER_FORMS)[number];
export const WORK_ORDER_FORM_LABELS: Record<WorkOrderForm, string> = { job: "Arbetsorder", round: "Driftrond", maintenance: "Underhåll", inspection: "Kontroll" };

/** Workflow's built-in forms and what each is used as (a company's own version of one has its original's id as family). */
export const BUILTIN_FORM_USED_AS: Readonly<Record<string, WorkOrderForm>> = {
  "hintek-skyddsrond": "round",
  "hintek-driftrond-vattenkraft": "round",
  "hintek-reservkraft": "round",
  "hintek-pumpstation": "round",
  "hintek-truck-daglig": "round",
  "hintek-brandskydd": "round",
  "hintek-ventilation": "round",
  "hintek-trycksatta": "round",
  "hintek-hiss": "round",
  "hintek-lyft-fallskydd": "inspection",
  "hintek-termografering": "inspection",
  "hintek-fortlopande-kontroll": "inspection",
  "hintek-isolationsmatning-ebr": "inspection",
  "hintek-foljelinematning-ebr": "inspection",
  [KFID_FORM_ID]: "inspection",
  [PLANNING_FORM_ID]: "job",
};

const isForm = (value: unknown): value is WorkOrderForm => typeof value === "string" && (WORK_ORDER_FORMS as readonly string[]).includes(value);

/**
 * What a form is used as: the form's own choice (Används som), else Workflow's preset for a built-in form or a company's version of
 * one (`family`: the original's id, or the form's own id), else Jobb.
 */
export function formUsedAs(document: { task?: { usedAs?: unknown } } | null | undefined, family?: string | null): WorkOrderForm {
  const chosen = document?.task?.usedAs;
  if (isForm(chosen)) return chosen;
  return (family && BUILTIN_FORM_USED_AS[family]) || "job";
}

/** A task in the work order as the rule reads it: a protocol's form (its document and family), any other task none. */
export type WorkOrderFormTask = { kind: string; status?: string; usedAs?: WorkOrderForm | null };

/** Which form wins when the work order's tasks say different things: a round before maintenance before an inspection before a job. */
const ORDER: readonly WorkOrderForm[] = ["round", "maintenance", "inspection", "job"];

/**
 * The work order's form: Driftrond when it holds a round (it was made for one), Underhåll when it is for a machine or a
 * maintenance plan, else what its open protocols' forms are used as (the first in ORDER), else Jobb.
 */
export function workOrderForm(order: { roundScheduleId?: string | null; machinePartId?: string | null; maintenancePlanId?: string | null }, tasks: readonly WorkOrderFormTask[] = []): WorkOrderForm {
  if (order.roundScheduleId) return "round";
  if (order.machinePartId || order.maintenancePlanId) return "maintenance";
  const used = new Set(tasks.filter((task) => task.kind === "FORM" && task.status !== "CANCELLED" && task.usedAs).map((task) => task.usedAs as WorkOrderForm));
  return ORDER.find((form) => used.has(form)) ?? "job";
}

/** What the form shows on the work order beyond the common ground. */
export function workOrderFormParts(form: WorkOrderForm) {
  return {
    /** The round's period and occurrences (Avser driftrond): only on a Driftrond. */
    round: form === "round",
    /** The machine as the place (Var): offered on every form, chosen first on Underhåll. */
    machineFirst: form === "maintenance",
    /**
     * Kontroll (2026-12-02): the result of an inspection is its protocol, so the work order is signed and färdigställd only
     * once its inspection protocols are färdigställda – the same as Ronden pågår on a Driftrond, without any period. Nothing more:
     * the protocols' own requirements (measurements, signatures) are the forms' and stay as they are.
     */
    inspection: form === "inspection",
  };
}

export const INSPECTION_RUNNING_REASON = "Kontrollen pågår. Färdigställ kontrollens protokoll först, sedan kan arbetsordern signeras och färdigställas.";

/**
 * The reason a Kontroll's work order cannot be signed or färdigställd yet, or null: one of its protocols used as an inspection is
 * still open (neither färdigställt nor utgått). Only for a work order whose form is Kontroll; `tasks` are its tasks.
 */
export function inspectionRunningReason(order: Parameters<typeof workOrderForm>[0], tasks: readonly WorkOrderFormTask[]): string | null {
  if (!workOrderFormParts(workOrderForm(order, tasks)).inspection) return null;
  return tasks.some((task) => task.kind === "FORM" && task.usedAs === "inspection" && task.status !== "COMPLETED" && task.status !== "CANCELLED") ? INSPECTION_RUNNING_REASON : null;
}
