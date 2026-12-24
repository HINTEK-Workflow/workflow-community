// A run's limits, in one place (HINTEGO ai som agent, steg 1, 2026-12-13; docs/agent-design.md avsnitt 2). Pure: only numbers.
// The missions' scheduled runs keep their own limits (lib/agents) until they move to this engine.

/** Active time per run. The time the run waits for the person (Godkänn, a question) is not counted. */
export const RUN_ACTIVE_MS = 10 * 60_000;
/** Tool calls per run. */
export const RUN_TOOL_CALLS = 40;
/** Tool calls per round; a round is one reservation in the credit ledger. */
export const ROUND_TOOL_CALLS = 8;
/**
 * Model calls per round: the round's tool calls one at a time, a call for the plan and the answer. The round's output reservation
 * is divided between them, and the last one is always the answer.
 */
export const ROUND_MODEL_CALLS = 10;
/** Calls to the plan tool per round; they are not counted as tool calls, but a round never takes more of them. */
export const ROUND_PLAN_CALLS = 4;
/** Read tools run side by side when one model call asks for several. */
export const PARALLEL_READ_TOOLS = 4;
/**
 * Whether a model call may ask for several tools at once. Off: `parallel_tool_calls` together with the strict answer format has not
 * been tried against the provider (docs/agent-design.md avsnitt 11, punkt 8). The code for four read tools at a time is there and
 * tested with a faked adapter; switch this on only after a run against the real model has shown that the provider accepts it.
 */
export const PARALLEL_READS = false;
/**
 * The chat's own answer (the loop in memory, lib/agent-runs/turn.ts runToolLoop): the model may ask for several tools in one call.
 * Every call is still run one at a time, in order, with its own check – only the number of model calls goes down, and with it what
 * is sent again each turn (2026-12-23, kostnad). A run keeps PARALLEL_READS above.
 */
export const CHAT_PARALLEL_CALLS = true;
/** Steps in a plan, and the length of a step's title. */
export const PLAN_MAX_STEPS = 12;
export const PLAN_TITLE_MAX = 80;
export const PLAN_NOTE_MAX = 300;
/** A question to the person: its length, and the number and length of its answer choices. */
export const QUESTION_MAX = 300;
export const QUESTION_MAX_OPTIONS = 4;
export const QUESTION_OPTION_MAX = 80;
/** How long a run waits for the person; follows how long a proposal can be approved. */
export const RUN_WAIT_MS = 24 * 60 * 60_000;
/** Changes made under Tillåt alltid per run (steg 3; nothing uses it before that). */
export const RUN_ALWAYS_CHANGES = 20;
/** Runs working at the same time per person, and runs that are not ended per conversation. */
export const RUNS_PER_PERSON = 2;
export const RUNS_PER_CONVERSATION = 1;
/** Runs a person may have waiting in the queue beyond those that work; one more is refused. */
export const RUNS_QUEUED_PER_PERSON = 5;
/** The lock a worker holds on a run, and how often it is renewed. */
export const RUN_LOCK_MS = 2 * 60_000;
export const RUN_LOCK_RENEW_MS = 30_000;
/** How often a working run looks for the person's Stoppa. */
export const RUN_STOP_POLL_MS = 2_000;
/** Runs working at the same time in one process, and how often the worker looks for runs by itself. */
export const WORKER_MAX_RUNS = 3;
export const WORKER_POLL_MS = 15_000;
/** The run's credit ceiling: at most this many rounds, counted with the price list (svar 2, 2026-12-13). */
export const CREDIT_CAP_ROUNDS = 6;
/** A failed model call is tried once more. */
export const MODEL_CALL_RETRIES = 1;
/** The answer while it is written is saved at most this often. */
export const DRAFT_SAVE_MS = 500;
/** A ledger run nobody finished is given back after this long (the worker's sweep), and how often the worker sweeps. */
export const ABANDONED_AI_RUN_MS = 30 * 60_000;
export const ABANDONED_SWEEP_MS = 5 * 60_000;
/** The panel has the run in view when it asked this recently; decides whether a notice is sent. */
export const RUN_SEEN_MS = 20_000;
/** What the run's log of done steps keeps for the next round's input: the newest entries, each cut short. */
export const DONE_LOG_MAX = 40;
export const DONE_TEXT_MAX = 200;
/** A round's input reservation in tokens: the AI log's own ceiling for a run. */
export const ROUND_INPUT_TOKENS = 200_000;

export type RunLeft = { toolCalls: number; activeMs: number; credits: number | null };

/** What is left of the run's limits. `credits` is null when the run is not charged credits. */
export function runLeft(run: { toolCalls: number; activeMs: number; chargedCredits: number; creditCap: number | null }): RunLeft {
  return {
    toolCalls: Math.max(0, RUN_TOOL_CALLS - run.toolCalls),
    activeMs: Math.max(0, RUN_ACTIVE_MS - run.activeMs),
    credits: run.creditCap === null ? null : Math.max(0, run.creditCap - run.chargedCredits),
  };
}

/** The limit a run has reached, or null. */
export function limitReached(run: { toolCalls: number; activeMs: number }): "time" | "calls" | null {
  if (run.activeMs >= RUN_ACTIVE_MS) return "time";
  if (run.toolCalls >= RUN_TOOL_CALLS) return "calls";
  return null;
}

/** The run's credit ceiling from what one round reserves. */
export const creditCapFor = (roundCredits: number) => Math.max(0, Math.floor(roundCredits)) * CREDIT_CAP_ROUNDS;
