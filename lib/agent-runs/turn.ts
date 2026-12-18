// One model call with its tools (HINTEGO ai som agent, steg 1, 2026-12-13): the body of the tool loop, on its own. The chat's
// ordinary answer runs it in a loop in memory (runToolLoop); a run (lib/agent-runs/engine.ts) runs it one call at a time and saves
// the state between the calls, so that an interrupted run goes on from the last saved call. Pure: no provider, no database – the
// adapter gives the model call itself (`ToolTurnModel`), and everything around it is the same for every adapter and for the tests.
import { toolChoiceFor, withinTokenBudget, type ProviderUsage, type ToolLoopRequest, type ToolLoopResult } from "@/lib/ai/structured-provider";

/** A tool call the model asked for: the tool, its input as the model wrote it and the provider's id of the call. */
export type PendingToolCall = { name: string; argumentsJson: string; callId: string };

/**
 * What a tool loop needs to go on with its next model call. `input` is the provider's own list for the answer so far (the question,
 * the model's reasoning as it came, its calls and their results); it is plain JSON, so it can be stored and read back.
 */
export type ToolTurnState = {
  input: unknown[];
  /** Tool calls so far, also those answered without being run. */
  called: number;
  /** Model calls so far. */
  turns: number;
  usage: ProviderUsage;
  /**
   * The calls of the latest model call that have no result in `input` yet. Only ever set in a state handed to `onCalls` – that is,
   * saved before the tools ran. A turn that starts from such a state runs these calls, with the same ids, instead of asking the
   * model again: a step that was interrupted is finished, never thought up a second time.
   */
  pending?: PendingToolCall[];
};

export type ToolTurnOptions = {
  /** Whether this call may ask for a tool; "none" makes it the answer. */
  toolChoice: "auto" | "none";
  /** The model may ask for several tools in one call (a run's read tools); default one call at a time. */
  parallel?: boolean;
  /**
   * Called when the model has asked for tools and before any of them is run, with the state to save: the model's calls are in
   * `input` and listed in `pending`. A run saves it, so a call is never made by the model twice (lib/agent-runs/engine.ts).
   */
  onCalls?: (state: ToolTurnState) => Promise<void>;
};

/** One model call: the state after it, and the finished answer when the model did not ask for a tool. */
export type ToolTurnStep<T> = { state: ToolTurnState; result: { providerResponseId: string; output: T } | null; calls: number };

export type ToolTurn = <T>(request: ToolLoopRequest<T>, state: ToolTurnState | null, options: ToolTurnOptions) => Promise<ToolTurnStep<T>>;

export const emptyUsage = (): ProviderUsage => ({ inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 });

/** What one model call gave, as the adapter reads it from its provider. */
export type ModelCallResult<T> = {
  providerResponseId: string;
  usage: ProviderUsage;
  /** The tools the model asked for; empty when it answered. */
  calls: PendingToolCall[];
  /** What goes back to the model as it came before the tools' results: its reasoning and its calls. */
  carry: unknown[];
  /** The checked answer; only read when there are no calls. */
  answer: () => T;
  /** Text was handed on (`onText`) during the call. */
  streamed: boolean;
};

/** The adapter's part of a turn: the provider's list for a new answer, one model call, and a tool's result as the provider wants it. */
export type ToolTurnModel = {
  firstInput<T>(request: ToolLoopRequest<T>): unknown[];
  call<T>(request: ToolLoopRequest<T>, input: unknown[], options: ToolTurnOptions): Promise<ModelCallResult<T>>;
  resultItem(callId: string, output: string): unknown;
};

const LIMIT_REACHED = JSON.stringify({ error: "Gränsen för verktygsanrop är nådd." });
const NO_ANSWER = JSON.stringify({ error: "Verktyget gav inget svar." });

/**
 * Runs the calls of one model call and puts their results in `input`. One at a time in the order the model asked – or, when the turn
 * allows it and the caller can (`callTools`), handed over together so the caller may run its read tools side by side. The server
 * decides what a call may do; past `maxToolCalls` a call is answered without being run. Returns the number of calls so far.
 */
async function runCalls<T>(model: ToolTurnModel, request: ToolLoopRequest<T>, input: unknown[], calls: readonly PendingToolCall[], calledBefore: number, parallel: boolean): Promise<number> {
  if (parallel && request.callTools) {
    const outputs = await request.callTools(calls.map((call, index) => ({ ...call, allowed: calledBefore + index + 1 <= request.maxToolCalls })));
    calls.forEach((call, index) => input.push(model.resultItem(call.callId, outputs[index] ?? NO_ANSWER)));
    return calledBefore + calls.length;
  }
  let called = calledBefore;
  for (const call of calls) {
    called += 1;
    input.push(model.resultItem(call.callId, called <= request.maxToolCalls ? await request.callTool(call.name, call.argumentsJson, call.callId) : LIMIT_REACHED));
  }
  return called;
}

/**
 * One turn of a tool loop over an adapter's model call. Nothing is stored at the provider, so every call sends the question, the
 * earlier calls and their results again. The server runs every tool call (`callTool`) – also when the answer streams.
 */
export function makeToolTurn(model: ToolTurnModel): ToolTurn {
  return async function toolTurn<T>(request: ToolLoopRequest<T>, state: ToolTurnState | null, options: ToolTurnOptions): Promise<ToolTurnStep<T>> {
    const input: unknown[] = state ? [...state.input] : model.firstInput(request);
    const usage: ProviderUsage = state ? { ...state.usage } : emptyUsage();
    // A state saved before its tools ran: the calls are finished with the ids they had; the model is not asked again.
    if (state?.pending?.length) {
      const called = await runCalls(model, request, input, state.pending, state.called, options.parallel === true);
      return { state: { input, called, turns: state.turns, usage }, result: null, calls: state.pending.length };
    }
    const turns = (state?.turns ?? 0) + 1;
    const made = await model.call(request, input, options);
    usage.inputTokens += made.usage.inputTokens;
    usage.cachedInputTokens += made.usage.cachedInputTokens;
    usage.outputTokens += made.usage.outputTokens;
    const before = state?.called ?? 0;
    if (!made.calls.length) return { state: { input, called: before, turns, usage }, result: { providerResponseId: made.providerResponseId, output: made.answer() }, calls: 0 };
    // Text streamed in a turn that then called a tool is not the answer: the chat clears it.
    if (made.streamed) request.onTextReset?.();
    // The model's reasoning and its calls go back as they came; nothing else can appear before a tool call.
    input.push(...made.carry);
    if (options.onCalls) await options.onCalls({ input: [...input], called: before, turns, usage: { ...usage }, pending: made.calls.map((call) => ({ ...call })) });
    const called = await runCalls(model, request, input, made.calls, before, options.parallel === true);
    return { state: { input, called, turns, usage }, result: null, calls: made.calls.length };
  };
}

/**
 * The loop in memory, exactly as before the body was taken out: at most `maxToolCalls` calls, the last turn may not call a tool, and
 * the time budget turns the next turn into the answer.
 */
export async function runToolLoop<T>(turn: ToolTurn, request: ToolLoopRequest<T>): Promise<ToolLoopResult<T>> {
  let state: ToolTurnState | null = null;
  const started = Date.now();
  let lastInput = 0;
  for (let count = 1; count <= request.maxToolCalls + 1; count += 1) {
    const before = state?.usage ?? emptyUsage();
    const toolChoice = withinTokenBudget(request.tokenBudget, before, lastInput) ? toolChoiceFor(state?.called ?? 0, request.maxToolCalls, Date.now() - started, request.loopBudgetMs) : "none";
    const step: ToolTurnStep<T> = await turn(request, state, { toolChoice });
    state = step.state;
    lastInput = state.usage.inputTokens - before.inputTokens;
    if (step.result) return { ...step.result, usage: state.usage, turns: count };
  }
  throw new Error("AI-leverantören gav inget slutligt svar inom tillåtet antal steg.");
}
