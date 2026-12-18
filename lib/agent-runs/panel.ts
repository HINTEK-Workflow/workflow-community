// What the chat's panel does with a run (HINTEGO ai som agent, steg 1 och 2, 2026-12-13; docs/agent-design.md avsnitt 4). Pure: no
// browser, no database – how often the panel asks, how the steps after the cursor are added to those it has, which buttons a run
// shows in which state, and the words of its status. The panel (features/ai/use-agent-run.ts, features/ai/agent-run.tsx) only draws it.
import { plural } from "@/lib/plural";
import { RUN_EVENTS, runEnded, type PlanStep } from "./model";
import type { RunEventView, RunView } from "./store";

// ---------- how often the panel asks ----------

/** While the run works (or waits for a worker) and the panel is in sight. */
export const RUN_POLL_WORKING_MS = 1_500;
/** While the run waits for the person. */
export const RUN_POLL_WAITING_MS = 10_000;
/** The server sends at most this many steps per answer; a full answer is followed by another question at once. */
export const RUN_EVENTS_PER_ANSWER = 200;

export type RunPhase = "working" | "waiting" | "ended";
export const runPhase = (status: string): RunPhase => runEnded(status) ? "ended" : status === "waiting" ? "waiting" : "working";

/**
 * How long until the panel asks about the run again; null: it does not ask. Never while the browser tab is hidden or the chat is
 * closed (the server then sees that nobody watches, and sends a notice instead), and never about a run that is ended.
 */
export function runPollMs(input: { status: string; panelOpen: boolean; tabHidden: boolean }): number | null {
  if (!input.panelOpen || input.tabHidden) return null;
  const phase = runPhase(input.status);
  return phase === "ended" ? null : phase === "waiting" ? RUN_POLL_WAITING_MS : RUN_POLL_WORKING_MS;
}

// ---------- the steps after the cursor ----------

/** A run as the panel holds it: the newest answer from the server, with every step read so far. */
export type FollowedRun = RunView;

/**
 * The server's answer added to what the panel has. The answer holds only the steps after the cursor it was asked with, so they are
 * added to the earlier ones: in order, each step once (an answer that comes twice, or late, adds nothing), and the cursor never
 * moves back. Everything else is the newest answer's. Another run's answer replaces the old run.
 * `withoutSteps`: the answer to one of the person's own actions (POST /api/ai/runs), which holds the run's state but no steps and
 * no cursor of its own; the panel keeps its cursor and reads the new steps with its next question.
 */
export function mergeRun(previous: FollowedRun | null, answer: RunView, options: { withoutSteps?: boolean } = {}): FollowedRun {
  const next = options.withoutSteps ? { ...answer, events: [], lastSeq: previous?.id === answer.id ? previous.lastSeq : 0 } : answer;
  if (!previous || previous.id !== next.id) {
    const events = [...next.events].sort((a, b) => a.seq - b.seq);
    return { ...next, events, lastSeq: Math.max(next.lastSeq, events.at(-1)?.seq ?? 0) };
  }
  const added = next.events.filter((event) => event.seq > previous.lastSeq).sort((a, b) => a.seq - b.seq);
  const events = added.length ? [...previous.events, ...added] : previous.events;
  // An answer that was asked before a newer one came back (two questions in the air) never takes the run back in time.
  const stale = next.lastSeq < previous.lastSeq || (runEnded(previous.status) && !runEnded(next.status));
  return stale ? { ...previous, events } : { ...next, events, lastSeq: Math.max(previous.lastSeq, next.lastSeq, events.at(-1)?.seq ?? 0) };
}

/** Whether the server may have more steps than the answer held. */
export const moreStepsWait = (answer: RunView) => answer.events.length >= RUN_EVENTS_PER_ANSWER;

// ---------- the run's answers in the conversation ----------

type ThreadMessage = { id: string; role: string; content: string; proposals?: { id: string; status: string }[] };

/**
 * The run's answers put into the conversation's messages: an answer the thread does not have is added last, one it has gets the
 * server's text and proposals. Returns the same list when nothing differs, so the thread is not drawn again for nothing.
 */
export function withRunMessages<T extends ThreadMessage>(thread: readonly T[], answers: readonly T[]): readonly T[] {
  const same = (a: T, b: T) => a.content === b.content && (a.proposals ?? []).length === (b.proposals ?? []).length
    && (a.proposals ?? []).every((proposal, index) => proposal.id === b.proposals?.[index]?.id && proposal.status === b.proposals?.[index]?.status);
  const byId = new Map(answers.map((answer) => [answer.id, answer]));
  let changed = false;
  const kept = thread.map((message) => {
    const answer = byId.get(message.id);
    if (!answer) return message;
    byId.delete(message.id);
    if (same(message, answer)) return message;
    changed = true;
    return { ...message, ...answer };
  });
  const added = answers.filter((answer) => byId.has(answer.id));
  return changed || added.length ? [...kept, ...added] : thread;
}

// ---------- what the panel shows ----------

export type RunStepRow = { seq: number; text: string; ok: boolean; /** What became of a change (steg 3): carried out under Tillåt alltid, or not proposed since the person blocks it. */ note?: string };

/** Tillåt alltid, Fråga, Blockera (steg 3, 2026-12-13): the words after a step whose change was carried out at once, or never proposed. */
export const RUN_STEP_ALWAYS = "utfört direkt, du har valt Tillåt alltid";
export const RUN_STEP_BLOCKED = "inget förslag, du har valt Blockera";

/** One row per tool the run has used, in order, in the words the server wrote with the step. */
export function runToolRows(events: readonly RunEventView[]): RunStepRow[] {
  return events.flatMap((event) => {
    if (event.action !== RUN_EVENTS.tool) return [];
    const data = (event.data ?? {}) as { text?: unknown; ok?: unknown; always?: unknown; blocked?: unknown };
    const text = typeof data.text === "string" ? data.text.trim() : "";
    const note = data.blocked === true ? RUN_STEP_BLOCKED : data.always === true ? RUN_STEP_ALWAYS : null;
    // A blocked change is the person's own choice, not a step that failed.
    return text ? [{ seq: event.seq, text, ok: data.ok !== false || data.blocked === true, ...(note ? { note } : {}) }] : [];
  });
}

/** Why the run ended, from its last status step ("limit", "stop", "ended", …); null while it is not ended or the step is not read. */
export function runEndReason(run: Pick<RunView, "status" | "events">): string | null {
  if (!runEnded(run.status)) return null;
  for (let index = run.events.length - 1; index >= 0; index -= 1) {
    const event = run.events[index]!;
    if (event.action !== RUN_EVENTS.status) continue;
    const reason = (event.data as { reason?: unknown } | null)?.reason;
    return typeof reason === "string" ? reason : null;
  }
  return null;
}

export type RunTone = "success" | "warning" | "danger" | "neutral" | "info";
/** The run's status in a word, with the colour of the shared status mark. The words follow the missions' runs (lib/agents/model.ts). */
export function runStatusMark(run: Pick<RunView, "status" | "waitingFor" | "stopRequested" | "events">): { label: string; tone: RunTone } {
  if (run.status === "queued") return run.stopRequested ? { label: "Stoppar", tone: "neutral" } : { label: "Väntar på tur", tone: "neutral" };
  if (run.status === "running") return run.stopRequested ? { label: "Stoppar", tone: "neutral" } : { label: "Pågår", tone: "warning" };
  if (run.status === "waiting") return { label: run.waitingFor?.kind === "approval" ? "Väntar på Godkänn" : run.waitingFor?.kind === "question" ? "Väntar på ditt svar" : "Väntar på dig", tone: "warning" };
  if (run.status === "stopped") return { label: "Stoppad", tone: "neutral" };
  if (run.status === "failed") return { label: "Misslyckades", tone: "danger" };
  const reason = runEndReason(run);
  if (reason === "limit") return { label: "Nådde gränsen", tone: "warning" };
  if (reason === "steps-left" || reason === "ended" || reason === "wait-over") return { label: "Avslutad", tone: "neutral" };
  return { label: "Klar", tone: "success" };
}

export const PLAN_STEP_WORDS: Record<PlanStep["status"], string> = { pending: "Inte påbörjat", doing: "Pågår", done: "Klart", skipped: "Hoppades över" };

/** "Högst 30 krediter. 4 använda hittills." – nothing where the run is not charged credits. */
export function runCreditText(run: Pick<RunView, "creditCap" | "chargedCredits">): string {
  if (run.creditCap === null) return "";
  return `Högst ${plural(run.creditCap, "kredit", "krediter")}. ${run.chargedCredits} ${run.chargedCredits === 1 ? "använd" : "använda"} hittills.`;
}

/** More than this many proposals waiting gives Godkänn alla (svar 5, 2026-12-13). */
export const APPROVE_ALL_ABOVE = 3;

export type RunControls = {
  /** Stoppa: while the run works or waits for a worker. `stopping`: Stoppa is pressed and the run has not stopped yet. */
  stop: boolean;
  stopping: boolean;
  /** Fortsätt: on without the proposals that are not decided, or more credits at the ceiling. */
  goOn: boolean;
  /** Godkänn alla, with the number that waits. */
  approveAll: number;
  /** Avsluta: at the credit ceiling. */
  end: boolean;
  /** The run's question and its answer choices; the field takes a free answer. */
  question: { text: string; options: string[] } | null;
};

/** Which buttons the run shows in its state. */
export function runControls(run: Pick<RunView, "status" | "waitingFor" | "stopRequested">): RunControls {
  const none: RunControls = { stop: false, stopping: false, goOn: false, approveAll: 0, end: false, question: null };
  const phase = runPhase(run.status);
  if (phase === "ended") return none;
  if (phase === "working") return { ...none, stop: !run.stopRequested, stopping: run.stopRequested };
  const waits = run.waitingFor;
  if (!waits) return none;
  if (waits.kind === "question") return { ...none, question: { text: waits.text, options: waits.options } };
  if (waits.kind === "credits") return { ...none, goOn: true, end: true };
  return { ...none, goOn: true, approveAll: waits.proposalIds.length > APPROVE_ALL_ABOVE ? waits.proposalIds.length : 0 };
}

/** What the figure in the chat's header shows while a run works: it thinks. Otherwise the chat's own mood stands. */
export function moodWithRun<T extends string>(chatMood: T, run: Pick<RunView, "status"> | null): T | "thinking" {
  return run && runPhase(run.status) === "working" ? "thinking" : chatMood;
}
