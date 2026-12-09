import type { AiTaskKind } from "@/lib/ai/model-catalog";

const PROPOSAL_PATTERN = /\b(skapa|lägg till|fyll i|uppdatera|ändra|rätta|skriv in|registrera)\b/i;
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
  }[taskKind];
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
