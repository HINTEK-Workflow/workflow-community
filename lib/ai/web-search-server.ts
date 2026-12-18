import "server-only";
import type OpenAI from "openai";
import type { Responses } from "openai/resources/responses/responses";
import { publicInstance } from "@/lib/instance";
import { AI_PROFILE_NAME, azureErrorMessage, azureProblem, deploymentsFor, type AiProfileId } from "@/lib/ai/azure-settings";
import { azureSettings, webSearchChecks, saveWebSearchCheck } from "@/lib/ai/azure-settings-server";
import { azureClient } from "@/lib/ai/azure-provider";
import { checkAiBudgetSoon, reportAzureRefusal } from "@/lib/ai/ai-alarms-run";
import { parseCompanyKey } from "@/lib/ai/company-key";
import { aiRunPricing } from "@/lib/ai/credit-settings-server";
import { providerChoiceFor } from "@/lib/ai/provider-choice-server";
import { aiRequestKey } from "@/lib/ai/request-key";
import { compensateFailedAiRun, markAiRunStarted, reserveAiRun, settleAiRun, type AiRunSubject } from "@/lib/ai/run-ledger";
import { getAiSharingPolicy, type AiSharingPolicy } from "@/lib/ai/sharing-policy";
import { readWebSearch, WEB_SEARCH_CALL_INSTRUCTION, WEB_SEARCH_FEE_MAX_REQUESTS, WEB_SEARCH_FEE_USD_MICROS, webSearchProblem, webSearchStatus, type WebSearchState, type WebSearchStatus } from "@/lib/ai/web-search";
import type { WorkflowSearchResult } from "@/lib/ai/workflow-search";
import { AI_NAME } from "@/lib/ai/assistant-name";

/**
 * Webbsökning (#69, beslut 2026-12-12): one small call of its own with Microsoft's search tool, on the company's own AI profile. It gets
 * the search words and nothing else – no conversation, no file, no name – and gives back a short summary and the pages. It is a run of
 * its own in the AI log (surface "web-search") with Microsoft's fee per search added, so it counts in the company's week.
 */
const LEVEL = "gpt-5.6-luna";
// What the pages held is billed as input; the words themselves are a few.
const INPUT_LIMIT = 120_000;
const OUTPUT_LIMIT = 2_500;

async function stateFor(organizationId: string, policy: AiSharingPolicy): Promise<WebSearchState> {
  const [{ choice }, checks] = await Promise.all([providerChoiceFor(organizationId), webSearchChecks()]);
  return {
    aiOn: policy.enabled && policy.shareChatContent, requireEu: policy.requireEu, ownKey: parseCompanyKey(policy.ownKey).on,
    profile: choice.use === "azure" ? choice.profile : null, checks, operator: publicInstance().operator,
  };
}
export async function webSearchStatusFor(organizationId: string, policy?: AiSharingPolicy): Promise<WebSearchStatus> {
  const current = policy ?? await getAiSharingPolicy(organizationId);
  return webSearchStatus(current.webSearch, await stateFor(organizationId, current));
}
/** Why the company cannot switch web search on as `policy` stands, or null. */
export const webSearchRefusal = async (organizationId: string, policy: AiSharingPolicy) => webSearchProblem(await stateFor(organizationId, policy));

export type WebSearchClient = { responses: { create(params: Responses.ResponseCreateParamsNonStreaming, options?: { signal?: AbortSignal }): Promise<unknown> } };
export type WebSearchResult = { summary: string; sources: WorkflowSearchResult[] };

async function search(input: {
  organizationId: string; actorId: string; subject: AiRunSubject; agentId: string; requestKey: string; query: string; profile: AiProfileId; free?: boolean; signal?: AbortSignal;
}, client?: WebSearchClient): Promise<WebSearchResult> {
  const settings = await azureSettings();
  const deployment = (deploymentsFor(settings, input.profile)[LEVEL] ?? "").trim();
  const pricing = await aiRunPricing("WORKFLOW_SEARCH", input.free ? undefined : input.organizationId);
  const reserved = await reserveAiRun({
    organizationId: input.organizationId, subject: input.subject, actorId: input.actorId, agentId: input.agentId, taskKind: "WORKFLOW_SEARCH", policy: pricing.policy,
    requestKey: input.requestKey, surface: "web-search", free: input.free || pricing.free, minimumCredits: pricing.minimumCredits, creditValueOre: pricing.creditValueOre,
    estimatedInputTokens: 1_000, inputTokenLimit: INPUT_LIMIT, maxOutputTokens: OUTPUT_LIMIT, toolCostUsdMicros: WEB_SEARCH_FEE_USD_MICROS * WEB_SEARCH_FEE_MAX_REQUESTS,
    usdSekRateMicros: pricing.fx.usdSekRateMicros, fxSource: pricing.fx.source, fxEffectiveDate: pricing.fx.effectiveDate,
  });
  if (!reserved.created) throw new Error("Sökningen är redan gjord.");
  const run = { organizationId: input.organizationId, runId: reserved.run.id, actorId: input.actorId };
  await markAiRunStarted(run.organizationId, run.runId, run.actorId);
  try {
    const response = await (client ?? await azureClient(input.profile) as unknown as WebSearchClient).responses.create({
      model: deployment, reasoning: { effort: "low" }, instructions: WEB_SEARCH_CALL_INSTRUCTION, input: input.query, max_output_tokens: OUTPUT_LIMIT, store: false,
      tools: [{ type: "web_search", user_location: { type: "approximate", country: "SE" } }], include: ["web_search_call.action.sources"],
    }, input.signal ? { signal: input.signal } : undefined);
    const found = readWebSearch(response);
    const usage = (response as { id?: string; usage?: OpenAI.Responses.ResponseUsage }).usage;
    const inputTokens = Math.min(INPUT_LIMIT, usage?.input_tokens ?? 0);
    await settleAiRun({
      ...run, providerResponseId: (response as { id?: string }).id || `web-search-${run.runId}`,
      // Never more than was reserved: a page that was longer than that must not turn a finished answer into an error.
      usage: { inputTokens, cachedInputTokens: Math.min(inputTokens, usage?.input_tokens_details?.cached_tokens ?? 0), outputTokens: Math.min(OUTPUT_LIMIT, usage?.output_tokens ?? 0) },
      toolCostUsdMicros: WEB_SEARCH_FEE_USD_MICROS * Math.min(WEB_SEARCH_FEE_MAX_REQUESTS, found.requests),
    });
    checkAiBudgetSoon();
    return { summary: found.summary, sources: found.sources };
  } catch (error) {
    await compensateFailedAiRun({ ...run, failureCode: "WEB_SEARCH_FAILED" }).catch(() => undefined);
    if (!input.signal?.aborted) void reportAzureRefusal(error, deployment);
    throw error;
  }
}

/** A search for an answer in the chat: the caller has checked webSearchStatusFor and cleaned the words (webSearchQuery). */
export async function searchWebForChat(input: { organizationId: string; actorId: string; conversationId: string; messageId: string; turn: number; query: string; signal?: AbortSignal }, client?: WebSearchClient): Promise<WebSearchResult> {
  const { choice } = await providerChoiceFor(input.organizationId);
  if (choice.use !== "azure") throw new Error(`Webbsökning kräver ${AI_NAME} på Azure.`);
  return search({
    organizationId: input.organizationId, actorId: input.actorId, subject: { type: "WORKFLOW_ASSISTANT", id: input.conversationId }, agentId: "workflow-assistant",
    requestKey: aiRequestKey("web-search", `${input.messageId}:${input.turn}`), query: input.query, profile: choice.profile, signal: input.signal,
  }, client);
}

const CHECK_QUERY = "Vad är Sveriges huvudstad? Ange en källa.";
/**
 * Kontrollera webbsökning (the superadmin): one real search with an invented question on the profile's saved deployment. Only when it
 * gives a text and at least one page can a company on that profile switch web search on; a later failed check takes it away again.
 */
export async function checkWebSearch(input: { organizationId: string; actorId: string; profile: AiProfileId }, client?: WebSearchClient): Promise<{ ok: boolean; message: string }> {
  const name = AI_PROFILE_NAME[input.profile];
  const settings = await azureSettings();
  const problem = azureProblem(settings, input.profile);
  let result: { ok: boolean; message: string };
  if (problem) result = { ok: false, message: `Profilen ${name} är inte klar: ${problem}` };
  else try {
    const found = await search({
      organizationId: input.organizationId, actorId: input.actorId, subject: { type: "ORGANIZATION_DAY", id: `web-search-check:${Date.now()}` }, agentId: "workflow-writer",
      requestKey: aiRequestKey("web-check", `${input.profile}:${Date.now()}`), query: CHECK_QUERY, profile: input.profile, free: true,
    }, client);
    result = found.summary && found.sources.length
      ? { ok: true, message: `Webbsökning fungerar för profilen ${name}. Företagens admin kan nu slå på den.` }
      : { ok: false, message: "Azure svarade, men utan text eller källor. Försök igen." };
  } catch (error) {
    result = { ok: false, message: azureErrorMessage(error, deploymentsFor(settings, input.profile)[LEVEL] ?? "") };
  }
  await saveWebSearchCheck(input.profile, { ...result, at: new Date().toISOString() });
  return result;
}
