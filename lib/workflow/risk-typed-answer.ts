import { riskAnswerValid, type RiskAnswerValue, type RiskQuestion } from "@/lib/workflow/risk-questions";

/**
 * Tal and Kort text in the risk step (Riskfrågor 2026-11-30; Spara-regeln, 2026-12-02): what a typed answer is stored as, how a
 * stored answer is shown, and whether the field keeps what is written when the stored answer comes back (the app keeps the typed
 * answer as a draft while it is written, so "12," must stay in the field while 12 is stored).
 */
const numberOf = (text: string) => { const trimmed = text.trim().replace(/\s/g, "").replace(",", "."); return trimmed === "" ? null : Number(trimmed); };

/** A typed answer as it is stored, or `invalid` for a number that cannot be read (it is then not stored). */
export function typedAnswer(question: RiskQuestion, text: string): { value: RiskAnswerValue | null; invalid: boolean } {
  const parsed = question.type === "number" ? numberOf(text) : text.trim() || null;
  if (question.type === "number" && parsed !== null && !Number.isFinite(parsed as number)) return { value: null, invalid: true };
  return { value: parsed === null ? null : question.type === "number" ? parsed as number : String(parsed).slice(0, 300), invalid: false };
}

/** A stored answer as the field shows it ("12,5"), or "" without one. */
export function answerText(question: RiskQuestion, value: unknown): string {
  return riskAnswerValid(question, value) ? question.type === "number" ? String(value).replace(".", ",") : String(value) : "";
}

/** The field keeps what is written when the stored answer is the one it would store itself. */
export function draftMatches(question: RiskQuestion, draft: string, shown: string): boolean {
  return answerText(question, typedAnswer(question, draft).value) === shown;
}
