// What comes in from the chat and the panel about a run (HINTEGO ai som agent, steg 1 och 2, 2026-12-13). Pure: when a question
// becomes a run, what the route /api/ai/runs reads from its address and its body, and the key of a run's notice. No database.
import { z } from "zod";

// ---------- when a question becomes a run ----------

/** What the chat's entry knows about a question when it has decided that the question goes to the AI model. */
export type RunCandidate = {
  /** The company's switch Arbeta i bakgrunden is on (and its AI shares the chat and the work). */
  backgroundRuns: boolean;
  /** The words ask for work (isWorkRequest) or go on with an assignment (lib/ai/assignment.ts), or the answer is likely to build a card (multiStepLikely). */
  workRequest: boolean;
  multiStep: boolean;
  /** Formulär med AI, a tip's question, Skriv med AI and the globe keep today's way inside the request. */
  form: boolean;
  fromTip: boolean;
  summary: boolean;
  web: boolean;
};

/**
 * Whether the question is started as a run in the background (docs/agent-design.md avsnitt 5, "Vilka frågor blir körningar"): a
 * work request or a multi-step question, in a company that has switched runs on. Everything else is answered inside the request,
 * exactly as before. A run has no web search, so that keeps the request's way. A photo goes along since #71 (2026-12-14,
 * lib/agent-runs/photo.ts): the chat's entry has checked that the run's model reads photos.
 */
export function becomesRun(candidate: RunCandidate): boolean {
  if (!candidate.backgroundRuns) return false;
  if (candidate.form || candidate.fromTip || candidate.summary || candidate.web) return false;
  return candidate.workRequest || candidate.multiStep;
}

/** How the chat's entry goes on when a run could not be started: today's way inside the request, or the reason as the answer. */
export function afterFailedStart(code: string): "request" | "reason" {
  return code === "busy" || code === "queue" ? "reason" : "request";
}

/**
 * Whether a message written in a conversation goes to the conversation's run that is not ended. Not a form question, a tip's
 * question or Skriv med AI: those are answered inside the request as before. A photo goes along (#71).
 */
export function goesToActiveRun(message: { backgroundRuns: boolean; form: boolean; fromTip: boolean; summary: boolean }): boolean {
  return message.backgroundRuns && !message.form && !message.fromTip && !message.summary;
}

// ---------- the route /api/ai/runs ----------

const id = z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/);
/** The panel's cursor: the number of the latest step it has read. Anything else reads from the start. */
export function runCursor(value: string | null): number {
  if (value === null || !/^\d{1,10}$/.test(value)) return 0;
  const number = Number(value);
  return Number.isSafeInteger(number) && number <= 2_147_483_647 ? number : 0;
}

export type RunQuery = { by: "id"; id: string; after: number } | { by: "conversation"; conversationId: string; after: number };

/** GET /api/ai/runs?id=…&after=N or ?conversation=…&after=N. Null: neither, both, or an id that is no id. */
export function parseRunQuery(params: URLSearchParams): RunQuery | null {
  const run = params.get("id");
  const conversation = params.get("conversation");
  if ((run === null) === (conversation === null)) return null;
  const parsed = id.safeParse(run ?? conversation);
  if (!parsed.success) return null;
  const after = runCursor(params.get("after"));
  return run !== null ? { by: "id", id: parsed.data, after } : { by: "conversation", conversationId: parsed.data, after };
}

export const RUN_ACTIONS = ["stop", "answer", "continue", "end"] as const;
export type RunActionName = (typeof RUN_ACTIONS)[number];
/** POST /api/ai/runs: { id, action, text? }. `text` is the answer, and only an answer has one. */
export const runActionSchema = z.discriminatedUnion("action", [
  z.object({ id, action: z.literal("stop") }).strict(),
  z.object({ id, action: z.literal("answer"), text: z.string().trim().min(1, "Svaret är tomt.").max(2_000) }).strict(),
  z.object({ id, action: z.literal("continue") }).strict(),
  z.object({ id, action: z.literal("end") }).strict(),
]);
export type RunAction = z.infer<typeof runActionSchema>;

// ---------- the notice ----------

export const RUN_NOTICE_PREFIX = "AGENTRUN:";
export const RUN_NOTICE_STATES = ["done", "failed", "waiting"] as const;
export type RunNoticeState = (typeof RUN_NOTICE_STATES)[number];

/**
 * The key of a run's notice (NoticeDelivery is unique per person, channel and key): one per run and state – and, for a run that
 * waits, per round, since a run may wait for the person more than once. The same state is never told twice.
 */
export function runNoticeKey(runId: string, state: RunNoticeState, round = 0): string {
  return state === "waiting" ? `${RUN_NOTICE_PREFIX}${runId}:waiting:${Math.max(0, Math.floor(round))}` : `${RUN_NOTICE_PREFIX}${runId}:${state}`;
}

/** The run and the state of a notice's key; null for any other key (a mission's notice has another prefix). */
export function readRunNoticeKey(key: string): { runId: string; state: RunNoticeState } | null {
  if (!key.startsWith(RUN_NOTICE_PREFIX)) return null;
  const [runId, state] = key.slice(RUN_NOTICE_PREFIX.length).split(":");
  return runId && (RUN_NOTICE_STATES as readonly string[]).includes(state ?? "") ? { runId, state: state as RunNoticeState } : null;
}

/** Whether the panel has the run in view: it asked within `seenMs`. */
export function panelHasRunInView(lastSeenAt: Date | null, now: Date, seenMs: number): boolean {
  return lastSeenAt !== null && now.getTime() - lastSeenAt.getTime() < seenMs;
}
