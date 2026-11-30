import { formDocumentSchema, formLeafBlocks, formValuesSchema, type FormDocument, type FormFieldBlock, type FormValues } from "./form-document";

/**
 * Förra svaret (2026-11-30): a field with the prefill "previous" starts from its answer in the latest completed
 * protocol of the same form at the same place – the truck's drive, the date on its inspection label – and can be changed
 * as any answer. Nothing else of the earlier protocol is read or sent: only the fields the form marks. Without such a
 * protocol the field starts empty, as before.
 */
export type PreviousAnswers = Record<string, FormValues["fields"][string]>;

const empty = (value: unknown) => value === undefined || value === null || (Array.isArray(value) ? value.length === 0 : String(value).trim() === "");
const previousFields = (document: Pick<FormDocument, "blocks">) => formLeafBlocks(document as FormDocument).filter((block): block is FormFieldBlock => block.type === "field" && block.prefill === "previous");

/** Whether the form has any field that starts from the previous answer (so nothing is asked for otherwise). */
export const formUsesPrevious = (document: Pick<FormDocument, "blocks">) => previousFields(document).length > 0;

/**
 * The answers to carry over: for every field of `document` marked "previous", the earlier protocol's answer to the field with
 * the same key and the same kind of answer (a field whose kind changed in a new version of the form starts empty). An answer
 * that no longer is one of a choice field's options is left out.
 */
export function previousFormAnswers(document: Pick<FormDocument, "blocks">, previous: { document?: unknown; values?: unknown } | null | undefined): PreviousAnswers {
  if (!previous) return {};
  const values = formValuesSchema.safeParse(previous.values ?? {});
  if (!values.success) return {};
  const earlier = formDocumentSchema.safeParse(previous.document);
  const earlierFields = earlier.success ? new Map(formLeafBlocks(earlier.data).flatMap((block) => block.type === "field" ? [[block.key, block] as const] : [])) : null;
  const answers: PreviousAnswers = {};
  for (const block of previousFields(document)) {
    const value = values.data.fields[block.key];
    if (empty(value)) continue;
    const before = earlierFields?.get(block.key);
    if (earlierFields && (!before || before.input !== block.input)) continue;
    if (block.input === "choice" && block.options.length) {
      const chosen = Array.isArray(value) ? value : [String(value)];
      if (!chosen.every((item) => block.options.includes(String(item)))) continue;
    }
    answers[block.key] = value!;
  }
  return answers;
}

/**
 * Fills the carried-over answers into a protocol: a field is filled while it is empty, still holds its default value or
 * still holds what an earlier call filled in (`filledBefore`, e.g. the answer from another place before the place was
 * changed). What the person typed is never replaced.
 */
export function applyPreviousAnswers(document: Pick<FormDocument, "blocks">, values: FormValues, answers: PreviousAnswers, filledBefore: PreviousAnswers = {}): FormValues {
  let fields: FormValues["fields"] | null = null;
  for (const block of previousFields(document)) {
    const current = values.fields[block.key];
    const same = (left: unknown, right: unknown) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
    const replaceable = empty(current) || (block.defaultValue !== null && same(current, block.defaultValue)) || (block.key in filledBefore && same(current, filledBefore[block.key]));
    if (!replaceable) continue;
    const next = block.key in answers ? answers[block.key] : block.key in filledBefore ? (block.defaultValue ?? null) : undefined;
    if (next === undefined || same(current, next)) continue;
    fields ??= { ...values.fields };
    fields[block.key] = next;
  }
  return fields ? { ...values, fields } : values;
}

type Candidate = { id: string; kind: string; status: string; facilityId?: string | null; completedAt?: string | Date | null; updatedAt?: string | Date; data: unknown };

/**
 * Local and the demo: the latest completed protocol of one of `templateIds` at the place, as the server picks it. The
 * server reads the same row with its own query (app/api/workflow-tasks/route.ts, `formPrevious`).
 */
export function selectPreviousProtocol<T extends Candidate>(tasks: T[], input: { templateIds: string[]; facilityId: string | null; exclude?: string | null }): T | null {
  if (!input.facilityId) return null;
  const ids = new Set(input.templateIds);
  const time = (value: string | Date | null | undefined) => value ? new Date(value).getTime() || 0 : 0;
  return tasks
    .filter((task) => task.kind === "FORM" && task.status === "COMPLETED" && task.id !== input.exclude && task.facilityId === input.facilityId
      && ids.has(String((task.data as { details?: { templateId?: string } } | null)?.details?.templateId ?? "")))
    .sort((a, b) => time(b.completedAt ?? b.updatedAt) - time(a.completedAt ?? a.updatedAt))[0] ?? null;
}

/** The earlier protocol's own document and answers, as stored in a task's data. */
export const protocolOf = (data: unknown) => {
  const details = (data as { details?: { document?: unknown; values?: unknown } } | null)?.details;
  return { document: details?.document, values: details?.values };
};
