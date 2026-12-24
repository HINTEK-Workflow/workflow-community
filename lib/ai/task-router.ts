import type { AiTaskKind } from "@/lib/ai/model-catalog";

// (?<![a-zåäö]) instead of \b: a JavaScript word boundary does not see "ä" as a letter, so "ändra" never matched (tests/ai-swedish-word-edges.test.ts).
const PROPOSAL_PATTERN = /(?<![a-zåäö])(skapa|lägg till|fyll i|uppdatera|ändra|rätta|skriv in|registrera)(?![a-zåäö])/i;
const DOCUMENT_PATTERN = /\b(dokument|pdf|bilaga|avtal|villkor|rapport|fil)\b/i;
const SEARCH_PATTERN = /\b(sök|hitta|visa|vilka|vilken|var finns|leta|mätvärde|isolationsvärde|riso)\b/i;

export function classifyAssistantTask(content: string): AiTaskKind {
  const normalized = content.trim();
  if (PROPOSAL_PATTERN.test(normalized)) return "WORKFLOW_PROPOSAL";
  if (SEARCH_PATTERN.test(normalized)) return "WORKFLOW_SEARCH";
  if (DOCUMENT_PATTERN.test(normalized)) return "DOCUMENT_ANALYSIS";
  return "SIMPLE_CHAT";
}

/**
 * Which route (model and effort, lib/ai/model-catalog.ts) a chat answer takes (#62 etapp 4, 2026-12-09). The person never
 * picks a model; the server does, from the question:
 * - a question the rules classify as a proposal ("skapa", "lägg till", "fyll i" …), when the answer may actually propose, takes the
 *   proposal route (the stronger model: it builds a change from several tool answers);
 * - everything else with tools or sources is a search answer, and a plain question without them a simple chat (both the small model);
 * - a document question is a search answer too: the chat reads documents' names, never their contents;
 * - since #69 (beslut 2026-12-11) an answer that is likely to build a multi-step card takes the proposal route (the larger model) –
 *   the only chat answer that does; its run is logged with that task kind and the surface "chat-card", so the cost can be measured;
 * - a tip, a summary, a photo and the form mode keep their fixed routes (`fixed`; a photo needs the level whose model reads images).
 */
export function chatTaskKind(input: { question: string; hasTools: boolean; hasSources: boolean; proposalsOffered: boolean; fixed?: boolean;
  /** Flerstegskortet (#69, beslut 2026-12-11): the answer is likely to build a multi-step card (lib/ai/chat-card.ts multiStepLikely). */
  multiStep?: boolean }): AiTaskKind {
  const search: AiTaskKind = input.hasTools || input.hasSources ? "WORKFLOW_SEARCH" : "SIMPLE_CHAT";
  if (input.fixed) return search;
  // The larger model only when a multi-step card is built (beslut 2026-12-11): several reads and linked steps in one proposal.
  if (input.multiStep && input.hasTools && input.proposalsOffered) return "WORKFLOW_PROPOSAL";
  // Förslag stay on the chat's own model (2026-12-09, #62: lower cost; the stronger one costs about ten times more per answer).
  return search;
}

/**
 * The most a run may read and write per turn. The output limit also holds the model's reasoning (a reasoning model such as the
 * gpt-5.x family counts its reasoning tokens as output), so it is set well above the answer's own length (2026-12-08, before the first
 * real runs on Azure: 1 000–3 000 could end in an incomplete answer without JSON). Only what is used is charged; the limit is the
 * reservation. The assistant's turns times WORKFLOW_SEARCH stay within its agent's 20 000 (an agent's AI step has up to nine turns).
 */
export function assistantTaskLimits(taskKind: AiTaskKind) {
  return {
    SIMPLE_CHAT: { minimumInputTokens: 2_000, maxOutputTokens: 2_500 },
    WORKFLOW_SEARCH: { minimumInputTokens: 3_000, maxOutputTokens: 2_200 },
    DOCUMENT_ANALYSIS: { minimumInputTokens: 12_000, maxOutputTokens: 8_000 },
    WORKFLOW_PROPOSAL: { minimumInputTokens: 8_000, maxOutputTokens: 4_000 },
    KFID_CONTROL_REVIEW: { minimumInputTokens: 4_000, maxOutputTokens: 6_000 },
    WRITING: { minimumInputTokens: 2_000, maxOutputTokens: 3_000 },
    // A run's round (lib/agent-runs): the engine lowers the turn's output to what its model calls together may use.
    AGENT_RUN: { minimumInputTokens: 8_000, maxOutputTokens: 4_000 },
  }[taskKind];
}

/**
 * The output per turn within the agent's own ceiling for a whole answer (#69, 2026-12-11): the proposal route's 4 000 per turn times a
 * card's turns (five calls, find_tools and the answer) would pass the assistant's 20 000 and the reservation would be refused, so the
 * turn's limit is lowered to what fits. The other routes already fit and are unchanged.
 */
export function outputPerTurnWithin(maxOutputTokensPerTurn: number, turns: number, agentMaxOutputTokens: number) {
  return Math.max(1, Math.min(maxOutputTokensPerTurn, Math.floor(agentMaxOutputTokens / Math.max(1, turns))));
}

/**
 * The input a chat answer reserves for (2026-12-08). Every turn sends the instructions and the question again (`estimatedTokens`, with
 * the instructions counted), the tools' results so far, and – without stored state at the provider – the reasoning and calls the model
 * made in the earlier turns. Twice the estimate is the margin for the estimate itself. Never more than the AI log's 200 000.
 */
export function assistantInputTokenLimit(input: { estimatedTokens: number; minimumInputTokens: number; maxOutputTokensPerTurn: number; turns: number; toolOutputTokens: number }) {
  const carried = input.turns > 1 ? input.toolOutputTokens + (input.turns - 1) * input.maxOutputTokensPerTurn : 0;
  return Math.min(200_000, input.turns * (Math.max(input.minimumInputTokens, input.estimatedTokens * 2) + carried));
}

export function estimateAssistantInputTokens(content: string) {
  return Math.max(1, Math.ceil(Buffer.byteLength(content, "utf8") / 3));
}
