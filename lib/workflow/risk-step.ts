import { z } from "zod";
import { RISK_FORM_ID } from "./builtin-originals";
import { formLeafBlocks, type FormDocument } from "./form-document";
import { cleanRiskAnswers, LEGACY_RISK_QUESTIONS, RISK_BANK_MAX, riskAnswerLabel, riskAnswerOutcome, riskAnswerValid, riskQuestionLabel, riskQuestionSchema, vetAskedQuestions, type RiskQuestion } from "./risk-questions";
import { riskBasisSchema, riskReviewHint, sameRiskBasis, type RiskBasis } from "./round-risk-basis";

/**
 * Riskbedömning som steg på arbetsordern (2026-10-08, beslut 3; since 2026-10-26 "Arbetsordern styr": the step is
 * only on the work order, and the tasks in it inherit it – a task never has a step of its own). Before the work starts the
 * work order has a risk step. Simplified by default (a few questions in Workflow's own words and a confirmation by the
 * person); extended – a real risk assessment linked to the job – when an answer shows a risk or when the person chooses it.
 * Starting the time and completing are refused until the step is done. The task type's level (Egenkontroll, "Krävd nivå")
 * is about who may do the task, not the risk assessment, so it never forces extended (2026-10-09).
 *
 * Pure rules shared by Cloud (the routes), Local, the demo and the screen. Stored in the task's own JSON data
 * (`data.riskCheck`, and `data.riskStep` on tasks created since the step exists), so no migration: older tasks and .hwf
 * files parse unchanged and are never locked. The wording is Workflow's own; no text from standards or publishers.
 */

/** The five fixed questions before 2026-11-30 (Riskfrågor): what a stored check without its own list of questions was asked. */
export const RISK_QUESTIONS = LEGACY_RISK_QUESTIONS;
export type RiskQuestionId = string;
export const RISK_ANSWERS = ["yes", "no", "unsure"] as const;
export type RiskAnswer = (typeof RISK_ANSWERS)[number];
export const RISK_ANSWER_LABELS: Record<RiskAnswer, string> = { yes: "Ja", no: "Nej", unsure: "Osäker" };

const answer = z.union([z.string().trim().max(300), z.number().finite()]);
export const riskCheckSchema = z.object({
  level: z.enum(["simplified", "extended"]).default("simplified"),
  // Riskfrågor (2026-11-30): the answers by the question's id – Ja/Nej/Osäker, an option, a number or a short text.
  answers: z.record(z.string().max(64), answer).refine((answers) => Object.keys(answers).length <= 40, "För många svar.").default({}),
  // The questions actually asked (text, type and rule), stored with the answers so an old check is always shown as answered.
  // Missing on a check made before 2026-11-30: it was asked the fixed five (RISK_QUESTIONS).
  questions: z.array(riskQuestionSchema).min(1).max(RISK_BANK_MAX).optional(),
  confirmedBy: z.string().trim().max(160).default(""),
  confirmedById: z.string().max(100).optional(),
  // Set by the persistence boundary (the server, Local's store, the demo), never trusted from a client.
  confirmedAt: z.iso.datetime().nullable().default(null),
  extendedTaskId: z.string().min(1).max(100).optional(),
  // Undantag (2026-11-02, RISK_EXCEPTION_LABEL): the step skipped because the work is already done. The reason is the person's;
  // who and when are set by the persistence boundary, like the confirmation, never trusted from a client.
  exception: z.object({
    reason: z.string().trim().min(1, "Skriv varför riskbedömningen inte görs.").max(1000),
    by: z.string().trim().max(160).default(""),
    byId: z.string().max(100).optional(),
    at: z.iso.datetime().nullable().default(null),
  }).optional(),
  // Gäller tills något ändras (2026-12-02): what a round's work order's assessment was confirmed for (lib/workflow/round-risk-basis.ts).
  // Set by the persistence boundary with each new confirmation, never trusted from a client; absent before 0.98 and off rounds.
  basis: riskBasisSchema.optional(),
  // Bekräfta igen (Behöver ses över): the person has looked the answers over after a change. Read by the boundary, never stored.
  reconfirm: z.boolean().optional(),
  // Använd gällande riskbedömning: the round's earlier work order whose assessment this one took over (checked by the server).
  carriedFrom: z.string().min(1).max(100).optional(),
})
  // An answer must fit its question (Ja/Nej/Osäker, a known option, a number, a text); an answer to a question not asked is dropped.
  .superRefine((check, issue) => {
    for (const question of check.questions ?? LEGACY_RISK_QUESTIONS) {
      const value = check.answers[question.id];
      if (value !== undefined && !riskAnswerValid(question, value)) issue.addIssue({ code: "custom", path: ["answers", question.id], message: "Svaret passar inte frågan." });
    }
  })
  .transform((check) => ({ ...check, answers: cleanRiskAnswers(check.questions ?? LEGACY_RISK_QUESTIONS, check.answers) }));
export type RiskCheck = z.output<typeof riskCheckSchema>;
export const emptyRiskCheck = (): RiskCheck => ({ level: "simplified", answers: {}, confirmedBy: "", confirmedAt: null });

/**
 * Undantag från riskbedömningen (2026-11-02: "om jag var klar med tillbudet och skapade en arbetsorder efteråt så skall jag
 * inte behöva göra riskbedömning"): whoever may do the step says the work is already done, with a reason. It lifts the block on
 * Starta tid and Färdigställ for this work order and the tasks in it, and the report says so. A company can turn it off
 * (Inställningar → Arbetssätt; on by default); stored in WorkspaceSettings.profile, so no migration.
 */
export const RISK_EXCEPTION_LABEL = "Arbetet är redan utfört";
export const RISK_EXCEPTION_DEFAULT_REASON = "Arbetet var redan klart när arbetsordern skapades, så riskbedömningen kunde inte göras före arbetet.";
export const RISK_EXCEPTION_REPORT_TITLE = "Riskbedömning ej gjord: arbetet redan utfört";
export const RISK_EXCEPTION_OFF = "Företaget har stängt av undantaget. Gör riskbedömningen.";

/** The company's choice from WorkspaceSettings.profile: on unless it has been turned off. */
export const riskExceptionOn = (profile: unknown): boolean => !(profile && typeof profile === "object" && (profile as { riskExceptionOff?: unknown }).riskExceptionOff === true);

/**
 * Why this save may not take the exception, or null. Only a new or changed exception is refused while it is off: one
 * already made stays, with its reason and its person, and so does the way to take it back.
 */
export function riskExceptionRefusal(data: unknown, stored: unknown, allowed: boolean): string | null {
  if (allowed) return null;
  const next = riskCheckOf(data)?.exception;
  if (!next) return null;
  const before = riskCheckOf(stored)?.exception;
  return before && before.reason === next.reason ? null : RISK_EXCEPTION_OFF;
}

/** The task's risk check from its data, or null (older tasks and anything malformed have none). */
export function riskCheckOf(data: unknown): RiskCheck | null {
  const raw = data && typeof data === "object" ? (data as { riskCheck?: unknown }).riskCheck : undefined;
  if (!raw) return null;
  const parsed = riskCheckSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * The questions a check was asked (Riskfrågor, 2026-11-30): its own stored list; the fixed five for a check made before then
 * (answers without a list); before the first answer, the draw the page shows (`drawn`), else the fixed five.
 */
export function askedRiskQuestions(check: RiskCheck | null | undefined, drawn?: readonly RiskQuestion[] | null): readonly RiskQuestion[] {
  if (check?.questions?.length) return check.questions;
  if (check && Object.keys(check.answers).length) return LEGACY_RISK_QUESTIONS;
  return drawn?.length ? drawn : LEGACY_RISK_QUESTIONS;
}

/** The list to store with the next change of a check: the one it has, none for a check made before 2026-11-30, else the draw shown. */
export function questionsToStore(check: RiskCheck | null | undefined, drawn: readonly RiskQuestion[] | null | undefined): RiskQuestion[] | undefined {
  if (check?.questions?.length) return check.questions;
  if (check && Object.keys(check.answers).length) return undefined;
  return drawn?.length ? [...drawn] : undefined;
}

/** The task data with the risk check set, or removed. */
export function withRiskCheck<T extends object>(data: T, check: RiskCheck | null): T {
  const { riskCheck: _old, ...rest } = data as T & { riskCheck?: unknown };
  void _old;
  return (check ? { ...rest, riskCheck: check } : rest) as T;
}

/**
 * A screen's starting point with the risk check as it is now (2026-11-20): the risk step saves every answer at once, so a
 * confirmed risk assessment is never something to throw away – Avbryt or Bakåt after it neither asks "Kasta ändringarna?" nor
 * takes the confirmation back.
 */
export function withCurrentRiskCheck<T extends object>(start: T, current: unknown): T {
  return withRiskCheck(start, riskCheckOf(current));
}

type TaskLike = { kind: string; formArea?: string | null; data: unknown };

/** A risk assessment never needs a risk step of its own: the old kind, the risk form (Workflow's or the company's version). */
export function isRiskAssessmentTask(task: TaskLike): boolean {
  if (task.kind === "RISK_ASSESSMENT") return true;
  if (task.kind !== "FORM") return false;
  if (task.formArea === "risk-assessment") return true;
  const details = (task.data as { details?: { templateId?: string; document?: FormDocument } } | null | undefined)?.details;
  if (details?.templateId === RISK_FORM_ID) return true;
  // A copy of the risk form (Local has no permission area): its table of hazards with a protective measure each.
  try {
    return Boolean(details?.document && formLeafBlocks(details.document).some((block) => block.type === "table" && ["fara", "atgard"].every((key) => block.columns.some((column) => column.key === key))));
  } catch { return false; }
}

/** Created since the step exists (`data.riskStep`, set by the persistence boundary on creation) and not a risk assessment. */
export function riskStepRequired(task: TaskLike): boolean {
  const flag = task.data && typeof task.data === "object" ? (task.data as { riskStep?: unknown }).riskStep : undefined;
  return flag === true && !isRiskAssessmentTask(task);
}

/**
 * Whether the gates (Starta tid, Färdigställ) ask about the risk step: a work order with the step, and every task in a work
 * order except a risk assessment – the task follows its work order's step (Arbetsordern styr, 2026-10-26). An older task
 * outside a work order (a Local file before the upgrade) keeps its own flag.
 */
export function riskStepApplies(task: TaskLike & { workOrderId?: string | null }): boolean {
  if (task.kind === "WORK_ORDER") return riskStepRequired(task);
  if (isRiskAssessmentTask(task)) return false;
  return Boolean(task.workOrderId) || riskStepRequired(task);
}

/** Whether the persistence boundary stamps the step on a new task: only a work order gets it (2026-10-26). */
export const riskStepExempt = (task: TaskLike) => task.kind !== "WORK_ORDER" || isRiskAssessmentTask(task);

export type LinkedTaskState = { id: string; title: string; status: string; kind?: string };
/** What the rule needs besides the task itself, read by each place from its own store. */
export type RiskStepContext = {
  /** The linked extended risk assessment as read now; null when there is none or it was not found. */
  extended: LinkedTaskState | null;
  /** The work order the task belongs to (Fas 2, `workOrderId`) and whether its own risk step is done. */
  workOrder: (LinkedTaskState & { done: boolean; /** Done through the exception: the assessment was not made. */ exception?: boolean }) | null;
  /**
   * Ingen riskbedömning (2026-11-30): the company has turned the step off for this protocol's form – or, for a work order, for
   * the form of every open task in it (a work order without tasks keeps its step). Read by Cloud from the company's settings.
   */
  riskOff?: boolean;
  /** The questions drawn for this step while none is answered (Riskfrågor, 2026-11-30); a check keeps its own list after that. */
  questions?: readonly RiskQuestion[] | null;
  /**
   * Behöver ses över (2026-12-02): on a round's work order, what has changed since its risk assessment was confirmed
   * (riskBasisChanges, read by Cloud). Empty or absent: the assessment still holds.
   */
  review?: readonly string[];
};
export const emptyRiskStepContext = (): RiskStepContext => ({ extended: null, workOrder: null });

export type RiskStepState = {
  /** The task has the step at all. */
  applies: boolean;
  done: boolean;
  via: "not-required" | "completed" | "work-order" | "simplified" | "extended" | "exception" | null;
  /** The step is done through the exception, here or on the work order the task follows: no assessment was made. */
  exception?: boolean;
  extendedRequired: boolean;
  /** Why extended is required: an answer that shows risk, or the person's own choice. */
  extendedReason: "answers" | "chosen" | null;
  /** Questions whose answer stops the work or requires an action (before 2026-11-30: Nej or Osäker). */
  riskAnswers: RiskQuestionId[];
  /** Of those, the ones whose answer stops the work. */
  stops?: RiskQuestionId[];
  unanswered: RiskQuestionId[];
  /** Behöver ses över: what has changed since the confirmation; the answers are looked over and confirmed again. */
  review?: readonly string[];
  /** What to do next, in one sentence (empty when done). */
  hint: string;
};

const NOT_REQUIRED: RiskStepState = { applies: false, done: true, via: "not-required", extendedRequired: false, extendedReason: null, riskAnswers: [], unanswered: [], hint: "" };

/** The rule: whether the task's risk step is done, and what is left. */
export function riskStepState(task: TaskLike & { status: string }, context: RiskStepContext): RiskStepState {
  // Ingen riskbedömning (2026-11-30): the form's protocol, and a work order of only such protocols, have no step.
  if (context.riskOff) return NOT_REQUIRED;
  // A task in a work order follows the work order's step: done when it is, otherwise "do it on the work order".
  if (task.kind !== "WORK_ORDER" && context.workOrder && !isRiskAssessmentTask(task)) {
    const base = { applies: true as const, extendedRequired: false, extendedReason: null, riskAnswers: [] as RiskQuestionId[], unanswered: [] as RiskQuestionId[] };
    if (task.status === "COMPLETED") return { ...base, done: true, via: "completed", hint: "" };
    if (context.workOrder.done) return { ...base, done: true, via: "work-order", hint: "", ...(context.workOrder.exception ? { exception: true } : {}) };
    return { ...base, done: false, via: null, hint: `Gör riskbedömningen på arbetsordern ”${context.workOrder.title || "Arbetsorder"}”.` };
  }
  if (!riskStepRequired(task)) return NOT_REQUIRED;
  const check = riskCheckOf(task.data);
  // The exception decides on its own: answers that show a risk or a chosen extended assessment no longer ask for anything. It comes
  // before "completed", so a finished work order still says that no assessment was made.
  if (check?.exception) return { applies: true, done: true, via: "exception", exception: true, extendedRequired: false, extendedReason: null, riskAnswers: [], unanswered: [], hint: "" };
  // Each question's rule (Riskfrågor, 2026-11-30): an answer that stops the work or requires an action asks for the extended
  // assessment, as Nej and Osäker always did.
  const outcomes = askedRiskQuestions(check, context.questions).map((question) => ({ id: question.id, outcome: riskAnswerOutcome(question, check?.answers[question.id]) }));
  const riskAnswers = outcomes.filter((item) => item.outcome === "action" || item.outcome === "stop").map((item) => item.id);
  const stops = outcomes.filter((item) => item.outcome === "stop").map((item) => item.id);
  const unanswered = outcomes.filter((item) => item.outcome === null).map((item) => item.id);
  const extendedReason = riskAnswers.length ? "answers" : check?.level === "extended" ? "chosen" : null;
  const extendedRequired = extendedReason !== null;
  const base = { applies: true, extendedRequired, extendedReason, riskAnswers, unanswered, ...(stops.length ? { stops } : {}) } as const;
  // A completed task is never locked again; it shows what was done.
  if (task.status === "COMPLETED") return { ...base, done: true, via: "completed", hint: "" };
  const linked = check?.extendedTaskId && context.extended?.id === check.extendedTaskId ? context.extended : null;
  if (linked && linked.status === "COMPLETED") {
    // The extended assessment too (2026-12-02): its grund is stamped when it is färdigställd; a change asks for it to be looked over.
    if (task.kind === "WORK_ORDER" && context.review?.length) return { ...base, done: false, via: null, review: context.review, hint: riskReviewHint(context.review, true) };
    return { ...base, done: true, via: "extended", hint: "" };
  }
  if (!extendedRequired && !unanswered.length && check?.confirmedAt) {
    // Gäller tills något ändras (2026-12-02): a round's work order whose grund changed since the confirmation is looked over again.
    if (task.kind === "WORK_ORDER" && context.review?.length) return { ...base, done: false, via: null, review: context.review, hint: riskReviewHint(context.review) };
    return { ...base, done: true, via: "simplified", hint: "" };
  }
  // A task that belongs to a work order inherits the work order's completed risk step.
  if (context.workOrder?.done) return { ...base, done: true, via: "work-order", hint: "" };
  const hint = linked ? `Gör klart och färdigställ riskbedömningen ”${linked.title || "Riskbedömning"}”.`
    : check?.extendedTaskId ? "Den kopplade riskbedömningen hittades inte. Skapa en ny utökad riskbedömning."
    : stops.length ? "Ett svar stoppar arbetet tills en utökad riskbedömning är gjord. Skapa den med Gör utökad riskbedömning."
    : riskAnswers.length ? "Ett svar visar en risk, så en utökad riskbedömning krävs. Skapa den med Gör utökad riskbedömning."
    : extendedRequired ? "Skapa den utökade riskbedömningen med Gör utökad riskbedömning."
    : unanswered.length ? "Svara på frågorna i riskbedömningen och bekräfta."
    : "Bekräfta riskbedömningen.";
  return { ...base, done: false, via: null, hint: context.workOrder ? `${hint} Eller gör den på arbetsordern ”${context.workOrder.title || "Arbetsorder"}”.` : hint };
}

/**
 * The step as the task page shows it. An unsaved task gets the flag when it is saved, so it is shown from the start; one
 * opened in a work order (Starta ronden, Ny uppgift, Koppla till arbetsorder) needs its order in `context.workOrder` – read
 * by the page with the order's id – so it follows the work order's step like a saved task does, not a step of its own
 * (2026-10-29: the new round protocol asked its own questions and Starta tid did nothing).
 */
export function pageRiskStepState(task: TaskLike & { id?: string | null; status: string }, context: RiskStepContext): RiskStepState {
  const data = task.id ? task.data : { ...(task.data && typeof task.data === "object" ? task.data : {}), riskStep: true };
  return riskStepState({ ...task, data }, context);
}

/** The refusal for starting the time or completing while the step is not done, or null. */
export function riskStepRefusal(state: RiskStepState, action: "start" | "complete"): string | null {
  if (!state.applies || state.done) return null;
  return `${action === "start" ? "Gör riskbedömningen innan du startar tiden." : "Gör riskbedömningen innan du färdigställer uppgiften."} ${state.hint}`.trim();
}

const sameRecord = (a: Record<string, unknown>, b: Record<string, unknown>) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((key) => a[key] === b[key]);
const questionIds = (check: RiskCheck) => (check.questions ?? []).map((question) => question.id).join("|");
const sameAnswers = (a: RiskCheck | null, b: RiskCheck | null) => Boolean(a && b && a.level === b.level && sameRecord(a.answers, b.answers) && questionIds(a) === questionIds(b));

/**
 * The questions a save may store (Riskfrågor, 2026-11-30): once a check has its list it keeps it – a later bank change never
 * rewrites what was asked. A new list is checked against the questions the company knows (`known`, Cloud) so it carries the
 * bank's own wording and rules; the answers are kept only for the questions asked, and only valid ones.
 */
function withAskedQuestions(next: RiskCheck, before: RiskCheck | null, known: ReadonlyMap<string, readonly RiskQuestion[]> | undefined): RiskCheck {
  const { questions: sent, ...rest } = next;
  const vetted = before?.questions?.length ? before.questions : sent?.length ? (known ? vetAskedQuestions(sent, known) : sent) : undefined;
  const questions = vetted?.length ? vetted : undefined;
  const answers = cleanRiskAnswers(questions ?? (Object.keys(next.answers).length ? LEGACY_RISK_QUESTIONS : []), next.answers);
  return { ...rest, answers, ...(questions ? { questions } : {}) };
}

/**
 * The persistence boundary (Cloud's route, Local's store, the demo): a new task gets `riskStep` (unless it is a risk
 * assessment), a saved one keeps what it was created with whatever the client sends, and the confirmation's person and time
 * are set here – kept while the answers are unchanged, set anew when they change. The exception's person and time likewise: kept
 * while its reason is unchanged, set here when it is new. Whether it is allowed at all is riskExceptionRefusal, asked by the boundary first.
 */
export function stampRiskStep<T extends object>(data: T, input: { created: boolean; stored: unknown; exempt: boolean; actor: { id: string; name: string }; now: string;
  /** Cloud: the questions the company knows, to check a new list of asked questions against (vetAskedQuestions). */
  known?: ReadonlyMap<string, readonly RiskQuestion[]>;
  /**
   * Gäller tills något ändras (2026-12-02): a round's work order's grund as it is now (Cloud), stored with each new confirmation.
   * A confirmation is kept while its answers are unchanged; Bekräfta igen (`reconfirm`) after the grund changed stamps it anew.
   */
  basis?: RiskBasis | null;
  /** The grund of the work order as stored before this save: adopted by a confirmation from before 0.98 that has none. */
  priorBasis?: RiskBasis | null }): T {
  const { riskStep: _flag, ...rest } = data as T & { riskStep?: unknown };
  void _flag;
  const storedFlag = input.stored && typeof input.stored === "object" && (input.stored as { riskStep?: unknown }).riskStep === true;
  const flagged = (input.created ? !input.exempt : storedFlag) ? { ...rest, riskStep: true } : rest;
  const sent = riskCheckOf(data);
  const before = riskCheckOf(input.stored);
  // A save that does not carry the check at all (an API/MCP update, an older client) keeps the stored one; only an
  // explicit riskCheck: null clears it, so a confirmed step is never lost by accident.
  if (!sent) return withRiskCheck(flagged as T, !("riskCheck" in (data as object)) && before ? before : null);
  const next = withAskedQuestions(sent, before, input.known);
  const { confirmedById: _id, exception: sentException, basis: _basis, reconfirm, ...withoutStamps } = next;
  void _id; void _basis;
  const exception = !sentException ? undefined
    : before?.exception && before.exception.reason === sentException.reason ? before.exception
    : { reason: sentException.reason, by: input.actor.name.slice(0, 160), byId: input.actor.id.slice(0, 100), at: input.now };
  const unconfirmed = exception ? { ...withoutStamps, exception } : withoutStamps;
  // An extended assessment's grund is stamped by the server when it is färdigställd (stampExtendedRiskBasis); a save of the work
  // order keeps it as long as the same assessment is linked.
  const extendedBasis = before?.basis && before.extendedTaskId && next.extendedTaskId === before.extendedTaskId ? before.basis : undefined;
  if (!next.confirmedAt) return withRiskCheck(flagged as T, { ...unconfirmed, confirmedBy: "", confirmedAt: null, ...(extendedBasis ? { basis: extendedBasis } : {}) });
  // Bekräfta igen counts only when the grund has changed since the confirmation; otherwise the confirmation is kept as it is.
  const reconfirmed = reconfirm === true && Boolean(input.basis) && !sameRiskBasis(before?.basis, input.basis);
  if (before?.confirmedAt && sameAnswers(before, next) && !reconfirmed) {
    // A confirmation from before 0.98 has no grund: it is taken to hold for the work order as it was stored before this save
    // (`priorBasis`), so a change made in this very save is still seen.
    const basis = before.basis ?? input.priorBasis ?? undefined;
    return withRiskCheck(flagged as T, { ...unconfirmed, confirmedBy: before.confirmedBy, confirmedAt: before.confirmedAt, ...(before.confirmedById ? { confirmedById: before.confirmedById } : {}), ...(basis ? { basis } : {}) });
  }
  return withRiskCheck(flagged as T, { ...unconfirmed, confirmedBy: input.actor.name.slice(0, 160), confirmedById: input.actor.id.slice(0, 100), confirmedAt: input.now, ...(input.basis ? { basis: input.basis } : {}) });
}

/** The facts the report shows: the level, each answer, who confirmed and when, or the exception. Empty when the task has no risk check. */
export function riskStepReportFacts(data: unknown): { level: string; rows: { label: string; value: string; risk: boolean }[]; confirmedBy: string; confirmedAt: string | null; extended: boolean; exception: { reason: string; by: string; at: string | null } | null } | null {
  const check = riskCheckOf(data);
  if (!check) return null;
  const extended = check.level === "extended" || Boolean(check.extendedTaskId);
  // The questions as they were asked (Riskfrågor, 2026-11-30), so a later change of the bank never changes an old report.
  const rows = askedRiskQuestions(check).flatMap((question) => {
    const value = check.answers[question.id];
    const outcome = riskAnswerOutcome(question, value);
    return outcome ? [{ label: riskQuestionLabel(question), value: riskAnswerLabel(question, value), risk: outcome !== "ok" }] : [];
  });
  const exception = check.exception ? { reason: check.exception.reason, by: check.exception.by, at: check.exception.at } : null;
  return { level: extended ? "Utökad" : "Förenklad", rows, confirmedBy: check.confirmedBy, confirmedAt: check.confirmedAt, extended, exception };
}
