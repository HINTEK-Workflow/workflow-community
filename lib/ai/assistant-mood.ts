/**
 * What the figure in the chat's header shows (the operator's own figure, a client extension: `AssistantFigure`). It follows the
 * chat and nothing else: it waits, looks about while the answer is on its way, talks while the answer is written, and shows for
 * a moment how the question ended. Pure, so the rule is tested without a browser.
 */
export type AssistantMood = "idle" | "thinking" | "answering" | "done" | "failed";

/** How the last question ended: null before any question, while one is on its way and once the moment has passed. */
export type AssistantOutcome = "answered" | "failed" | null;

/**
 * How long the figure shows how the question ended before it waits again. A failure stays longer, so it is seen beside the line
 * that says what went wrong; an answer the person stopped is no failure and shows nothing.
 */
export const ASSISTANT_OUTCOME_MS: Record<Exclude<AssistantOutcome, null>, number> = { answered: 2400, failed: 4000 };

export function assistantMood({ sending, streaming, outcome }: {
  /** A question is on its way. */
  sending: boolean;
  /** The answer is being written in the thread. */
  streaming: boolean;
  outcome: AssistantOutcome;
}): AssistantMood {
  if (sending) return streaming ? "answering" : "thinking";
  if (outcome === "answered") return "done";
  if (outcome === "failed") return "failed";
  return "idle";
}
