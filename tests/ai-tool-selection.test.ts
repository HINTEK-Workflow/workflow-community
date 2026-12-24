// Färre tokens per fråga, cachevänligt prefix, kompakt historik, routning och mätning (#62 etapp 4, 2026-12-09). No model calls.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { AliasMap } from "../lib/ai/alias";
import { answerMeasurement } from "../lib/ai/answer-metrics";
import { assistantToolDefinitions, createAssistantToolRunner } from "../lib/ai/assistant-tools";
import { CHAT_PROPOSAL_DEFINITIONS, CHAT_PROPOSAL_TOOLS } from "../lib/ai/chat-proposals";
import { disabledAiSharingPolicy, type AiSharingPolicy } from "../lib/ai/sharing-policy";
import { turnTools } from "../lib/ai/structured-provider";
import { chatTaskKind } from "../lib/ai/task-router";
import { asksForWork, CORE_TOOLS, FIND_TOOLS, findTools, selectAssistantTools, toolDefinitionsSize } from "../lib/ai/tool-selection";
import { compactHistory, historyRefs, HISTORY_FULL, HISTORY_OLDER_TOTAL_MAX, prepareWorkflowAssistantRequest } from "../lib/ai/workflow-assistant";
import { TOOL_CATALOG } from "../lib/tools/catalog";

const everything: AiSharingPolicy = { ...disabledAiSharingPolicy, enabled: true, shareChatContent: true, shareCustomers: true, shareDocuments: true, shareWork: true, shareMachines: true };
const read = assistantToolDefinitions(everything);
const proposals = CHAT_PROPOSAL_TOOLS.map((name) => CHAT_PROPOSAL_DEFINITIONS[name]);
const names = (tools: readonly { name: string }[]) => tools.map((tool) => tool.name);
const select = (question: string, more: Partial<Parameters<typeof selectAssistantTools>[0]> = {}) => selectAssistantTools({ read, proposals, question, ...more });

test("a single swapped pair can recover a deferred tool without expanding the allowed list", () => {
  const tools = [{ ...read[0]!, name: "sample", description: "hydraulmotor" }];
  assert.deepEqual(names(findTools("hydra lumotor", [])), []);
  assert.deepEqual(names(findTools("hydraulomtor", tools)), ["sample"]);
  assert.deepEqual(findTools("hjul", tools), []);
});

test("a revision after a decision can propose an update without a new creation verb", () => {
  const turn = select("gör det var tredje månad i stället", { recentUser: ["oljenivå"] });
  assert.ok(names(turn.definitions).includes("propose_action"));
});

// The 23 read tools and 10 proposal tools every question carried before (inventering #62, avsnitt 4: ≈ 22 200 characters).
const BEFORE = toolDefinitionsSize([...read.filter((tool) => !tool.name.startsWith("count_")), ...proposals]);

test("a typical question sends the core and find_tools only – far less than all 33 definitions before", () => {
  const typical = select("Vad har jag för arbetsordrar idag?");
  assert.deepEqual(names(typical.definitions), [...CORE_TOOLS, FIND_TOOLS]);
  assert.equal(typical.proposals, false);
  const size = toolDefinitionsSize(typical.definitions);
  assert.ok(BEFORE.chars > 20_000, `before: ${BEFORE.chars}`);
  assert.ok(size.chars < BEFORE.chars * 0.35, `typical ${size.chars} chars against ${BEFORE.chars} before`);
  assert.ok(size.estimatedTokens < BEFORE.estimatedTokens * 0.35);
  // Nothing is lost: the rest is deferred, and nothing that is not allowed is ever deferred.
  assert.equal(typical.definitions.length - 1 + typical.deferred.length, read.length + proposals.length);
  const withoutWork = selectAssistantTools({ read: assistantToolDefinitions({ ...everything, shareWork: false }), proposals: [], question: "Hur gör jag?" });
  assert.equal([...withoutWork.definitions, ...withoutWork.deferred].some((tool) => tool.name === "count_work" || tool.name.startsWith("propose_")), false);
});

test("the page and the words choose the module's tools; the order is fixed, so the same choice gives the same bytes", () => {
  assert.ok(names(select("Hur ser det ut?", { view: "maintenance" }).definitions).includes("list_machine_alarms"));
  assert.ok(names(select("Vilka offerter går snart ut?").definitions).includes("list_quotes"));
  assert.ok(names(select("Hur många timmar har teamet jobbat per projekt?").definitions).includes("count_time"));
  assert.ok(names(select("Hur många arbetsordrar blev klara förra månaden?").definitions).includes("count_work_period"));
  assert.ok(names(select("Hur många tillbud är öppna?").definitions).includes("count_deviations"));
  assert.ok(names(select("och per kund då?", { recentUser: ["Hur många öppna offerter har vi?"] }).definitions).includes("list_quotes"), "a follow-up keeps the earlier question's tools");
  const one = select("Visa offerten och underhållet", { view: "quote" });
  const two = select("underhåll och offert", { view: "quotes" });
  assert.deepEqual(names(one.definitions), names(two.definitions));
  assert.equal(JSON.stringify(one.definitions), JSON.stringify(two.definitions));
  assert.deepEqual(names(one.definitions).slice(0, CORE_TOOLS.length + 1), [...CORE_TOOLS, FIND_TOOLS], "the core first");
});

test("a request for work gets its proposal tools and propose_action; a question with a work word does not", () => {
  for (const question of ["Vad har jag rapporterat för tid den här veckan?", "Vad är bokat på torsdag?", "Hur har priset ändrats?", "Vilka offerter väntar på svar?"]) {
    assert.equal(asksForWork(question), false, question);
    assert.equal(select(question).proposals, false, question);
  }
  const fill = select("Fyll i arbetsordern: bytte två dvärgbrytare i central 2.");
  assert.ok(names(fill.definitions).includes("propose_work_order_fill"));
  assert.ok(names(fill.definitions).includes("propose_action"));
  assert.equal(names(fill.definitions).includes("propose_post_draft"), false, "the rest stay one find_tools call away");
  assert.ok(names(select("Skriv tid 7–11 i dag på centralbytet.").definitions).includes("propose_time_entry"));
  assert.ok(names(select("Kan du skapa en arbetsorder åt mig?").definitions).includes("propose_work_order"), "kan du … asks for it");
  // "Ja, gör det" after an answer that offered it; the answer's own Förslag line never counts.
  assert.equal(select("Ja, gör det.", { lastAnswer: "Projektet saknar en arbetsorder för elcentralen. Vill du att jag skapar en?" }).proposals, true);
  assert.equal(select("Tack!", { lastAnswer: "Tre jobb är försenade.\nFörslag: Skapa en arbetsorder | Visa per kund" }).proposals, false);
  assert.equal(select("Ja", { workRequest: true }).proposals, true, "the rules' own work plan");
  assert.ok(names(select("Vad står det?", { image: true }).definitions).includes("propose_place_nameplate"), "a photo may be a nameplate");
  assert.equal(selectAssistantTools({ read, proposals: [], question: "Skapa en arbetsorder" }).proposals, false, "never a proposal the company does not allow");
});

test("find_tools loads deferred tools by the words; the next turn sends them; it does not count against the person's limit", async () => {
  const selection = select("Vad har jag för arbetsordrar idag?");
  assert.deepEqual(names(findTools("offerter som går ut", selection.deferred)).slice(0, 2), ["list_quotes", "get_quote"]);
  assert.ok(names(findTools("underhåll maskin larm", selection.deferred)).includes("list_machine_alarms"));
  assert.ok(names(findTools("skapa förslag till arbetsorder", selection.deferred)).includes("propose_work_order"));
  assert.ok(names(findTools("get_invoicing_overview", selection.deferred)).includes("get_invoicing_overview"), "by its exact name");
  assert.ok(findTools("offert", selection.deferred).length <= 6);
  const ran: string[] = [];
  const runner = createAssistantToolRunner({ policy: everything, alias: new AliasMap(), maxCalls: 1, deferred: selection.deferred, run: async (name) => { ran.push(name); return { quotes: [] }; } });
  const found = JSON.parse(await runner.callTool(FIND_TOOLS, JSON.stringify({ query: "offerter" })));
  assert.ok(found.loaded.some((tool: { name: string }) => tool.name === "list_quotes"));
  assert.deepEqual(ran, [], "find_tools runs nothing");
  assert.ok(names(runner.moreTools()).includes("list_quotes"));
  // The one allowed call is still there after find_tools; the provider sends the loaded tools after the fixed ones, each once.
  assert.ok(JSON.parse(await runner.callTool("list_quotes", JSON.stringify({ query: null, status: null, page: null }))).data);
  assert.match(JSON.parse(await runner.callTool("get_task", JSON.stringify({ taskId: "t1" }))).error, /Gränsen/);
  const turn = turnTools(selection.definitions, [...runner.moreTools(), selection.definitions[0]]);
  assert.deepEqual(names(turn).slice(0, selection.definitions.length), names(selection.definitions));
  assert.equal(new Set(names(turn)).size, turn.length);
  // Loading never widens what may run: a tool the company does not allow is refused even after find_tools.
  const narrow = createAssistantToolRunner({ policy: { ...everything, shareCustomers: false, shareDocuments: false }, alias: new AliasMap(), deferred: read, run: async () => ({}) });
  await narrow.callTool(FIND_TOOLS, JSON.stringify({ query: "dokument kund" }));
  assert.match(JSON.parse(await narrow.callTool("list_documents", JSON.stringify({ customerId: "c1" }))).error, /inte tillåtet/);
  // At most two searches per answer.
  await runner.callTool(FIND_TOOLS, JSON.stringify({ query: "tid" }));
  assert.match(JSON.parse(await runner.callTool(FIND_TOOLS, JSON.stringify({ query: "underhåll" }))).error, /Inga fler/);
});

test("compact history: the last messages whole without their Förslag line, older ones one line with their numbers, within a budget, ids kept", () => {
  const history = [
    { role: "USER" as const, content: "Vilka offerter går ut?" },
    { role: "ASSISTANT" as const, content: "Två offerter går ut i veckan.\n| Nr | Kund |\n|---|---|\n| O-12 | X |\n| O-14 | Y |\nFörslag: Visa O-12 | Förläng", refs: [{ type: "QUOTE", id: "q12" }] },
    { role: "USER" as const, content: "Förläng O-12" },
    { role: "ASSISTANT" as const, content: "Förslaget väntar på ditt Godkänn." },
    { role: "USER" as const, content: "Och den andra?" },
    { role: "ASSISTANT" as const, content: "O-14 gäller till 2026-12-20.\nFörslag: Förläng O-14" },
  ];
  const compact = compactHistory(history);
  assert.equal(HISTORY_FULL, 4);
  assert.equal(compact[1].content, "Två offerter går ut i veckan. (O-12, O-14)", "the first line and the numbers the answer named");
  assert.deepEqual(compact[1].refs, [{ type: "QUOTE", id: "q12" }], "ids survive the cut");
  assert.equal(compact[5].content, "O-14 gäller till 2026-12-20.", "the latest answer whole, without its follow-up suggestions");
  const long = Array.from({ length: 20 }, (_, index) => ({ role: "USER" as const, content: `${index} ${"x".repeat(200)}` }));
  const cut = compactHistory(long);
  const olderChars = cut.slice(0, -HISTORY_FULL).reduce((sum, item) => sum + item.content.replace(/^\(\d+ äldre meddelanden utelämnade\) /, "").length, 0);
  assert.ok(olderChars <= HISTORY_OLDER_TOTAL_MAX);
  assert.match(cut[0].content, /^\(\d+ äldre meddelanden utelämnade\) /);
  assert.deepEqual(historyRefs([{ resourceType: "TASK", resourceId: "t1", title: "Hemligt namn" }, { resourceType: "TASK", resourceId: "t1" }, { resourceType: "bad type", resourceId: "x" }, "junk"]), [{ type: "TASK", id: "t1" }]);
  assert.equal(historyRefs([]), undefined);
  const request = prepareWorkflowAssistantRequest({ model: "m", reasoningEffort: "low", maxOutputTokens: 1, organizationId: "o", actorId: "u", sources: [], history });
  const conversation = JSON.parse(request.input).conversation;
  assert.deepEqual(conversation[1].refs, [{ type: "QUOTE", id: "q12" }]);
  assert.equal(JSON.stringify(conversation).includes("Hemligt"), false);
});

test("routing: the chat stays on its own model, also for a request that proposes (2026-12-09: lower cost)", () => {
  assert.equal(chatTaskKind({ question: "Skapa en arbetsorder för centralen", hasTools: true, hasSources: false, proposalsOffered: true }), "WORKFLOW_SEARCH");
  assert.equal(chatTaskKind({ question: "Skapa en arbetsorder för centralen", hasTools: true, hasSources: false, proposalsOffered: false }), "WORKFLOW_SEARCH");
  assert.equal(chatTaskKind({ question: "Vilka dokument finns för kunden?", hasTools: true, hasSources: false, proposalsOffered: false }), "WORKFLOW_SEARCH", "documents are only names");
  assert.equal(chatTaskKind({ question: "Vad betyder JFB?", hasTools: false, hasSources: false, proposalsOffered: false }), "SIMPLE_CHAT");
  assert.equal(chatTaskKind({ question: "Lägg till material", hasTools: true, hasSources: false, proposalsOffered: true, fixed: true }), "WORKFLOW_SEARCH", "a photo, tip, summary or form keeps its route");
});

test("measurement per answer: turns, calls, the definitions' size, cached tokens and time to first text – never the question", () => {
  const selection = select("Hur många öppna arbetsordrar har vi per kund?");
  const data = answerMeasurement({
    calls: [{ name: "get_task", ok: true, preloaded: true }, { name: FIND_TOOLS, ok: true }, { name: "count_work", ok: true }, { name: "list_quotes", ok: false }],
    definitions: selection.definitions, loaded: ["list_quotes"], deferredCount: selection.deferred.length, turns: 4,
    usage: { inputTokens: 8_000, cachedInputTokens: 6_000, outputTokens: 300 }, taskKind: "WORKFLOW_SEARCH", model: "gpt-5.6-luna",
    startedAt: 1_000, firstTextAt: 2_500, finishedAt: 4_000, knowledge: "k1", historyMessages: 3,
  });
  assert.equal(data.turns, 4);
  assert.equal(data.toolCalls, 2, "the model's own calls; the preload and find_tools apart");
  assert.equal(data.refusedCalls, 1);
  assert.equal(data.preloadedCalls, 1);
  assert.equal(data.findToolsCalls, 1);
  assert.equal(data.toolDefinitions.chars, toolDefinitionsSize(selection.definitions).chars);
  assert.equal(data.cachedShare, 0.75);
  assert.equal(data.firstTextMs, 1_500);
  assert.equal(data.totalMs, 3_000);
  assert.equal(data.answeredBy, "model");
  assert.equal(JSON.stringify(data).includes("per kund"), false);
  assert.equal(answerMeasurement({ calls: [], definitions: [], deferredCount: 0, usage: { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 }, taskKind: "SIMPLE_CHAT", model: "m", startedAt: 0, finishedAt: 10, knowledge: "k", historyMessages: 1 }).firstTextMs, 10, "without streaming the whole answer is the first text");
});

// The questions live with the QA scripts, which Community does not ship: there the test is skipped.
test("the 30 baseline questions: fixed, Swedish, every module, and each gets the tools a good answer needs (sent or one find_tools away)", { skip: !existsSync("scripts/qa/ai-baseline-questions.json") }, () => {
  const baseline = JSON.parse(readFileSync("scripts/qa/ai-baseline-questions.json", "utf8")) as { questions: { id: string; module: string; question: string; view?: string; expect: { tools: string[]; proposal?: boolean; refused?: boolean } }[] };
  const questions = baseline.questions;
  assert.equal(questions.length, 30);
  assert.equal(new Set(questions.map((item) => item.id)).size, 30);
  assert.equal(new Set(questions.map((item) => item.question)).size, 30);
  for (const area of ["arbetsordrar", "driftronder", "underhåll", "offerter", "tid", "kunder", "projekt", "avvikelser", "agenter", "hjälp", "fakturering", "statistik"])
    assert.ok(questions.some((item) => item.module === area), area);
  let chars = 0;
  for (const item of questions) {
    for (const tool of item.expect.tools) assert.ok(tool in TOOL_CATALOG || tool in CHAT_PROPOSAL_DEFINITIONS, `${item.id}: ${tool}`);
    const selection = select(item.question, { view: item.view });
    chars += toolDefinitionsSize(selection.definitions).chars;
    if (item.expect.proposal) assert.equal(selection.proposals, true, `${item.id} gets its proposal tools`);
    const sent = names(selection.definitions);
    if (item.expect.tools.length) assert.ok(item.expect.tools.some((tool) => sent.includes(tool) || names(findTools(item.question, selection.deferred)).includes(tool)), `${item.id}: ${item.expect.tools.join(", ")}`);
  }
  // On average far less than before, also with the work requests' proposal tools.
  assert.ok(chars / questions.length < BEFORE.chars * 0.5, `average ${Math.round(chars / questions.length)} chars against ${BEFORE.chars}`);
});

test("#64: a machine with a yearly check is maintenance – Underhåll's tools come along and the agent tool says it is a plan", () => {
  const chosen = select("Lägg upp en kraftstation med en motor som del och en årlig kontroll i mars", { workRequest: true });
  assert.ok(chosen.groups.includes("maintenance"), chosen.groups.join(", "));
  assert.ok(names(chosen.definitions).includes("list_maintenance_parts"));
  assert.match(CHAT_PROPOSAL_DEFINITIONS.propose_agent_mission.description, /underhållsplan[^.]*create_maintenance_plan/);
  assert.ok(TOOL_CATALOG.create_maintenance_plan && TOOL_CATALOG.create_maintenance_part);
});
