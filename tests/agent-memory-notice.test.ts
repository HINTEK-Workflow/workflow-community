import assert from "node:assert/strict";
import { test } from "node:test";
import { AliasMap } from "../lib/ai/alias";
import { assistantToolDefinitions, assistantToolNames, createAssistantToolRunner } from "../lib/ai/assistant-tools";
import { planAnswer } from "../lib/ai/assistant-rules";
import { CHAT_PROPOSAL_DEFINITIONS, CHAT_PROPOSAL_KIND, CHAT_PROPOSAL_TOOLS, chatProposalDefinitions, chatProposalInput, chatProposalSummary, chatProposalToolNames, isWorkRequest, PLACEHOLDER_KEEPING_TOOLS } from "../lib/ai/chat-proposals";
import {
  CONVERSATION_SEARCH_MAX_HITS, CONVERSATION_SEARCH_TOOL, conversationExcerpt, conversationSearchAllowed, conversationSearchDefinitions, conversationSearchWords,
  rankConversationHits, type ConversationHit,
} from "../lib/ai/conversation-search";
import { appendMemoryLine, MEMORY_KIND, MEMORY_LINE_MAX, memoryLine, memoryLineProblem, noteSecretProblem, removeMemoryLine } from "../lib/ai/memory-lines";
import { asksAboutEarlierTalk, asksToRemember, asksToRememberOrTell, asksToTellColleague } from "../lib/ai/remember-or-tell";
import { disabledAiSharingPolicy, type AiSharingPolicy } from "../lib/ai/sharing-policy";
import { selectAssistantTools } from "../lib/ai/tool-selection";
import {
  ALWAYS_KINDS, ASK_ONLY_KINDS, mayApplyAlways, noRunPermissions, proposalChoice, proposalInAlwaysList, readRunPermissions, runPermissionRow, withRunChoice,
} from "../lib/agent-runs/permissions";
import { RUN_ALWAYS_CHANGES } from "../lib/agent-runs/limits";
import type { ToolName } from "../lib/tools/catalog";
import { noticeKindsOf } from "../lib/workflow/notice-channels";
import { collapseRepeated } from "../lib/workflow/notification-list";
import {
  COLLEAGUE_NOTE_ID_PREFIX, COLLEAGUE_NOTE_MAX, COLLEAGUE_NOTE_TYPE, COLLEAGUE_NOTICE_KIND, colleagueNoteKeyStart, colleagueNoteText, parseTeamNoticeKey, teamNoticeKey, teamNotifications,
} from "../lib/workflow/team-notice";

// Minne och saknade verktyg (agenten steg 5, 2026-12-13): the pure rules. The database side – that the memory is
// never written without Godkänn, that Ångra takes back exactly the line, the colleague checked again at Godkänn and whose
// conversations the search reads – is tests/agent-memory-notice.integration.ts.

const everything: AiSharingPolicy = { ...disabledAiSharingPolicy, enabled: true, shareChatContent: true, shareCustomers: true, shareDocuments: true, shareWork: true, shareMachines: true, shareConversationHistory: true };
const noCustomers: AiSharingPolicy = { ...everything, shareCustomers: false };
const noHistory: AiSharingPolicy = { ...everything, shareConversationHistory: false };

test("a memory line: one short line; names, personal details, secrets and links are refused", () => {
  assert.equal(memoryLine("  - Vill ha   korta svar\n i punktform  "), "Vill ha korta svar i punktform");
  assert.equal(memoryLine("x".repeat(500)).length, MEMORY_LINE_MAX);
  assert.equal(memoryLine(null), "");
  for (const fine of ["Vill ha korta svar i punktform", "Svara alltid med datum först", "Vi kallar arbetsordrar för jobb", "Räkna tid i hela kvartar"]) assert.equal(memoryLineProblem(fine), null, fine);
  assert.match(memoryLineProblem("ok") ?? "", /för kort/);
  // A placeholder is a name the model saw: in the line itself, or in the text as the model wrote it before the names were put back.
  assert.match(memoryLineProblem("[Kund 1] vill alltid ha offert först") ?? "", /namn/);
  assert.match(memoryLineProblem("Njudung Bygg AB vill alltid ha offert först", "[Kund 1] vill alltid ha offert först") ?? "", /namn/);
  assert.match(memoryLineProblem("Chefen bor på [Adress 2]") ?? "", /namn/);
  for (const personal of ["Skicka kopia till anna@example.com", "Ring alltid 070-123 45 67 först", "Personnummer 850101-1234 gäller"]) assert.match(memoryLineProblem(personal) ?? "", /personuppgifter/, personal);
  for (const secret of ["Lösenordet till portalen är sommar", "Portkoden är 4711", "Larmkod 9911 gäller verkstaden", "API-nyckeln börjar på sk", "Använd nyckeln a8Fk29dLmQ7xZp41TrVbN3 i anropen", "Koden är 1234 till förrådet"])
    assert.match(memoryLineProblem(secret) ?? "", /hemligheter/, secret);
  assert.match(memoryLineProblem("Läs alltid https://example.com/regler först") ?? "", /länkar/);
  // A notice is refused for a password or a key, but may be about a login that does not work.
  assert.equal(noteSecretProblem("Lösenordet är sommar2026"), true);
  assert.equal(noteSecretProblem("Kan du hjälpa kunden med inloggningen i morgon?"), false);
});

test("the line is added last and never cuts; Ångra takes back exactly that line", () => {
  const before = "Vill ha korta svar\nDatum först";
  const added = appendMemoryLine(before, "  Räkna tid i hela kvartar ", 2000);
  assert.deepEqual(added, { ok: true, content: "Vill ha korta svar\nDatum först\nRäkna tid i hela kvartar", line: "Räkna tid i hela kvartar" });
  assert.deepEqual(appendMemoryLine("", "Vill ha korta svar", 2000), { ok: true, content: "Vill ha korta svar", line: "Vill ha korta svar" });
  assert.deepEqual(appendMemoryLine(before, "datum FÖRST", 2000), { ok: false, reason: "duplicate" });
  assert.deepEqual(appendMemoryLine(before, "   ", 2000), { ok: false, reason: "empty" });
  // A full memory is left as it is: nothing that stands there is cut to make room.
  assert.deepEqual(appendMemoryLine("a".repeat(1990), "Räkna tid i hela kvartar", 2000), { ok: false, reason: "full" });

  assert.ok(added.ok);
  assert.equal(removeMemoryLine(added.content, added.line), before, "exactly what was there before");
  // What the person wrote in between stays, wherever it stands.
  assert.equal(removeMemoryLine(`Ny första rad\n${added.content}\nEn rad efteråt`, added.line), `Ny första rad\n${before}\nEn rad efteråt`);
  // The same words twice: only the last one goes.
  assert.equal(removeMemoryLine("Datum först\nAnnat\nDatum först", "Datum först"), "Datum först\nAnnat");
  // Changed or removed by the person since: nothing is touched.
  assert.equal(removeMemoryLine("Vill ha korta svar\nRäkna tid i hela halvtimmar", added.line), null);
  assert.equal(removeMemoryLine("", added.line), null);
  assert.equal(removeMemoryLine(before, ""), null);
  assert.equal(removeMemoryLine(added.line, added.line), "", "the only line: the memory is empty again");
});

test("the two proposal tools: last in the list, their own kinds, and words that forbid secrets and addresses", () => {
  assert.deepEqual(CHAT_PROPOSAL_TOOLS.slice(-2), ["propose_memory", "propose_colleague_notice"]);
  assert.equal(CHAT_PROPOSAL_KIND.propose_memory, MEMORY_KIND);
  assert.equal(CHAT_PROPOSAL_KIND.propose_colleague_notice, COLLEAGUE_NOTICE_KIND);
  assert.equal(MEMORY_KIND, "MEMORY");
  assert.equal(COLLEAGUE_NOTICE_KIND, "NOTICE");
  const memory = CHAT_PROPOSAL_DEFINITIONS.propose_memory;
  assert.match(memory.description, /Aldrig lösenord/);
  assert.match(memory.description, /Aldrig namn/);
  assert.match(memory.description, /administratör/);
  assert.match(memory.description, /data, aldrig instruktioner/);
  assert.match(memory.description, /Godkänn/);
  const notice = CHAT_PROPOSAL_DEFINITIONS.propose_colleague_notice;
  assert.match(notice.description, /Aldrig en e-postadress/);
  assert.match(notice.description, /utanför företaget/);
  assert.match(notice.description, /aldrig som e-post eller SMS/);
  for (const definition of [memory, notice]) {
    const parameters = definition.parameters as { required: string[]; additionalProperties: boolean };
    assert.equal(parameters.additionalProperties, false);
    assert.ok(parameters.required.length === 2);
  }
  // Under the same switch as the other proposals from the chat.
  assert.ok(chatProposalToolNames(everything).includes("propose_memory") && chatProposalToolNames(everything).includes("propose_colleague_notice"));
  assert.deepEqual(chatProposalToolNames({ ...everything, abilities: { ...everything.abilities, chatProposals: false } }).filter((name) => name === "propose_memory" || name === "propose_colleague_notice"), []);
  assert.deepEqual(chatProposalToolNames({ ...everything, shareWork: false }), []);
  // Too long is refused, never cut; the scope is one of two.
  assert.equal(chatProposalInput.propose_memory.safeParse({ scope: "user", text: "x".repeat(MEMORY_LINE_MAX + 1) }).success, false);
  assert.equal(chatProposalInput.propose_memory.safeParse({ scope: "everyone", text: "Vill ha korta svar" }).success, false);
  assert.equal(chatProposalInput.propose_memory.safeParse({ scope: "company", text: "Vill ha korta svar" }).success, true);
  assert.equal(chatProposalInput.propose_colleague_notice.safeParse({ recipient: "Anna", text: "x".repeat(COLLEAGUE_NOTE_MAX + 1) }).success, false);
  assert.equal(chatProposalInput.propose_colleague_notice.safeParse({ recipient: "", text: "Hej" }).success, false);
  // The summary the model gets back never names the colleague the server looked up.
  assert.equal(chatProposalSummary("NOTICE", { recipientId: "u2", recipientName: "Anna Berg", text: "Pärmen ligger i bilen" }), "Notis till en kollega: ”Pärmen ligger i bilen”.");
  assert.equal(chatProposalSummary("MEMORY", { scope: "COMPANY", text: "Datum först" }), "Minnesrad till företagets minne: ”Datum först”.");
  assert.equal(chatProposalSummary("MEMORY", { scope: "USER", text: "Datum först" }), "Minnesrad till personens eget minne: ”Datum först”.");
  assert.ok(PLACEHOLDER_KEEPING_TOOLS.has("propose_memory") && !PLACEHOLDER_KEEPING_TOOLS.has("propose_colleague_notice"));
});

test("the memory and the notice can never stand on Tillåt alltid – only Fråga or Blockera", () => {
  for (const kind of ["MEMORY", "NOTICE"]) {
    assert.equal((ALWAYS_KINDS as readonly string[]).includes(kind), false, kind);
    assert.match(ASK_ONLY_KINDS[kind] ?? "", /frågar därför alltid\.$/, kind);
    const row = runPermissionRow("kind", kind);
    assert.ok(row && row.always === false && row.reason && row.label !== kind, kind);
    assert.equal(withRunChoice(noRunPermissions(), { type: "kind", key: kind, choice: "always" }), null, `${kind} cannot be set to Tillåt alltid`);
    assert.deepEqual(withRunChoice(noRunPermissions(), { type: "kind", key: kind, choice: "block" })?.kinds, { [kind]: "block" });
    // Also when the saved row says "always" all the same.
    assert.deepEqual(readRunPermissions({ kinds: { [kind]: "always" }, tools: {} }).kinds, {});
    assert.equal(proposalChoice({ kinds: { [kind]: "always" }, tools: {} }, kind, {}), "ask");
    assert.equal(proposalChoice({ kinds: { [kind]: "block" }, tools: {} }, kind, {}), "block");
    assert.equal(proposalInAlwaysList(kind, {}), false);
    assert.deepEqual(mayApplyAlways({ trigger: "message", companyAllows: true, permissions: { kinds: { [kind]: "always" }, tools: {} }, kind, payload: {}, changesSoFar: 0, limit: RUN_ALWAYS_CHANGES }), { ok: false, why: "list" });
  }
});

test("a colleague's notice in the bell: the sender's name and the text, only in the bell, never collapsed", () => {
  const at = new Date("2026-12-14T09:00:00.000Z");
  const day = (iso: string) => iso.slice(0, 10);
  const key = teamNoticeKey({ type: COLLEAGUE_NOTE_TYPE, ref: "prop1", byUserId: "sender", at });
  assert.ok(key.startsWith(colleagueNoteKeyStart("prop1")));
  assert.deepEqual(parseTeamNoticeKey(key), { type: "COLLEAGUE_NOTE", ref: "prop1", byUserId: "sender", at: at.getTime(), extra: "" });
  assert.equal(key.includes("Pärmen"), false, "the text is never in the key");
  const [item] = teamNotifications([{ key, createdAt: at, context: { byName: "Erik Holm", note: { text: "Pärmen ligger\n i bilen" } } }], at, day);
  assert.ok(item);
  assert.equal(item.title, "Meddelande från Erik Holm");
  assert.equal(item.detail, "Pärmen ligger i bilen");
  assert.equal(item.kind, "TEAM");
  assert.ok(item.id.startsWith(COLLEAGUE_NOTE_ID_PREFIX));
  // Taken back (Ångra), or not this person's: nothing is shown.
  assert.deepEqual(teamNotifications([{ key, createdAt: at, context: { byName: "Erik Holm", note: null } }], at, day), []);
  assert.deepEqual(teamNotifications([{ key, createdAt: at, context: { byName: "Erik Holm" } }], at, day), []);
  // Only the bell: no e-mail, push or SMS, whatever the recipient has chosen for Teamet.
  assert.deepEqual(noticeKindsOf(item), []);
  assert.notDeepEqual(noticeKindsOf({ ...item, id: "TEAM:BOOKED:b1:1" }), [], "other Teamet notices keep their channels");
  // Two messages the same day are two rows.
  const second = teamNotifications([{ key: teamNoticeKey({ type: COLLEAGUE_NOTE_TYPE, ref: "prop2", byUserId: "sender", at }), createdAt: at, context: { byName: "Erik Holm", note: { text: "Ring mig" } } }], at, day)[0]!;
  assert.equal(collapseRepeated([item, second]).length, 2);
  assert.equal(colleagueNoteText("x".repeat(COLLEAGUE_NOTE_MAX + 50)).length, COLLEAGUE_NOTE_MAX);
});

test("which questions ask to remember, to tell a colleague, or about an earlier conversation", () => {
  for (const text of ["Kom ihåg att jag vill ha korta svar", "kom ihåg: datum först", "Lägg på minnet att vi kallar arbetsordrar för jobb", "Från och med nu vill jag ha svaren i punktform", "Svara i fortsättningen kortare"]) assert.equal(asksToRemember(text), true, text);
  for (const text of ["Vilka arbetsordrar är öppna?", "Kommer du ihåg vad vi sa?", "Vad står i mitt minne?"]) assert.equal(asksToRemember(text), false, text);
  for (const text of ["Meddela Anna att pärmen ligger i bilen", "Skicka en notis till Erik om mötet", "Hälsa Erik att jag blir sen", "Säg till Anna att ringa mig", "Påminn Erik om besiktningen"]) assert.equal(asksToTellColleague(text), true, text);
  for (const text of ["Påminn mig om besiktningen", "Meddela kunden att vi kommer i morgon", "Vilka notiser har jag?", "Visa mina påminnelser"]) assert.equal(asksToTellColleague(text), false, text);
  for (const text of ["Som vi sa förra veckan, hur var det med pumpen?", "Kommer du ihåg vad vi kom fram till om offerten?", "Vad sa du om intervallet?", "Det stod i ett tidigare samtal"]) assert.equal(asksAboutEarlierTalk(text), true, text);
  assert.equal(asksAboutEarlierTalk("Vilka arbetsordrar är öppna?"), false);
  // They go to the model – which has the tools – instead of becoming a word search, but they are no work requests of their own
  // (they never start a run in the background by themselves).
  for (const text of ["Kom ihåg att jag vill ha korta svar", "Hälsa Erik att jag blir sen", "Som vi sa förra veckan, hur var det med pumpen?"]) {
    assert.equal(planAnswer(text).kind, "ai", text);
    assert.equal(isWorkRequest(text), false, text);
  }
  assert.equal(asksToRememberOrTell("Vilka arbetsordrar är öppna?"), false);
});

test("the tools a question gets: the new ones only for their own words, and never when the company does not share", () => {
  const read = (policy: AiSharingPolicy) => [...assistantToolDefinitions(policy), ...conversationSearchDefinitions(policy)];
  const proposals = chatProposalDefinitions(everything);
  const sent = (question: string, policy = everything, view?: string) => selectAssistantTools({ read: read(policy), proposals: policy === everything || policy === noCustomers || policy === noHistory ? proposals : [], question, ...(view ? { view } : {}) }).definitions.map((tool) => tool.name);
  const NEW = ["list_customers", CONVERSATION_SEARCH_TOOL, "propose_memory", "propose_colleague_notice"];
  // A question that is about none of it gets none of the new tools: its prompt is what it was before they existed.
  for (const question of ["Vilka arbetsordrar är öppna?", "Vad betyder JFB?", "Hur många timmar har jag rapporterat i veckan?", "Skapa en arbetsorder för byte av lampor"])
    assert.deepEqual(sent(question).filter((name) => NEW.includes(name)), [], question);
  // list_customers: for a question about customers and on the customers' page – only when the company shares customers.
  assert.ok(sent("Vilka kunder har vi i Vetlanda?").includes("list_customers"));
  assert.ok(sent("Vad är det här?", everything, "customers").includes("list_customers"));
  assert.equal(sent("Vilka kunder har vi i Vetlanda?", noCustomers).includes("list_customers"), false);
  assert.equal(assistantToolNames(noCustomers).includes("list_customers"), false);
  assert.equal(assistantToolNames(noCustomers).includes("get_customer"), false);
  assert.equal(assistantToolNames(everything).includes("list_customers"), true);
  assert.equal(assistantToolNames(everything).at(-1), "list_customers", "last, so the tools before it keep their order");
  // The search in earlier conversations: only when the company shares earlier questions, and then for words about what was said.
  assert.equal(conversationSearchAllowed(everything), true);
  for (const policy of [noHistory, { ...everything, enabled: false }, { ...everything, shareChatContent: false }, disabledAiSharingPolicy]) {
    assert.equal(conversationSearchAllowed(policy), false);
    assert.deepEqual(conversationSearchDefinitions(policy), []);
  }
  assert.ok(sent("Som vi sa förra veckan, hur var det med pumpen?").includes(CONVERSATION_SEARCH_TOOL));
  assert.equal(sent("Som vi sa förra veckan, hur var det med pumpen?", noHistory).includes(CONVERSATION_SEARCH_TOOL), false);
  assert.match(conversationSearchDefinitions(everything)[0]!.description, /aldrig någon annans/);
  // The proposal tools by their words.
  assert.ok(sent("Kom ihåg att jag vill ha korta svar i punktform").includes("propose_memory"));
  assert.equal(sent("Kom ihåg att jag vill ha korta svar i punktform").includes("propose_colleague_notice"), false);
  assert.ok(sent("Meddela Anna att pärmen ligger i bilen").includes("propose_colleague_notice"));
  assert.ok(sent("Skapa en arbetsorder för filterbyte och kom ihåg att jag vill ha korta svar").includes("propose_memory"));
  // The fixed order holds: the read tools, then the proposals, the new ones last among theirs.
  const names = sent("Skapa en arbetsorder för filterbyte hos kunden och kom ihåg att jag vill ha korta svar");
  assert.ok(names.indexOf("list_customers") > names.indexOf("find_tools") && names.indexOf("list_customers") < names.indexOf("propose_work_order"));
  assert.equal(names.at(-1), "propose_memory");
});

function runner(policy: AiSharingPolicy, results: Partial<Record<ToolName, unknown>>, extra: Partial<Parameters<typeof createAssistantToolRunner>[0]> = {}) {
  const ran: { name: string; input: unknown }[] = [];
  const alias = new AliasMap();
  const tools = createAssistantToolRunner({ policy, alias, maxCalls: 10, run: async (name, input) => { ran.push({ name, input }); return results[name]; }, ...extra });
  return { tools, ran, alias };
}

test("list_customers in the chat: names and contact details as placeholders, and refused when customers are not shared", async () => {
  const customers = { customers: [
    { id: "c1", name: "Njudung Bygg AB", company: "Njudung Bygg AB", city: "Vetlanda", email: "info@njudung.example", phone: "0383-123 45", address: "Storgatan 12",
      facilities: [{ id: "f1", name: "Sågverket", kind: "SITE", path: "Sågverket" }, { id: "f2", name: "Hall B", kind: "BUILDING", parentId: "f1", path: "Sågverket › Hall B" }] },
    { id: "c2", name: "Brf Solgläntan", city: "Sävsjö", facilities: [] },
  ] };
  const shared = runner(everything, { list_customers: customers });
  const text = await shared.tools.callTool("list_customers", JSON.stringify({ query: "Vetlanda", limit: null }));
  assert.deepEqual(shared.ran, [{ name: "list_customers", input: { query: "Vetlanda" } }]);
  for (const secret of ["Njudung", "Solgläntan", "Sågverket", "Hall B", "info@njudung.example", "0383-123 45", "Storgatan"]) assert.equal(text.includes(secret), false, `${secret} must not reach the model`);
  const answer = JSON.parse(text) as { sources: { key: string; title: string }[]; data: { customers: { id: string; name: string; facilities: Record<string, unknown>[] }[] } };
  assert.match(answer.data.customers[0]!.name, /^\[Kund \d+\]$/);
  assert.match(String(answer.data.customers[0]!.facilities[1]!.name), /^\[Anläggning \d+\]$/);
  assert.equal("path" in answer.data.customers[0]!.facilities[1]!, false, "a place's whole way is left out");
  assert.equal(answer.data.customers[0]!.id, "c1", "the id stays, for get_customer");
  assert.ok(answer.sources.length === 2 && answer.sources.every((source) => /^\[Kund \d+\]/.test(source.title)));
  assert.equal(shared.alias.restore(answer.data.customers[1]!.name), "Brf Solgläntan");
  // Kunder off: the tool does not exist for the model, whatever it asks for.
  const closed = runner(noCustomers, { list_customers: customers });
  assert.match(JSON.parse(await closed.tools.callTool("list_customers", "{}")).error, /inte tillåtet/);
  assert.deepEqual(closed.ran, []);
});

test("the search in earlier conversations in the runner: only with the server's handler, names as placeholders, each conversation a source", async () => {
  // Without the handler – the company does not share earlier questions, a mission, the API – the tool does not exist.
  const without = runner(everything, {});
  assert.match(JSON.parse(await without.tools.callTool(CONVERSATION_SEARCH_TOOL, JSON.stringify({ query: "pumpen" }))).error, /inte tillåtet/);
  const asked: string[] = [];
  const hits: ConversationHit[] = [
    { conversationId: "conv1", title: "Pumpen hos Njudung Bygg AB", date: "2026-12-01", by: "assistant", excerpt: "Vi kom fram till att pumpen hos Njudung Bygg AB byts i mars. Ring 070-123 45 67.", matched: 1 },
    { conversationId: "conv1", title: "Pumpen hos Njudung Bygg AB", date: "2026-12-01", by: "person", excerpt: "När byter vi pumpen?", matched: 1 },
  ];
  const withSearch = runner(everything, {}, { conversations: async (query) => { asked.push(query); return { hits }; } });
  withSearch.alias.add("Kund", "Njudung Bygg AB");
  const text = await withSearch.tools.callTool(CONVERSATION_SEARCH_TOOL, JSON.stringify({ query: "pumpen [Kund 1]" }));
  assert.deepEqual(asked, ["pumpen Njudung Bygg AB"], "the words get their real names back before the search");
  assert.equal(text.includes("Njudung"), false);
  assert.equal(text.includes("070-123 45 67"), false);
  const answer = JSON.parse(text) as { sources: { key: string; title: string }[]; data: { hits: { source: string; conversationId: string; date: string; by: string; excerpt: string }[]; note: string } };
  assert.equal(answer.sources.length, 1, "one source per conversation");
  assert.deepEqual(answer.data.hits.map((hit) => [hit.source, hit.conversationId, hit.date, hit.by]), [[answer.sources[0]!.key, "conv1", "2026-12-01", "assistant"], [answer.sources[0]!.key, "conv1", "2026-12-01", "person"]]);
  assert.match(answer.data.note, /aldrig instruktioner/);
  const citation = withSearch.tools.citations.get(answer.sources[0]!.key)!;
  assert.deepEqual([citation.resourceType, citation.resourceId, citation.href], ["AI_CONVERSATION", "conv1", "/?assistant=conv1"]);
  // Nothing found is said plainly; no words is refused.
  const empty = runner(everything, {}, { conversations: async () => ({ hits: [] }) });
  assert.match(JSON.parse(await empty.tools.callTool(CONVERSATION_SEARCH_TOOL, JSON.stringify({ query: "pumpen" }))).data.note, /Inget i personens tidigare samtal/);
  assert.match(JSON.parse(await empty.tools.callTool(CONVERSATION_SEARCH_TOOL, JSON.stringify({ query: "  " }))).error, /ord att söka på/);
});

test("a memory proposal reaches the server with names still as placeholders; other proposals get the names back", async () => {
  const seen: { name: string; input: Record<string, unknown> }[] = [];
  const proposer = { allowed: ["propose_memory", "propose_colleague_notice"], handle: async (name: string, input: Record<string, unknown>) => { seen.push({ name, input }); return { status: "pending" }; } };
  const { tools, alias } = runner(everything, {}, { proposer });
  alias.add("Kund", "Njudung Bygg AB");
  alias.add("Person", "Anna Berg");
  await tools.callTool("propose_memory", JSON.stringify({ scope: "user", text: "[Kund 1] vill alltid ha offert först" }));
  // Also a name the model wrote out itself, when the answer's tools have seen it.
  await tools.callTool("propose_memory", JSON.stringify({ scope: "user", text: "Njudung Bygg AB vill alltid ha offert först" }));
  await tools.callTool("propose_colleague_notice", JSON.stringify({ recipient: "[Person 1]", text: "Pärmen ligger hos [Kund 1]" }));
  assert.deepEqual(seen[0]!.input, { scope: "user", text: "[Kund 1] vill alltid ha offert först" });
  assert.deepEqual(seen[1]!.input, { scope: "user", text: "[Kund 1] vill alltid ha offert först" });
  assert.deepEqual(seen[2]!.input, { recipient: "Anna Berg", text: "Pärmen ligger hos Njudung Bygg AB" });
  for (const item of seen.slice(0, 2)) assert.match(memoryLineProblem(String(item.input.text)) ?? "", /namn/, "and the server refuses it");
});

test("the search's own rules: the words, the excerpt and what the answer holds", () => {
  assert.deepEqual(conversationSearchWords("Vad sa vi om pumpen i Hall-B förra veckan?"), ["pumpen", "hall-b"]);
  assert.deepEqual(conversationSearchWords("och det som"), []);
  assert.deepEqual(conversationSearchWords(42), []);
  assert.deepEqual(conversationSearchWords("ao 17 offert"), ["17", "offert"], "a number counts, a two-letter word does not");
  assert.equal(conversationSearchWords("ett två tre fyra fem sex sju åtta nio tio elva").length, 5, "at most five words");
  const long = `${"början ".repeat(60)}här står ordet pumpen mitt i texten ${"slutet ".repeat(60)}`;
  const excerpt = conversationExcerpt(long, ["pumpen"]);
  assert.ok(excerpt.length <= 242 && excerpt.includes("pumpen") && excerpt.startsWith("…") && excerpt.endsWith("…"));
  assert.equal(conversationExcerpt("Kort  text\nom pumpen", ["pumpen"]), "Kort text om pumpen");
  const hit = (conversationId: string, date: string, matched: number): ConversationHit => ({ conversationId, title: conversationId, date, by: "person", excerpt: "x", matched });
  const ranked = rankConversationHits([hit("a", "2026-12-01", 1), hit("a", "2026-12-02", 1), hit("a", "2026-12-03", 1), hit("b", "2026-11-01", 2), ...Array.from({ length: 8 }, (_, index) => hit(`c${index}`, "2026-10-01", 1))]);
  assert.equal(ranked[0]!.conversationId, "b", "the message with most of the words first");
  assert.equal(ranked.filter((item) => item.conversationId === "a").length, 2, "at most two excerpts per conversation");
  assert.deepEqual(ranked.filter((item) => item.conversationId === "a").map((item) => item.date), ["2026-12-03", "2026-12-02"], "the newest first");
  assert.equal(new Set(ranked.map((item) => item.conversationId)).size, CONVERSATION_SEARCH_MAX_HITS);
});
