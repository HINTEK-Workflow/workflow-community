/**
 * "Kom ihåg …" and "meddela Anna …" (agenten steg 5, 2026-12-13): whether a question asks the assistant to remember
 * something for later, or to tell a colleague something. Such a question goes to the model with the proposal tools propose_memory
 * and propose_colleague_notice (lib/ai/chat-proposals.ts) instead of becoming a word search or a list of reminders. A miss costs
 * one find_tools call, never a wrong answer. Pure, and without imports, so the rules and the tool selection can both ask.
 */
const REMEMBER = /(^|[\s,.!?])(kom ihåg|komihåg|minns att|lägg (det |detta |det här )?på minnet|spara (det |detta |det här )?i (ditt |mitt |företagets )?minne|från och med nu|i fortsättningen|framöver (vill|ska) )/;
const TELL = /(^|[\s,.!?])((skicka|ge|lämna|skriv) (en |ett )?(notis|meddelande|hälsning) (till|åt) |(meddela|hälsa|säg till|tala om för|påminn) (?!(mig|oss|kund(en|erna)?)(\s|$))\S)/;

// "Som vi sa förra veckan", "kommer du ihåg vad vi kom fram till": the search in the person's own earlier conversations
// (lib/ai/conversation-search.ts).
const EARLIER = /(^|[\s,.!?])(kommer du ihåg|minns du|som vi (sa|sade|pratade|skrev|kom fram till)|vad (sa|sade|skrev|svarade) (du|vi|jag)|vad kom vi fram till|(pratade|diskuterade|skrev) vi om|vi (pratade|diskuterade|skrev) om|(förra|förra veckans|ett tidigare|tidigare|äldre|gamla|gammalt) (samtal|samtalet|samtalen|konversation|konversationen|chatt|chatten)|i (ett|en) (annat|annan|tidigare) (samtal|konversation|chatt))/;

const lower = (question: string) => ` ${question.toLocaleLowerCase("sv")}`;
export const asksAboutEarlierTalk = (question: string) => EARLIER.test(lower(question));
export const asksToRemember = (question: string) => REMEMBER.test(lower(question));
export const asksToTellColleague = (question: string) => TELL.test(lower(question));
export const asksToRememberOrTell = (question: string) => asksToRemember(question) || asksToTellColleague(question);
