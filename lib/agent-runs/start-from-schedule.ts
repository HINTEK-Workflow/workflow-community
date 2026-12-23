// The engine's second entrance: a mission's AI step (agenten steg 4, 2026-12-13; docs/agent-design.md avsnitt 5). Agenter's own
// runner (lib/agents/runners.ts) fetches and counts the material with its rules and calls this where it once called its own loop
// (lib/agents/ai-loop.ts). The work is made in the mission's own run – one round, at most ROUND_TOOL_CALLS counted tool calls – out
// of the engine's parts: the run's tool runner (lib/agent-runs/tools.ts: the person's access before every call, the agents' deny
// list, the counted limit and the step's key), one model call at a time (lib/agent-runs/turn.ts) and the assistant's request with a
// run (lib/ai/workflow-assistant.ts). The mission's text is the run's goal; the material goes as data in `run`.
//
// The mission's contract with its owner stands:
// - the model gets only the read tools the owner may use and the write tools the mission names, as far as the company's choices
//   under the AI allow them (lib/agents/ai-sharing.ts);
// - every call runs as the owner – inside the principal the mission's run already has (lib/agents/server.ts asOwner), in Provkör the
//   person's own session – so the routes decide the rights, and names, purchase prices and unshared kinds never leave;
// - a write is NEVER carried out here. In a real run it becomes an AiProposal (kind ACTION, the same shape as the chat's
//   propose_action) tied to the mission's run with the step's key, and waits for the owner's Godkänn on the mission's page
//   (lib/agents/server.ts decideChange, the chat's own path). Not when the owner has Tillåt alltid either: the narrow way
//   (lib/agent-runs/always.ts) is never reached from here – this file saves the proposal itself and never asks it;
// - Provkör saves nothing: a write is only described, and the model's text counts against the week's quota.
// Nobody follows a scheduled run, so ask_person is not given (and refused if asked for); `plan` is.
import "server-only";
import type { z } from "zod";
import { prisma } from "@/lib/db";
import { AliasMap } from "@/lib/ai/alias";
import { getWorkflowAgent } from "@/lib/ai/agent-registry";
import { EMPTY_FIELDS_NOTE } from "@/lib/ai/empty-fields";
import { AI_NAME } from "@/lib/ai/assistant-name";
import { configuredStructuredProvider, euRefusal } from "@/lib/ai/assistant-provider";
import { assistantToolDefinitions, strictToolParameters, TOOL_OUTPUT_MAX_CHARS } from "@/lib/ai/assistant-tools";
import { snapshotBefore } from "@/lib/ai/action-snapshot";
import { companyKeyErrorReason } from "@/lib/ai/company-key-server";
import { quoteAiRun } from "@/lib/ai/cost-policy";
import { aiRunPricing } from "@/lib/ai/credit-settings-server";
import { routeAiModel } from "@/lib/ai/model-catalog";
import { aiProviderStatus } from "@/lib/ai/provider-status";
import { AI_START_FAILED_REASON, aiRequestKey, aiRunNotCreatedReason } from "@/lib/ai/request-key";
import { compensateFailedAiRun, markAiRunStarted, reserveAiRunRetrying, settleAiRun } from "@/lib/ai/run-ledger";
import { getAiSharingPolicy, operatorPausedText, sharesWork, type AiSharingPolicy } from "@/lib/ai/sharing-policy";
import { providerFailureReason, TOOL_LOOP_BUDGET_MS, type ProviderTool, type ProviderUsage, type StructuredProviderAdapter, type ToolLoopRequest } from "@/lib/ai/structured-provider";
import { assistantInputTokenLimit, assistantTaskLimits, estimateAssistantInputTokens } from "@/lib/ai/task-router";
import { FIND_TOOLS_MAX, selectAssistantTools } from "@/lib/ai/tool-selection";
import { assistantStructuredResultSchema, prepareWorkflowAssistantRequest } from "@/lib/ai/workflow-assistant";
import { scheduledMaterial } from "@/lib/agents/ai-sharing";
import { publicInstance } from "@/lib/instance";
import type { Context } from "@/lib/kfid/server";
import { TOOL_CATALOG, type ToolName } from "@/lib/tools/catalog";
import { runTool } from "@/lib/tools/registry";
import { ROUND_TOOL_CALLS } from "./limits";
import { proposalChoice } from "./permissions";
import { readPersonRunPermissions } from "./permissions-server";
import { createMissionTools, NO_PERSON_TEXT, type ChangeToLay, type ScheduledChange } from "./schedule-tools";
import { personHasAccess } from "./store";
import { createRunTools, PLAN_DEFINITION } from "./tools";
import type { ToolTurnState } from "./turn";

type Answer = z.infer<typeof assistantStructuredResultSchema>;

export type { ScheduledChange } from "./schedule-tools";
export type ScheduledOutcome = { used: true; text: string; runId: string; credits: number; changes: ScheduledChange[] } | { used: false; reason: string };
export type ScheduledInput = {
  missionId: string; runKey: string; dryRun: boolean;
  /** The mission's run (AgentRun) the proposals are tied to; a real run has it, Provkör never. */
  agentRunId?: string | null;
  /** The mission's text: the run's goal. */
  instruction: string;
  /** What the rules fetched: sent as data, as the company shares it and with names as placeholders. */
  material: unknown;
  /** The read tools the owner may use and the write tools the mission names. */
  tools: readonly ToolName[];
  focus?: string;
  needs?: "machines";
};

/** The entrance's ways out of the process; the tests give their own (a faked provider). */
export type ScheduleDeps = {
  now: () => Date;
  /** Whether the AI model is switched on for the company at all. */
  modelOn: (organizationId: string) => Promise<boolean>;
  /** Why the company's AI profile, EU choice or weekly quota stops the model right now, or null. */
  euStop: (organizationId: string) => Promise<string | null>;
  pricing: typeof aiRunPricing;
  provider: (organizationId: string) => Promise<Pick<StructuredProviderAdapter, "toolTurn" | "generateStructured">>;
  runTool: typeof runTool;
};
export const defaultScheduleDeps: ScheduleDeps = {
  now: () => new Date(),
  modelOn: async (organizationId) => {
    const provider = await aiProviderStatus(organizationId);
    return provider.enabled && provider.configured && getWorkflowAgent(AGENT_ID)?.lifecycle === "ENABLED";
  },
  euStop: (organizationId) => euRefusal(organizationId),
  pricing: aiRunPricing,
  provider: (organizationId) => configuredStructuredProvider(organizationId),
  runTool,
};
let testDeps: Partial<ScheduleDeps> | null = null;
/** For the database tests, which reach this through a mission's whole run: a faked provider instead of the real one. */
export function setScheduleDepsForTest(deps: Partial<ScheduleDeps> | null) { testDeps = deps; }

const AGENT_ID = "workflow-assistant";
/** The most the mission's text gives the goal. */
const GOAL_MAX = 1_000;
const ANSWER_MAX = 1_500;

/** What a proposal from a mission's run is filed under (the mission, not a conversation). */
export const MISSION_PROPOSAL_RESOURCE = "AGENT_MISSION";

/** A stop that is not the model's or the company's: the run does nothing, and the entrance that asked says why. */
export type MissionStop = { used: false; reason: string };
/**
 * What an entrance built on this one (lib/agent-runs/start-from-event.ts) adds to the material – asked only once the run may go to
 * the model at all (the model on, the company's choices, EU), so nothing is read for a run that is refused – or its own stop.
 */
export type MissionGather<Stop extends MissionStop> = (at: { policy: AiSharingPolicy; deps: ScheduleDeps }) => Promise<{ material: unknown } | Stop>;

export function runScheduledMission(ctx: Context, input: ScheduledInput, given: Partial<ScheduleDeps> = {}): Promise<ScheduledOutcome> {
  return runMissionWork(ctx, input, given);
}

/** The work itself, the same for every entrance built on it. A scheduled run has no `gather`: its material is the input's. */
export async function runMissionWork<Stop extends MissionStop = never>(ctx: Context, input: ScheduledInput, given: Partial<ScheduleDeps> = {}, gather?: MissionGather<Stop>): Promise<ScheduledOutcome | Stop> {
  const deps: ScheduleDeps = { ...defaultScheduleDeps, ...(testDeps ?? {}), ...given };
  const organizationId = ctx.organizationId;
  const person = { organizationId, userId: ctx.user.id };

  // The same refusals, in the same order and words, as before the run moved to the engine.
  if (!(await deps.modelOn(organizationId))) return { used: false, reason: "AI-modellen är inte påslagen ännu." };
  const policy = await getAiSharingPolicy(organizationId);
  if (policy.pausedByOperator) return { used: false, reason: operatorPausedText(publicInstance().operator) };
  if (!policy.enabled || !sharesWork(policy)) return { used: false, reason: `${AI_NAME} är inte påslaget för företaget, eller får inte läsa arbetet.` };
  // Maskinanalys (säkerhetsgranskningen 2026-11-24, G-01): a machine's alarms go to the AI only under the company's own choice.
  if (input.needs === "machines" && !policy.shareMachines) return { used: false, reason: `Maskinanalys är avstängt under ${AI_NAME}, så larmet skickas inte till AI.` };
  const euStop = await deps.euStop(organizationId);
  if (euStop) return { used: false, reason: euStop };

  const gathered = gather ? await gather({ policy, deps }) : { material: input.material };
  if (!("material" in gathered)) return gathered;
  const alias = new AliasMap();
  const material = scheduledMaterial(policy, alias, gathered.material);
  /** The AI log's run of this work, known once it is reserved; a proposal names it. */
  let ledgerRunId: string | null = null;
  const stepRunId = input.dryRun ? null : input.agentRunId ?? null;

  /** A real run's write: saved as a proposal tied to the mission's run by the step's key. The same step twice gives one proposal. */
  async function lay(change: ChangeToLay): Promise<string> {
    const step = { agentRunId: stepRunId!, stepKey: change.stepKey };
    const existing = () => prisma.aiProposal.findFirst({ where: { ...step, organizationId }, select: { id: true } });
    const there = await existing();
    if (there) return there.id;
    try {
      const made = await prisma.aiProposal.create({
        data: { organizationId, createdById: ctx.user.id, conversationId: null, runId: ledgerRunId, moduleId: "workflow", kind: "ACTION", resourceType: MISSION_PROPOSAL_RESOURCE, resourceId: input.missionId,
          payload: { tool: change.tool, input: change.input, title: change.title, lines: change.lines, removes: change.removes } as never, ...step },
        select: { id: true },
      });
      return made.id;
    } catch (error) {
      // Laid at the same moment by another attempt at the step: the proposal that is there is the answer.
      const raced = (error as { code?: unknown }).code === "P2002" ? await existing() : null;
      if (!raced) throw error;
      return raced.id;
    }
  }

  // The mission's contract (lib/agent-runs/schedule-tools.ts): its tools as the company's choices allow them, reads as the owner,
  // a write never run.
  const mission = createMissionTools({
    policy, alias, tools: input.tools, dryRun: input.dryRun,
    run: (name, args) => deps.runTool(name, args),
    blocked: async (tool) => proposalChoice(await readPersonRunPermissions(person), "ACTION", { tool }) === "block",
    before: (tool, data) => snapshotBefore(tool, data),
    ...(stepRunId ? { lay } : {}),
  });
  const { allowed, changes } = mission;
  const reads = allowed.filter((name) => TOOL_CATALOG[name].effect === "read");
  const writes = allowed.filter((name) => TOOL_CATALOG[name].effect !== "read");
  const assistantDefinitions = new Map(assistantToolDefinitions(policy).map((tool) => [tool.name, tool] as const));
  const definitionOf = (name: ToolName): ProviderTool => assistantDefinitions.get(name) ?? { name, description: TOOL_CATALOG[name].effect === "read" ? TOOL_CATALOG[name].description : `${TOOL_CATALOG[name].description} ${EMPTY_FIELDS_NOTE}`, parameters: strictToolParameters(name) };
  // Which of the read tools go with the goal is chosen as the chat chooses for a question; the rest are one find_tools call away
  // (before 2026-12-13 the list was cut at 24 without a word, which could leave the mission's own write tools out). The write tools
  // the mission names always go.
  const goal = input.instruction.slice(0, GOAL_MAX);
  const selection = reads.length ? selectAssistantTools({ read: reads.map(definitionOf), proposals: [], question: goal }) : null;
  const sent: ProviderTool[] = allowed.length ? [...(selection?.definitions ?? []), ...writes.map(definitionOf)] : [];
  const deferred = selection?.deferred ?? [];
  const definitions = sent.length ? [...sent, PLAN_DEFINITION] : [];
  const taskKind = allowed.length ? "WORKFLOW_SEARCH" as const : "WRITING" as const;
  const route = routeAiModel(taskKind);
  const limits = assistantTaskLimits(taskKind);
  const toolLimit = allowed.length ? ROUND_TOOL_CALLS : 0;
  // One model call per tool call and one for the answer, as before.
  const modelCalls = toolLimit + 1;

  const tools = createRunTools({
    // The step's key: the mission's run and the tool call's id. Provkör has no run and lays nothing.
    runId: stepRunId ?? `preview:${input.runKey}`.slice(0, 100), person, policy, alias, plan: null, toolCallLimit: toolLimit,
    run: (name, args) => deps.runTool(name, args),
    access: () => personHasAccess(person),
    deferred, own: mission.own, noPerson: NO_PERSON_TEXT,
    // Already the owner: the mission's own principal in a real run, the person's own session in Provkör.
    runAs: (work) => work(),
  });

  const prepared = prepareWorkflowAssistantRequest({
    model: route.model, reasoningEffort: route.reasoningEffort, maxOutputTokens: limits.maxOutputTokens, organizationId, actorId: ctx.user.id,
    history: [], sources: [], alias, now: deps.now(),
    run: { goal, scheduled: true, run: {
      underlag: material, ...(input.focus ? { inriktning: input.focus } : {}),
      plan: [], done: [], decisions: [], left: { toolCalls: toolLimit, toolCallsThisRound: toolLimit },
    } },
    ...(definitions.length ? { tools: { definitions, maxToolCalls: toolLimit, shownCalls: toolLimit, callTool: tools.callTool, citations: tools.citations, moreTools: tools.moreTools, proposalsAllowed: false } } : {}),
  });
  // What every model call sends: the instructions, the input and the tools – and the largest tools find_tools may load.
  const estimated = estimateAssistantInputTokens([prepared.instructions, prepared.input, definitions.length ? JSON.stringify(definitions) : "",
    deferred.length ? JSON.stringify([...deferred].sort((a, b) => JSON.stringify(b).length - JSON.stringify(a).length).slice(0, FIND_TOOLS_MAX)) : ""].join("\n"));
  const inputTokenLimit = assistantInputTokenLimit({ estimatedTokens: estimated, minimumInputTokens: limits.minimumInputTokens, maxOutputTokensPerTurn: limits.maxOutputTokens, turns: modelCalls, toolOutputTokens: toolLimit * Math.ceil(TOOL_OUTPUT_MAX_CHARS / 3) });
  const maxOutputTokens = limits.maxOutputTokens * modelCalls;

  let pricing;
  // Provkör is within the week's quota; a mission's real run uses credits (2026-11-21).
  try { pricing = await deps.pricing(taskKind, organizationId, input.dryRun ? undefined : "credits"); } catch (error) { return { used: false, reason: error instanceof Error ? error.message : "AI-modellen kan inte användas just nu." }; }
  let reserved;
  try {
    const quote = quoteAiRun({ taskKind, policy: pricing.policy, inputTokenLimit, maxOutputTokens, usdSekRateMicros: pricing.fx.usdSekRateMicros, minimumCredits: pricing.minimumCredits, free: pricing.free, creditValueOre: pricing.creditValueOre });
    const wallet = await prisma.creditWallet.findUnique({ where: { organizationId }, select: { balance: true } });
    if (!pricing.free && (wallet?.balance ?? 0) < quote.reservedCredits) return { used: false, reason: `för få AI-krediter (minst ${quote.reservedCredits} krävs)` };
    // The run key has "@" and "." (lib/agents/model.ts), which the AI log refuses: it is hashed.
    const requestKey = input.dryRun ? aiRequestKey("agent-preview", `${input.runKey}:${Date.now()}`) : aiRequestKey("agent-loop", input.runKey);
    reserved = await reserveAiRunRetrying({
      organizationId, subject: { type: "AGENT_MISSION", id: input.missionId }, actorId: ctx.user.id, agentId: AGENT_ID, taskKind, policy: pricing.policy, requestKey,
      surface: input.dryRun ? "agent-preview" : "agent-run", minimumCredits: pricing.minimumCredits, free: pricing.free, creditValueOre: pricing.creditValueOre, estimatedInputTokens: estimated, inputTokenLimit, maxOutputTokens,
      usdSekRateMicros: pricing.fx.usdSekRateMicros, fxSource: pricing.fx.source, fxEffectiveDate: pricing.fx.effectiveDate,
    });
  } catch (error) {
    console.error("Agent AI reservation refused", error instanceof Error ? error.message.slice(0, 200) : "unknown");
    return { used: false, reason: AI_START_FAILED_REASON };
  }
  if (!reserved.created) return { used: false, reason: aiRunNotCreatedReason(reserved.run.status) };
  const ledger = { organizationId, runId: reserved.run.id, actorId: ctx.user.id };
  try { await markAiRunStarted(organizationId, reserved.run.id, ctx.user.id); }
  catch {
    await compensateFailedAiRun({ ...ledger, failureCode: "START_FAILED" }).catch(() => undefined);
    return { used: false, reason: AI_START_FAILED_REASON };
  }
  ledgerRunId = reserved.run.id;

  /**
   * The work failed after it laid proposals: the run then shows no rows for them, so they are withdrawn (no longer current) instead
   * of waiting where nobody sees them. Only what still waits; nothing was carried out.
   */
  const withdraw = async () => {
    const ids = changes.flatMap((change) => (change.proposalId ? [change.proposalId] : []));
    if (ids.length) await prisma.aiProposal.updateMany({ where: { id: { in: ids }, organizationId, status: "PENDING" }, data: { status: "EXPIRED" } }).catch(() => undefined);
  };

  let answer: { providerResponseId: string; output: Answer };
  let usage: ProviderUsage;
  try {
    const { tools: _tools, onAnswerText: _text, onAnswerReset: _reset, ...plain } = prepared;
    void _tools; void _text; void _reset;
    const base = { ...plain, schema: assistantStructuredResultSchema, schemaName: "hintek_workflow_assistant" };
    const provider = await deps.provider(organizationId);
    if (!definitions.length) {
      // Nothing to fetch with: one plain call.
      const result = await provider.generateStructured<Answer>(base);
      answer = { providerResponseId: result.providerResponseId, output: result.output };
      usage = result.usage;
    } else {
      const request: ToolLoopRequest<Answer> = {
        ...base, tools: definitions,
        // The limit is the run runner's own, which does not count the plan or find_tools.
        maxToolCalls: 1_000, callTool: tools.callTool, moreTools: tools.moreTools,
      };
      const started = Date.now();
      let turn: ToolTurnState | null = null;
      let found: { providerResponseId: string; output: Answer } | null = null;
      let lastInput = 0;
      while (!found) {
        const used: ProviderUsage = turn?.usage ?? { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
        // What one more model call may take: about the latest call's input, a tool's result and what the model writes.
        const nextInput = lastInput + Math.ceil(TOOL_OUTPUT_MAX_CHARS / 3) + limits.maxOutputTokens;
        const budgetLow = used.outputTokens + 2 * limits.maxOutputTokens > maxOutputTokens || (lastInput > 0 && used.inputTokens + 2 * nextInput > inputTokenLimit);
        // The last call is always the answer, and so is the next one when the calls, the time or the budget are used up – or the
        // owner has lost the access (then no tool runs any more).
        const mayCall = tools.counted() < toolLimit && (turn?.turns ?? 0) < modelCalls - 1 && Date.now() - started < TOOL_LOOP_BUDGET_MS && !budgetLow && !tools.lostAccess();
        const step: Awaited<ReturnType<typeof provider.toolTurn<Answer>>> = await provider.toolTurn<Answer>(request, turn, { toolChoice: mayCall ? "auto" : "none" });
        lastInput = Math.max(0, step.state.usage.inputTokens - used.inputTokens) || lastInput;
        turn = step.state;
        if (step.result) found = step.result;
        else if (!mayCall) throw new Error("AI-leverantören gav inget slutligt svar inom tillåtet antal steg.");
      }
      answer = found;
      usage = turn?.usage ?? { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
    }
  } catch (error) {
    await withdraw();
    await compensateFailedAiRun({ ...ledger, failureCode: "PROVIDER_FAILED" });
    return { used: false, reason: companyKeyErrorReason(error) ?? providerFailureReason(error) ?? "AI-leverantören kunde inte slutföra svaret. Reservationen är återförd." };
  }
  try {
    const settled = await settleAiRun({ ...ledger, providerResponseId: answer.providerResponseId, usage });
    // The owner reads the real names again; the provider only ever saw the placeholders.
    return { used: true, text: alias.restore(answer.output.answer).slice(0, ANSWER_MAX), runId: reserved.run.id, credits: settled.run.chargedCredits ?? 0, changes };
  } catch {
    await withdraw();
    await compensateFailedAiRun({ ...ledger, failureCode: "SETTLEMENT_FAILED" });
    return { used: false, reason: "AI-svaret kunde inte slutregleras. Reservationen är återförd." };
  }
}
