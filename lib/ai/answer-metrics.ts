import type { AiTaskKind } from "@/lib/ai/model-catalog";
import type { ProviderTool } from "@/lib/ai/structured-provider";
import { toolDefinitionsSize } from "@/lib/ai/tool-selection";

/**
 * Mätning per svar (#62 etapp 4, 2026-12-09): what one AI answer used, written in the run's own log (AiRunEvent
 * "tools_called", no new table) so before and after can be compared – turns, tool calls, how large the tool definitions were,
 * what the provider read from its prompt cache, the route, and how long until the first text. Names, questions and answers are
 * never part of it. Answers from the rules have no run (and cost nothing); they are counted from AiMessage.model "Workflow – direkt
 * svar". Pure.
 */
export type ToolCallRecordLike = { name: string; ok: boolean; preloaded?: boolean };

export function answerMeasurement(input: {
  calls: readonly ToolCallRecordLike[];
  definitions: readonly ProviderTool[];
  /** Tools find_tools loaded during the answer, by name. */
  loaded?: readonly string[];
  /** Tools the company allows that were not sent with the question. */
  deferredCount: number;
  turns?: number;
  usage: { inputTokens: number; cachedInputTokens: number; outputTokens: number };
  taskKind: AiTaskKind;
  model: string;
  startedAt: number;
  firstTextAt?: number | null;
  finishedAt: number;
  knowledge: string;
  historyMessages: number;
  /** #69 (2026-12-11): the message was a follow-up the rules handed to the model; the answer took the larger model for a card; the card's steps. */
  followUp?: boolean;
  multiStep?: boolean;
  cardSteps?: number;
}) {
  const sent = toolDefinitionsSize(input.definitions);
  const own = input.calls.filter((call) => !call.preloaded && call.name !== "find_tools");
  return {
    tools: input.calls,
    knowledge: input.knowledge,
    answeredBy: "model" as const,
    taskKind: input.taskKind,
    model: input.model,
    turns: input.turns ?? 1,
    toolCalls: own.length,
    refusedCalls: own.filter((call) => !call.ok).length,
    preloadedCalls: input.calls.filter((call) => call.preloaded).length,
    findToolsCalls: input.calls.filter((call) => call.name === "find_tools").length,
    toolDefinitions: { ...sent, deferred: input.deferredCount, loaded: [...(input.loaded ?? [])] },
    inputTokens: input.usage.inputTokens,
    cachedInputTokens: input.usage.cachedInputTokens,
    cachedShare: input.usage.inputTokens ? Math.round((input.usage.cachedInputTokens / input.usage.inputTokens) * 1000) / 1000 : 0,
    outputTokens: input.usage.outputTokens,
    // Without streaming the first text is the whole answer.
    firstTextMs: Math.max(0, (input.firstTextAt ?? input.finishedAt) - input.startedAt),
    totalMs: Math.max(0, input.finishedAt - input.startedAt),
    historyMessages: input.historyMessages,
    ...(input.followUp ? { followUp: true } : {}),
    ...(input.multiStep ? { multiStep: true } : {}),
    ...(input.cardSteps ? { cardSteps: input.cardSteps } : {}),
  };
}
