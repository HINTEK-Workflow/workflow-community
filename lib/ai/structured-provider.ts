import type { z } from "zod";
import type { AiReasoningEffort } from "@/lib/ai/model-catalog";
import { AI_NAME } from "@/lib/ai/assistant-name";

/**
 * The one way from Workflow's agents to an AI provider (plan 2026-10-01, fas 0): a request with fixed instructions,
 * untrusted input as data and a schema the answer must follow. Provider-neutral, so another provider is one more
 * adapter and nothing else changes.
 */
export type StructuredProviderRequest<T> = {
  model: string;
  reasoningEffort: AiReasoningEffort;
  maxOutputTokens: number;
  /** A hash of the organisation and the person, never an id. */
  safetyIdentifier?: string;
  instructions: string;
  input: string;
  /**
   * Bilder (2026-11-21): photos the server prepared (lib/ai/chat-image.ts – JPEG data URLs without metadata), sent with `input` in
   * the same user turn. Only for a model whose card says Bilder; left out, the request is text only as before.
   */
  images?: string[];
  /** Groups requests that share a prefix, so the provider can reuse its prompt cache. A hash, never an id. */
  cacheKey?: string;
  schema: z.ZodType<T>;
  /** The schema's name at the provider: lower case, digits and underscores. */
  schemaName: string;
  /**
   * Strömning (2026-10-24): with this the provider streams (Responses API, stream: true) and every piece of the answer's text
   * is handed on as it arrives. The result, the usage and the schema check are exactly as without it.
   */
  onText?: (delta: string) => void;
  /** A turn that streamed text but ended with tool calls: what was handed on is not the answer. */
  onTextReset?: () => void;
  /** Stops the call (the person closed the chat or pressed Stoppa); the adapter then throws and the caller settles nothing. */
  signal?: AbortSignal;
};

export type ProviderUsage = { inputTokens: number; cachedInputTokens: number; outputTokens: number };

export type StructuredProviderResult<T> = { providerResponseId: string; output: T; usage: ProviderUsage };

/** A function the model may ask the server to run: a name, what it does and a strict JSON Schema for its input. */
export type ProviderTool = { name: string; description: string; parameters: Record<string, unknown> };

/**
 * An answer the model may prepare with tool calls (plan 2026-10-01, fas 1). The adapter only carries the calls: the
 * server decides in `callTool` whether a call is allowed and what it returns, and the adapter never runs more than
 * `maxToolCalls` of them. `maxOutputTokens` is per turn; an answer takes at most `maxToolCalls + 1` turns.
 */
export type ToolLoopRequest<T> = StructuredProviderRequest<T> & {
  tools: ProviderTool[];
  maxToolCalls: number;
  /** Runs one call and returns its result as text (data for the model). Refusals are returned as text, not thrown. */
  callTool(name: string, argumentsJson: string, callId?: string): Promise<string>;
  /**
   * Several calls from one model call (a run's read tools, lib/agent-runs): the results in the same order. `allowed` false: the call
   * is past the limit and is answered without being run. Only used when the turn allows parallel calls.
   */
  callTools?(calls: { name: string; argumentsJson: string; callId: string; allowed: boolean }[]): Promise<string[]>;
  /** Flerstegskortet (#69, 2026-12-11): this answer's own time for the tool loop; default TOOL_LOOP_BUDGET_MS. */
  loopBudgetMs?: number;
  /**
   * The tokens the whole answer is reserved for (#71): when one more call could pass them, the next turn is the answer. So an
   * assignment may make more calls without costing more than it was reserved for.
   */
  tokenBudget?: TokenBudget;
  /**
   * Färre verktyg per fråga (#62 etapp 4): definitions loaded during the answer (find_tools), sent after `tools` from the next turn
   * on. Read before every turn; a name already in `tools` is not sent twice.
   */
  moreTools?: () => readonly ProviderTool[];
  /**
   * A look at the finished answer before it is given (lib/agent-runs/turn.ts runToolLoop): what is wrong with it, as a line the model
   * reads, or null. Asked once per answer; the model then goes on with its tools.
   */
  verifyAnswer?: (output: T) => string | null;
};

/** The tools of one turn: the fixed ones first (the prompt cache), then those loaded during the answer, each name once. */
export function turnTools(tools: readonly ProviderTool[], more: readonly ProviderTool[] = []): ProviderTool[] {
  const names = new Set(tools.map((tool) => tool.name));
  return [...tools, ...more.filter((tool) => !names.has(tool.name) && names.add(tool.name))];
}

/**
 * How long a tool loop may keep fetching before the model must answer with what it has (2026-10-05: an answer
 * with three calls could take most of a minute). The last turn is always an answer.
 */
export const TOOL_LOOP_BUDGET_MS = 20_000;

export type TokenBudget = { inputTokens: number; outputTokens: number; /** What one turn may write (maxOutputTokens). */ outputPerTurn: number; /** About what a tool's result adds to the next turn. */ toolResultTokens: number };

/** Whether the tokens reserved still hold for one more call and the answer after it. `lastInput`: the latest turn's input. */
export function withinTokenBudget(budget: TokenBudget | undefined, usage: { inputTokens: number; outputTokens: number }, lastInput: number): boolean {
  if (!budget || lastInput <= 0) return true;
  const next = lastInput + budget.toolResultTokens + budget.outputPerTurn;
  return usage.outputTokens + 2 * budget.outputPerTurn <= budget.outputTokens && usage.inputTokens + next + (next + budget.toolResultTokens + budget.outputPerTurn) <= budget.inputTokens;
}

/** Whether the next turn may call a tool: within the call limit and the time budget. */
export function toolChoiceFor(called: number, maxToolCalls: number, elapsedMs: number, budgetMs = TOOL_LOOP_BUDGET_MS): "auto" | "none" {
  return called < maxToolCalls && elapsedMs < budgetMs ? "auto" : "none";
}

export type ToolLoopResult<T> = StructuredProviderResult<T> & { turns: number };

/**
 * What the person is told when Workflow AI's provider could not finish an answer (2026-12-08, before the first real runs on Azure): the
 * cases a person can do something about, in Swedish – never the provider's own text. Null: the caller's general reason.
 */
export function providerFailureReason(error: unknown): string | null {
  const failure = (error ?? {}) as { status?: unknown; code?: unknown; name?: unknown; error?: { code?: unknown } };
  const code = String(failure.code ?? failure.error?.code ?? "");
  const name = String(failure.name ?? "");
  if (/content_filter|ResponsibleAIPolicyViolation|content_policy/i.test(code))
    return "Frågan eller svaret stoppades av AI-leverantörens innehållsfilter. Formulera om frågan och försök igen.";
  if (code === "incomplete_max_output_tokens") return "Svaret blev för långt och avbröts. Be om ett kortare svar eller dela upp frågan.";
  if (failure.status === 429) return `${AI_NAME} har många frågor just nu. Vänta en stund och försök igen.`;
  if (/Timeout/i.test(name)) return "AI-modellen svarade inte i tid. Försök igen, gärna med en kortare fråga.";
  return null;
}

export type StructuredProviderAdapter = {
  id: string;
  generateStructured<T>(request: StructuredProviderRequest<T>): Promise<StructuredProviderResult<T>>;
  /** The usage is the sum of every turn. */
  generateWithTools<T>(request: ToolLoopRequest<T>): Promise<ToolLoopResult<T>>;
  /** One model call of a tool loop with its tool calls (lib/agent-runs/turn.ts); generateWithTools is the loop over it. */
  toolTurn: import("@/lib/agent-runs/turn").ToolTurn;
};
