import type { RulePlan } from "@/lib/ai/assistant-rules";

/**
 * Följdmeddelanden når AI:n (#69, beslut 2026-12-11). The rules read only the latest message, so "ja, gör det", "fortsätt",
 * "var 6:e månad" or "och hydraulmotorn?" after an AI answer became a word search ("Sökresultat för …") or "Varsågod!". While a
 * conversation is going – the latest answer was written by the AI model, or a proposal waits for Godkänn – such a message goes to
 * the model, which has the conversation. What the person asks the rules for in plain words stays with the rules: an explicit search
 * ("sök …", "hitta …", "visa …", a quoted name), the person's own lists, help, a greeting, today's date and a real thanks. Pure.
 */
export type ConversationState = {
  /** The latest answer in the conversation was written by the AI model (not by the rules). */
  aiAnswered: boolean;
  /** That answer ends with a question or an offer ("Vill du att jag …?"). */
  lastAnswerAsks: boolean;
  /** A proposal in the conversation waits for Godkänn or Avvisa. */
  pendingProposal: boolean;
};

export const NO_CONVERSATION: ConversationState = { aiAnswered: false, lastAnswerAsks: false, pendingProposal: false };

/** An answer's own "Förslag: …" line (follow-up questions for the person) is not a question to the person. */
const SUGGESTIONS = /\n?[ \t]*Förslag:[^\n]*\s*$/;

/**
 * The state of the conversation before the new message. `earlier`: the messages before it, newest first. `rulesModel`: what an
 * answer by the rules has as its model.
 */
export function conversationState(earlier: readonly { role: string; model?: string | null; content: string }[], rulesModel: string, pendingProposals: number): ConversationState {
  const last = earlier.find((item) => item.role === "ASSISTANT");
  const aiAnswered = Boolean(last && last.model && last.model !== rulesModel);
  const end = (last?.content ?? "").replace(SUGGESTIONS, "").trim().slice(-300);
  return { aiAnswered, lastAnswerAsks: aiAnswered && /\?\s*$|\b(vill du|ska jag|säg till|svara)\b/i.test(end), pendingProposal: pendingProposals > 0 };
}

const normalize = (text: string) => text.toLowerCase().normalize("NFC").replace(/[?!.]+$/g, "").replace(/[,;:]+/g, " ").replace(/\s+/g, " ").trim();

/** The person asks the rules for a search in plain words, or names something in quotes. */
export function isExplicitSearch(question: string) {
  return /^(sök|sök efter|hitta|leta efter|leta|var finns|visa|öppna)\s+\S/.test(normalize(question)) || /["”“].{2,80}["”“]/.test(question);
}

/**
 * A message that continues what was just said: an answer (ja, nej, okej, gör det, fortsätt), a correction or an addition (och …,
 * men …, i stället …, samma …), or a new value for what is being set up ("var 6:e månad", "varje vecka", "12 månader").
 * (?=\s|$) instead of \b: a JavaScript word boundary does not see å, ä and ö as letters.
 */
const CONTINUES = /^(ja|japp|jajamän|jo|jodå|nej|nä|nix|okej|ok|gör det|gör så|kör|kör på|fortsätt|gärna|absolut|precis|visst|stämmer|rätt|fel|inte|och|men|eller|även|också|samma|i stället|istället|hellre|den|det|de|dem|denna|detta|dessa|var \d|var(t)? (annan|annat|tredje|fjärde|femte|sjätte|sjunde|åttonde|nionde|tionde|tolfte)|varje|varannan|vartannat|\d+ ?(dag|dagar|vecka|veckor|månad|månader|år|timmar|drifttimmar))(?=\s|$)/;
/** Words of agreement the rules read as a thanks ("ok", "bra", "perfekt"): after a question they are the answer to it. */
const AGREES = /^(ok|okej|bra|perfekt|toppen)( tack)?$/;

/**
 * Whether a message the rules would answer themselves goes to the AI model instead, because it continues the conversation.
 * `plan` is the rules' own plan for the message (planAnswer).
 */
export function followUpToAi(question: string, plan: RulePlan, state: ConversationState): boolean {
  if (plan.kind === "ai") return false;
  if (!state.aiAnswered && !state.pendingProposal) return false;
  // What the rules always answer themselves, also in the middle of a conversation.
  if (plan.kind === "help" || plan.kind === "greeting" || plan.kind === "today" || plan.kind === "outside") return false;
  if (isExplicitSearch(question)) return false;
  const t = normalize(question);
  if (plan.kind === "thanks") return AGREES.test(t) && (state.lastAnswerAsks || state.pendingProposal);
  if (CONTINUES.test(t)) return true;
  // The rules' last resort for a short message without a question word: a word search. In a conversation it is a follow-up.
  return plan.kind === "lookup" && plan.prefer === "any" && plan.heading.startsWith("Sökresultat för");
}
