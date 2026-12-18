// The assistant's name, in one place (2026-12-13). Every text a person or the model reads takes the name from here: the
// operator's own name when the extension gives one, otherwise the neutral name. Safe on both the server and in the browser.
import { ASSISTANT_NAME } from "@ee/present";

/** The name used before the operator's own name (2026-12-13); stored answers and older texts still carry it. */
export const NEUTRAL_AI_NAME = "Workflow AI";

/** The assistant's name as it is written in texts, prompts and labels. */
export const AI_NAME: string = ASSISTANT_NAME ?? NEUTRAL_AI_NAME;

/** Every name the assistant has had: what an older stored text may start with. */
export const AI_NAMES: readonly string[] = [...new Set([AI_NAME, NEUTRAL_AI_NAME, `Workflow${" "}AI`])];

/**
 * What every AI chat in the app says before the first question (produktansvar 2027, #83 A2, 2026-12-17): the answers
 * can be wrong, and a safety decision is a competent person's. The visitors' chat on the start page says it in its greeting.
 */
export const AI_ANSWER_NOTE = "AI kan svara fel. Kontrollera alltid mot gällande standard. Säkerhetsbeslut fattas av en behörig person.";
