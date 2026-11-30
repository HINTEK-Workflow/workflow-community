import { RISK_QUESTIONS, type RiskCheck } from "./risk-step";
import { riskAnswerValid, type RiskQuestion } from "./risk-questions";

/**
 * En fråga per skärm (UX-granskningen avsnitt 6, punkt 7): which of the simplified risk step's questions the app shows.
 * An index of questions.length is the summary (every answer listed, with Bekräfta). The questions are the ones asked in this
 * step (Riskfrågor, 2026-11-30); the fixed five when none are given. Pure, so it is tested on its own.
 */
type Answers = RiskCheck["answers"];
type Questions = readonly RiskQuestion[];
const answered = (question: RiskQuestion, answers: Answers) => riskAnswerValid(question, answers[question.id]);

/** The first question without an answer, or the summary when all are answered (where the screen opens). */
export function firstUnanswered(answers: Answers, questions: Questions = RISK_QUESTIONS): number {
  const index = questions.findIndex((question) => !answered(question, answers));
  return index < 0 ? questions.length : index;
}

/** After an answer on question `index`: the next unanswered one after it, then any before it, else the summary. */
export function nextQuestionIndex(answers: Answers, index: number, questions: Questions = RISK_QUESTIONS): number {
  const after = questions.findIndex((question, at) => at > index && !answered(question, answers));
  return after >= 0 ? after : firstUnanswered(answers, questions);
}

/**
 * Svar 1 (2026-10-24): in the app "Gör utökad riskbedömning" is offered on the summary only, never under each
 * question. The rule is unchanged – an answer that shows a risk still requires the extended assessment, which the summary shows.
 */
export function showsExtendedChoice(index: number, total: number = RISK_QUESTIONS.length): boolean {
  return index >= total;
}
