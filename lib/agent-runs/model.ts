// A run's rules (HINTEGO ai som agent, steg 1, 2026-12-13; docs/agent-design.md avsnitt 1 och 6). Pure: no database, no provider.
// The statuses and the moves between them, the check of the plan and of a question, and what comes next – inside a round and after
// it. The server decides that from facts (waiting proposals, the plan's state, the limits), never from the model saying it is done.
import { PLAN_MAX_STEPS, PLAN_NOTE_MAX, PLAN_TITLE_MAX, QUESTION_MAX, QUESTION_MAX_OPTIONS, QUESTION_OPTION_MAX, ROUND_MODEL_CALLS } from "./limits";

// ---------- statuses ----------

/** The statuses of a run started with a message. (A mission's run also has nothing and skipped, lib/agents/model.ts.) */
export const AGENT_RUN_STATUSES = ["queued", "running", "waiting", "done", "failed", "stopped"] as const;
export type AgentRunStatus = (typeof AGENT_RUN_STATUSES)[number];
/** A run that is not ended: it works, waits for a worker or waits for the person. */
export const ACTIVE_RUN_STATUSES = ["queued", "running", "waiting"] as const satisfies readonly AgentRunStatus[];
export const isAgentRunStatus = (value: unknown): value is AgentRunStatus => (AGENT_RUN_STATUSES as readonly unknown[]).includes(value);
export const runEnded = (status: string) => status === "done" || status === "failed" || status === "stopped";

/**
 * The moves a run may make. queued → running when a worker takes it; running → queued for the next round (or a later try);
 * running → waiting when it needs the person; waiting → queued when the person has answered, decided or pressed Fortsätt;
 * waiting → done when the person ends it or the wait ran out. An ended run never moves again.
 */
const TRANSITIONS: Record<AgentRunStatus, readonly AgentRunStatus[]> = {
  queued: ["running", "stopped", "failed"],
  running: ["queued", "waiting", "done", "failed", "stopped"],
  waiting: ["queued", "done", "stopped"],
  done: [],
  failed: [],
  stopped: [],
};
export function canTransition(from: string, to: string): boolean {
  return isAgentRunStatus(from) && isAgentRunStatus(to) && TRANSITIONS[from].includes(to);
}

// ---------- the plan ----------

export const PLAN_STEP_STATUSES = ["pending", "doing", "done", "skipped"] as const;
export type PlanStepStatus = (typeof PLAN_STEP_STATUSES)[number];
export type PlanStep = { id: string; title: string; status: PlanStepStatus };
export type RunPlan = PlanStep[];

const isStepStatus = (value: unknown): value is PlanStepStatus => (PLAN_STEP_STATUSES as readonly unknown[]).includes(value);
const oneLine = (value: unknown) => (typeof value === "string" ? value : "").replace(/\s+/g, " ").trim();
const sameTitle = (a: string, b: string) => a.toLocaleLowerCase("sv") === b.toLocaleLowerCase("sv");

/** A saved plan read back; anything else than a list of well-formed steps is no plan. */
export function readPlan(value: unknown): RunPlan | null {
  if (!Array.isArray(value) || !value.length) return null;
  const steps = value.flatMap((item) => {
    const row = (item ?? {}) as Record<string, unknown>;
    const title = oneLine(row.title);
    return typeof row.id === "string" && row.id && title && isStepStatus(row.status) ? [{ id: row.id, title: title.slice(0, PLAN_TITLE_MAX), status: row.status }] : [];
  });
  return steps.length ? steps.slice(0, PLAN_MAX_STEPS) : null;
}

export type PlanCheck = { ok: true; plan: RunPlan; note: string; changed: boolean } | { ok: false; error: string };

/**
 * The plan tool's input checked: `steps` is the whole plan in order, 1–12 steps, each with a short title and a status. A step keeps
 * its id while its title is the same, so the panel can follow it from one version of the plan to the next; a new title gets a new
 * id. A refusal is a text the model reads and corrects, never an exception.
 */
export function checkPlan(input: unknown, previous: RunPlan | null): PlanCheck {
  const row = (input ?? {}) as Record<string, unknown>;
  if (!Array.isArray(row.steps) || !row.steps.length) return { ok: false, error: "steps måste vara en lista med minst ett steg." };
  if (row.steps.length > PLAN_MAX_STEPS) return { ok: false, error: `En plan får ha högst ${PLAN_MAX_STEPS} steg. Slå ihop steg som hör ihop.` };
  const old = previous ?? [];
  const taken = new Set<string>();
  let nextNumber = old.reduce((highest, step) => Math.max(highest, Number(/^s(\d+)$/.exec(step.id)?.[1] ?? 0)), 0);
  const plan: RunPlan = [];
  for (const [index, item] of row.steps.entries()) {
    const step = (item ?? {}) as Record<string, unknown>;
    const title = oneLine(step.title);
    if (!title) return { ok: false, error: `Steg ${index + 1} saknar rubrik.` };
    if (title.length > PLAN_TITLE_MAX) return { ok: false, error: `Rubriken på steg ${index + 1} är för lång (högst ${PLAN_TITLE_MAX} tecken).` };
    if (!isStepStatus(step.status)) return { ok: false, error: `Steg ${index + 1} har en ogiltig status. Använd pending, doing, done eller skipped.` };
    if (plan.some((other) => sameTitle(other.title, title))) return { ok: false, error: `Steg ${index + 1} har samma rubrik som ett tidigare steg.` };
    const kept = old.find((other) => sameTitle(other.title, title) && !taken.has(other.id));
    const id = kept?.id ?? `s${(nextNumber += 1)}`;
    taken.add(id);
    plan.push({ id, title, status: step.status });
  }
  const changed = plan.length !== old.length || plan.some((step, index) => step.id !== old[index]!.id || step.status !== old[index]!.status);
  return { ok: true, plan, note: oneLine(row.note).slice(0, PLAN_NOTE_MAX), changed };
}

/** Steps that are not done or skipped. */
export const planStepsLeft = (plan: RunPlan | null) => (plan ?? []).filter((step) => step.status === "pending" || step.status === "doing");
export const planOpen = (plan: RunPlan | null) => planStepsLeft(plan).length > 0;

// ---------- waiting for the person ----------

export type RunQuestion = { text: string; options: string[] };
export type WaitingFor = { kind: "approval"; proposalIds: string[] } | ({ kind: "question" } & RunQuestion) | { kind: "credits" };

export function readWaitingFor(value: unknown): WaitingFor | null {
  const row = (value ?? {}) as Record<string, unknown>;
  if (row.kind === "approval" && Array.isArray(row.proposalIds)) return { kind: "approval", proposalIds: row.proposalIds.filter((id): id is string => typeof id === "string") };
  if (row.kind === "question" && typeof row.text === "string") return { kind: "question", text: row.text, options: Array.isArray(row.options) ? row.options.filter((item): item is string => typeof item === "string") : [] };
  if (row.kind === "credits") return { kind: "credits" };
  return null;
}

export type QuestionCheck = { ok: true; question: RunQuestion } | { ok: false; error: string };

/** The ask_person tool's input checked: one question, at most four short choices (none when the answer is free). */
export function checkQuestion(input: unknown): QuestionCheck {
  const row = (input ?? {}) as Record<string, unknown>;
  const text = oneLine(row.question);
  if (!text) return { ok: false, error: "question saknas." };
  if (text.length > QUESTION_MAX) return { ok: false, error: `Frågan är för lång (högst ${QUESTION_MAX} tecken). Ställ en fråga, i en mening.` };
  const options = (Array.isArray(row.options) ? row.options : []).map(oneLine).filter(Boolean);
  if (options.length > QUESTION_MAX_OPTIONS) return { ok: false, error: `Högst ${QUESTION_MAX_OPTIONS} svarsalternativ.` };
  if (options.some((option) => option.length > QUESTION_OPTION_MAX)) return { ok: false, error: `Ett svarsalternativ får vara högst ${QUESTION_OPTION_MAX} tecken.` };
  return { ok: true, question: { text, options: [...new Set(options)] } };
}

// ---------- what comes next ----------

export type RunLimit = "time" | "calls";

/** What the engine knows before a model call inside a round. */
export type InRoundFacts = {
  /** The round's counted tool calls, and how many it may make (8, or what is left of the run's 40). */
  toolCalls: number;
  toolCallLimit: number;
  /** Model calls made in the round. */
  modelCalls: number;
  /** The model has asked the person something in this round. */
  asked: boolean;
  /** The run has reached a limit (time, calls). */
  limit: RunLimit | null;
  planOpen: boolean;
  /** The run has proposals that wait for Godkänn. */
  pending: boolean;
  /** What is left of the round's token reservation does not hold another tool call and an answer. */
  budgetLow: boolean;
  /** The person has written to the run since the round's input was built. */
  note?: boolean;
};

/**
 * The next model call of a round: "call" (it may use tools), "answer" (it must answer: no tools), or "end" – the round is over
 * without an answer and the next one starts with its input built anew. A round ends without an answer only when its calls are used
 * up while the plan has steps left and nothing waits for the person – or when the person has written to the run in the meantime:
 * then the next model call is the first of a new round, whose input holds what the person wrote. Otherwise the person always gets
 * an account of the round.
 */
export function nextInRound(facts: InRoundFacts): "call" | "answer" | "end" {
  if (facts.asked || facts.limit) return "answer";
  if (facts.note && facts.modelCalls > 0) return "end";
  if (facts.toolCalls >= facts.toolCallLimit || facts.budgetLow) return facts.planOpen && !facts.pending && facts.modelCalls > 0 ? "end" : "answer";
  if (facts.modelCalls >= ROUND_MODEL_CALLS - 1) return "answer";
  return "call";
}

/** What the engine knows when a round is over. */
export type RoundFacts = {
  stopRequested: boolean;
  /** The question the model asked with ask_person in this round. */
  question: RunQuestion | null;
  /** The run's proposals that wait for Godkänn. */
  pendingProposalIds: string[];
  /** The round ended with the model's answer (false: its calls were used up). */
  answered: boolean;
  planOpen: boolean;
  /** The run has already been told once that steps remain. */
  nudged: boolean;
  limit: RunLimit | null;
  /** Another round fits under the run's credit ceiling. */
  canAfford: boolean;
  /** The person wrote to the run during the round, and no model call has seen it yet. */
  note?: boolean;
};

export type NextStep =
  | { status: "stopped" }
  | { status: "waiting"; waitingFor: WaitingFor }
  /** A new round at once; `nudge`: with the remark that steps of the plan remain. */
  | { status: "queued"; nudge: boolean }
  | { status: "done"; reason: "finished" | "limit" | "steps-left"; limit?: RunLimit };

/**
 * What a run does after a round (the table in docs/agent-design.md avsnitt 6), in this order: Stoppa; a question to the person;
 * proposals that wait for Godkänn; a limit reached (done, with what is left); the calls used up with steps left (a new round); an
 * answer with steps left and nothing waiting (one more round with the remark – a second time the run is done); otherwise done.
 * A new round that does not fit under the credit ceiling waits for the person's Fortsätt or Avsluta instead.
 */
export function nextAfterRound(facts: RoundFacts): NextStep {
  if (facts.stopRequested) return { status: "stopped" };
  if (facts.question) return { status: "waiting", waitingFor: { kind: "question", ...facts.question } };
  const another = (nudge: boolean): NextStep => facts.canAfford ? { status: "queued", nudge } : { status: "waiting", waitingFor: { kind: "credits" } };
  // What the person wrote during the round is read by a new round before the run waits for Godkänn or ends.
  if (facts.note && !facts.limit) return another(false);
  if (facts.pendingProposalIds.length) return { status: "waiting", waitingFor: { kind: "approval", proposalIds: [...facts.pendingProposalIds] } };
  if (facts.limit) return { status: "done", reason: "limit", limit: facts.limit };
  if (!facts.answered) return facts.planOpen ? another(false) : { status: "done", reason: "finished" };
  if (facts.planOpen) return facts.nudged ? { status: "done", reason: "steps-left" } : another(true);
  return { status: "done", reason: "finished" };
}

// ---------- the run's steps in the AI log ----------

/** The actions of a run's steps (AiRunEvent.action); the panel reads them by `seq`. */
export const RUN_EVENTS = {
  /** The plan was saved or changed: { plan, note }. */
  plan: "run_plan",
  /** A tool was run: { tool, text, ok, proposalId? }. */
  tool: "run_tool",
  /** The model asked the person: { text, options }. */
  question: "run_question",
  /**
   * The person did something: { kind }. "answer" (an answer to the run's question, or a message to a run that waits: { text }),
   * "note" (a message while a round works: { text }; the next round reads it), "continue" (Fortsätt: { passed? } – the proposals
   * the person went on without deciding), "end" (Avsluta) and "decision" (Godkänn, Avvisa or Ångra on one of the run's proposals:
   * { proposalId, decision: "approved" | "rejected" | "undone", left }).
   */
  person: "run_person",
  /** A round started or ended: { round, phase, credits? }. */
  round: "run_round",
  /** The run changed status: { status, reason?, text? }. */
  status: "run_status",
} as const;
export type RunEventAction = (typeof RUN_EVENTS)[keyof typeof RUN_EVENTS];

/** What the person is told when a run ends because a limit was reached; `left` are the plan's steps that were not done. */
export function limitText(limit: RunLimit, left: readonly string[]): string {
  const why = limit === "time" ? "Körningen nådde gränsen på 10 minuters arbete." : "Körningen nådde gränsen på 40 verktygsanrop.";
  return left.length ? `${why} Kvar i planen: ${left.join("; ")}.` : why;
}
export const STEPS_LEFT_REMARK = "Planen har steg som inte är klara. Gör dem, eller anropa plan och markera dem som done eller skipped med en kort förklaring i note.";
