// Följdmeddelanden når AI:n (#69, beslut 2026-12-11, steg 1): the routing table of follow-ups, and the spelling correction that
// turned "under" into "kunder". Pure rules; no model calls, no database.
import assert from "node:assert/strict";
import { test } from "node:test";
import { correctTypos, planAnswer } from "../lib/ai/assistant-rules";
import { conversationState, followUpToAi, isExplicitSearch, NO_CONVERSATION, type ConversationState } from "../lib/ai/follow-up";

const RULES = "Workflow – direkt svar";
const going: ConversationState = { aiAnswered: true, lastAnswerAsks: true, pendingProposal: false };
const waiting: ConversationState = { aiAnswered: false, lastAnswerAsks: false, pendingProposal: true };
const toAi = (question: string, state: ConversationState) => followUpToAi(question, planAnswer(question), state);

test("the state of a conversation: who answered last, whether it asked, whether a proposal waits", () => {
  assert.deepEqual(conversationState([], RULES, 0), NO_CONVERSATION);
  const ai = [{ role: "ASSISTANT", model: "gpt-5.6-luna", content: "Jag kan lägga upp motorn. Vill du att jag gör det?\nFörslag: Visa alla maskiner | Vad är försenat?" }, { role: "USER", content: "en bild" }];
  assert.deepEqual(conversationState(ai, RULES, 0), { aiAnswered: true, lastAnswerAsks: true, pendingProposal: false });
  assert.equal(conversationState([{ role: "ASSISTANT", model: "gpt-5.6-luna", content: "Det finns tre maskiner.\nFörslag: Vilka är försenade?" }], RULES, 0).lastAnswerAsks, false, "the Förslag line is not a question to the person");
  assert.equal(conversationState([{ role: "ASSISTANT", model: RULES, content: "Dina uppgifter …" }, { role: "ASSISTANT", model: "gpt-5.6-luna", content: "Äldre AI-svar?" }], RULES, 0).aiAnswered, false, "only the latest answer counts");
  assert.equal(conversationState([{ role: "ASSISTANT", model: RULES, content: "x" }], RULES, 1).pendingProposal, true);
});

test("the routing table: follow-ups reach the AI while a conversation is going", () => {
  // message, after an AI answer that asked, with a proposal waiting, without a conversation
  const table: [string, boolean, boolean][] = [
    ["ja, gör det", true, true],
    ["ja", true, true],
    ["fortsätt", true, true],
    ["var 6:e månad", true, true],
    ["och hydraulmotorn?", true, true],
    ["hydraulmotorn", true, true],
    ["grindrensare 2", true, true],
    ["nej, i kraftstationen", true, true],
    ["ok", true, true],
    ["perfekt", true, true],
    ["12 månader", true, true],
    ["och planeringen i morgon?", true, true],
    // What the person asks the rules for in plain words stays with the rules.
    ["sök hydraulmotor", false, false],
    ["hitta kraftstationen", false, false],
    ["visa grindrensaren", false, false],
    ["”Grindrensare 2”", false, false],
    ["mina uppgifter", false, false],
    ["planering i morgon", false, false],
    ["hjälp", false, false],
    ["hej", false, false],
    ["tack", false, false],
    ["tack så mycket", false, false],
    ["vad är det för datum", false, false],
    ["vad blir det för väder i dag", false, false],
  ];
  for (const [message, afterAi, withPending] of table) {
    assert.equal(toAi(message, going), afterAi, `${message} – after an AI answer`);
    assert.equal(toAi(message, waiting), withPending, `${message} – with a proposal waiting`);
    assert.equal(toAi(message, NO_CONVERSATION), false, `${message} – without a conversation the rules answer as before`);
  }
});

test("ok and bra are a thanks unless the AI just asked something or a proposal waits", () => {
  const told: ConversationState = { aiAnswered: true, lastAnswerAsks: false, pendingProposal: false };
  assert.equal(toAi("ok", told), false, "after a plain answer ok is still a thanks – free");
  assert.equal(toAi("bra", told), false);
  assert.equal(toAi("ok", going), true);
  assert.equal(toAi("tack", going), false, "a real thanks stays with the rules");
});

test("a message the rules already send to the model is not a follow-up of its own", () => {
  const question = "kan du förklara varför motorn behöver service oftare på vintern än på sommaren";
  assert.equal(planAnswer(question).kind, "ai");
  assert.equal(toAi(question, going), false);
  // A longer follow-up is an open question to the rules, so it reaches the model with or without this rule.
  assert.equal(planAnswer("var tredje månad i stället").kind, "ai");
});

test("an explicit search is recognised", () => {
  assert.equal(isExplicitSearch("Sök hydraulmotor"), true);
  assert.equal(isExplicitSearch("var finns motorn"), true);
  assert.equal(isExplicitSearch("öppna ”Kraftstation Norr”"), true);
  assert.equal(isExplicitSearch("och hydraulmotorn?"), false);
  assert.equal(isExplicitSearch("var 6:e månad"), false);
});

test("without a conversation the old answers are unchanged: a short message is a lookup, ok a thanks", () => {
  assert.equal(planAnswer("hydraulmotorn").kind, "lookup");
  assert.equal(planAnswer("ok").kind, "thanks");
});

test("under is never corrected to kunder, nor kunde (#69)", () => {
  assert.equal(correctTypos("vad finns under kraftstationen"), "vad finns under kraftstationen");
  assert.equal(correctTypos("kunde du lägga upp motorn"), "kunde du lägga upp motorn");
  assert.equal(correctTypos("service varje månad"), "service varje månad");
  assert.notEqual(planAnswer("vad ligger under kraftstationen").kind === "tool" && (planAnswer("vad ligger under kraftstationen") as { tool?: string }).tool, "list_customers");
  // Real misspellings of Workflow's own words are still read as the word.
  assert.equal(correctTypos("hur många arbetsordar"), "hur många arbetsorder");
  assert.equal(correctTypos("kundr"), "kunder");
});
