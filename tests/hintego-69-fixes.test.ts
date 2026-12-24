// HINTEGO ai, ärende #69, granskningen 2026-12-23: ett prov per rättning (numren är granskningens). Rena funktioner; det som behöver
// databasen står i tests/hintego-69-chat.integration.ts.
import assert from "node:assert/strict";
import test from "node:test";
import { AliasMap } from "../lib/ai/alias";
import { plainAnswer } from "../lib/ai/answer-words";
import { isCancel, openAssignment, setsUpMaintenance } from "../lib/ai/assignment";
import { namesMachinery } from "../lib/ai/chat-card";
import { assistantToolDefinitions, createAssistantToolRunner } from "../lib/ai/assistant-tools";
import { planAnswer } from "../lib/ai/assistant-rules";
import { intervalNote, planStepExtras } from "../lib/ai/card-check";
import { CHAT_PROPOSAL_DEFINITIONS, chatProposalInput, chatProposalSummary } from "../lib/ai/chat-proposals";
import { checkProposalInput, personChoiceProblem, similarCustomers, weekdayNamed, weekdayProblem } from "../lib/ai/proposal-input";
import type { AiSharingPolicy } from "../lib/ai/sharing-policy";
import type { ToolLoopRequest } from "../lib/ai/structured-provider";
import { selectAssistantTools } from "../lib/ai/tool-selection";
import { claimsProposal, NOTHING_PROPOSED, NOTHING_PROPOSED_NOTE, prepareWorkflowAssistantRequest, PROPOSAL_INSTRUCTION } from "../lib/ai/workflow-assistant";
import { CHAT_PARALLEL_CALLS } from "../lib/agent-runs/limits";
import { makeToolTurn, runToolLoop, type ModelCallResult, type ToolTurnModel } from "../lib/agent-runs/turn";
import { swedishInstant, swedishWeekdayDates, toSwedishIso } from "../lib/swedish-time";
import { actionLines } from "../lib/tools/field-labels";

const policy = { enabled: true, shareChatContent: true, shareConversationHistory: true, shareCustomers: true, shareDocuments: true, shareWork: true, shareControls: true, shareMachines: true, allowedModules: [], pausedByOperator: false,
  abilities: { chatProposals: true, moreToolCalls: true, riskTogether: true, teamOverview: true } } as unknown as AiSharingPolicy;
// Wednesday 23 December 2026, 17:00 in Sweden: the day of the review.
const wednesday = new Date("2026-12-23T16:00:00Z");

// ---------- 1. Tid: svensk tid in och ut, sommar och vinter ----------
test("1. a clock time reaches the model as Swedish time and is written back as Swedish time, summer and winter", async () => {
  assert.equal(toSwedishIso("2026-12-23T06:00:00.000Z"), "2026-12-23T07:00+01:00", "winter: 06:00Z is seven in Sweden");
  assert.equal(toSwedishIso("2026-07-01T05:00:00Z"), "2026-07-01T07:00+02:00", "summer: 05:00Z is seven in Sweden");
  assert.equal(swedishInstant("2026-12-23T07:00")?.toISOString(), "2026-12-23T06:00:00.000Z");
  assert.equal(swedishInstant("2026-07-01T07:00")?.toISOString(), "2026-07-01T05:00:00.000Z");
  assert.equal(swedishInstant("2026-07-01T07:00:00+02:00")?.toISOString(), "2026-07-01T05:00:00.000Z", "an offset is taken as it stands");
  assert.equal(swedishInstant("2026-03-29T02:30"), null, "a clock time that never happens is refused, not moved an hour");
  // What a tool returns: the model never sees UTC.
  const runner = createAssistantToolRunner({ policy, alias: new AliasMap(), run: async () => ({ entries: [{ id: "e1", startedAt: "2026-12-23T06:00:00.000Z", endedAt: "2026-12-23T07:00:00.000Z", note: null, taskId: "t1", taskTitle: "Belysning" }], totalDurationSec: 3600, timeTypes: [] }) });
  const read = JSON.parse(await runner.callTool("list_time_entries", JSON.stringify({ from: "2026-12-23", to: "2026-12-23" }))).data;
  assert.deepEqual(read.entries[0], { id: "e1", startedAt: "2026-12-23T07:00+01:00", endedAt: "2026-12-23T08:00+01:00", taskId: "t1", taskTitle: "Belysning" });
  // What the model writes: Swedish time, saved as the right instant – also for a booking and a reported time.
  const corrected = checkProposalInput("correct_time_entry", JSON.stringify({ timeEntryId: "e1", startedAt: "2026-12-23T06:00", endedAt: "2026-12-23T08:00", reason: "Skrev fel" }));
  assert.deepEqual(corrected, { ok: true, input: { timeEntryId: "e1", startedAt: "2026-12-23T05:00:00.000Z", endedAt: "2026-12-23T07:00:00.000Z", reason: "Skrev fel" } });
  const booked = checkProposalInput("create_planned_activity", JSON.stringify({ title: "Service", startsAt: "2026-07-01T07:00", endsAt: "2026-07-01T09:30" }));
  assert.equal(booked.ok && booked.input.startsAt, "2026-07-01T05:00:00.000Z", "summer time: two hours from UTC");
  assert.equal(booked.ok && booked.input.endsAt, "2026-07-01T07:30:00.000Z");
  const never = checkProposalInput("create_planned_activity", JSON.stringify({ title: "Service", startsAt: "2026-03-29T02:30", endsAt: "2026-03-29T04:00" }));
  assert.equal(never.ok, false);
  assert.match(!never.ok ? never.problems.join(" ") : "", /”Börjar” \(startsAt\) ska vara ett klockslag i svensk tid/);
  // The note the model reads after Godkänn, and the card: 07:00–08:00, never 06:00–07:00.
  assert.equal(chatProposalSummary("TIME_ENTRY", { startedAt: "2026-12-23T06:00:00.000Z", endedAt: "2026-12-23T07:00:00.000Z" }), "Tidpost 2026-12-23T07:00+01:00 – 2026-12-23T08:00+01:00 (svensk tid).");
  assert.deepEqual(actionLines({ startedAt: "2026-12-23T05:00:00.000Z", endedAt: "2026-12-23T07:00:00.000Z" }, null).map((line) => `${line.label}: ${line.to}`), ["Började: ons 23 dec. 06:00", "Slutade: ons 23 dec. 08:00"]);
  assert.match(CHAT_PROPOSAL_DEFINITIONS.propose_time_entry.description, /svensk tid, skrivet ÅÅÅÅ-MM-DDTHH:MM utan Z/);
});

// ---------- 2. Rätta tid: verktygen följer med en rättelse, och ingen frågas efter ett id ----------
test("2. a correction right after a saved time gets the tools to change it, the newest entries first, and nobody is asked for an id", async () => {
  const read = assistantToolDefinitions(policy);
  const proposals = Object.values(CHAT_PROPOSAL_DEFINITIONS);
  const plain = selectAssistantTools({ read, proposals, question: "det skulle vara 6-8, jag skrev fel", recentUser: ["7-8 i dag på belysningen"] });
  assert.equal(plain.proposals, false, "by its words alone the correction gets no proposal tool, so the answer could change nothing");
  const after = selectAssistantTools({ read, proposals, question: "det skulle vara 6-8, jag skrev fel", recentUser: ["7-8 i dag på belysningen"], after: [chatProposalSummary("TIME_ENTRY", { startedAt: "2026-12-23T06:00:00.000Z", endedAt: "2026-12-23T07:00:00.000Z" })] });
  const sent = after.definitions.map((tool) => tool.name);
  for (const name of ["propose_action", "propose_time_entry", "list_time_entries"]) assert.ok(sent.includes(name), `${name} goes with the correction`);
  assert.match(CHAT_PROPOSAL_DEFINITIONS.propose_action.description, /correct_time_entry[^.]*timeEntryId – ur notes i conversation/);
  assert.match(CHAT_PROPOSAL_DEFINITIONS.propose_action.description, /Be aldrig personen om ett id/);
  assert.match(PROPOSAL_INSTRUCTION, /Det skulle vara 6–8, jag skrev fel[^]*?Är tiden sparad[^.]*correct_time_entry/);
  assert.match(PROPOSAL_INSTRUCTION, /väntar tidförslaget fortfarande \(notes\) lägger du ett nytt propose_time_entry/);
  // A long list keeps the latest entries (before: the first twelve as they came, the rest "… och N till").
  const entries = Array.from({ length: 40 }, (_, index) => ({ id: `e${index}`, startedAt: new Date(Date.UTC(2026, 10, 1 + index, 6)).toISOString(), endedAt: new Date(Date.UTC(2026, 10, 1 + index, 7)).toISOString(), taskId: "t", taskTitle: "Jobb" }));
  const runner = createAssistantToolRunner({ policy, alias: new AliasMap(), run: async () => ({ entries, totalDurationSec: 0, timeTypes: [] }) });
  const listed = JSON.parse(await runner.callTool("list_time_entries", "{}")).data.entries as ({ id: string } | string)[];
  assert.equal((listed[0] as { id: string }).id, "e39", "the newest first");
  assert.equal(listed.length, 31);
  assert.equal(listed.at(-1), "… och 10 till");
});

// ---------- 3. Avvikelsens kategori väljer personen ----------
test("3. a deviation's category is the person's own choice: without their word the model is told to ask, and the card says it in Swedish", () => {
  const input = { title: "Skadad kabel", description: "Kabeln vid centralen är skadad.", category: "IMMEDIATE" };
  assert.match(personChoiceProblem("create_deviation", input, ["Rapportera en avvikelse: skadad kabel vid centralen"]) ?? "", /väljer personen själv[^.]*\. Lägg inget förslag nu: fråga personen om det ska vara Omedelbar åtgärd \(IMMEDIATE\) eller Rutinöversyn \(ROUTINE\)/);
  assert.equal(personChoiceProblem("create_deviation", input, ["Rapportera en avvikelse: skadad kabel, det måste åtgärdas omedelbart"]), null);
  assert.match(personChoiceProblem("create_deviation", input, ["ta det i rutinöversynen"]) ?? "", /personen har valt Rutinöversyn \(ROUTINE\)/);
  const refused = checkProposalInput("create_deviation", JSON.stringify(input), { userTexts: ["Rapportera en avvikelse: skadad kabel"] });
  assert.equal(refused.ok, false);
  const chosen = checkProposalInput("create_deviation", JSON.stringify({ ...input, category: "ROUTINE" }), { userTexts: ["rutin", "Rapportera en avvikelse: skadad kabel"] });
  assert.equal(chosen.ok, true);
  assert.deepEqual(actionLines(input, null).at(-1), { label: "Kategori", to: "Omedelbar åtgärd" });
  assert.equal(personChoiceProblem("update_task", { taskId: "t", status: "PLANNED" }, []), null, "only the fields that are the person's own choice");
});

// ---------- 4. "Svaret blev för långt": en tur som slår i taket görs om en gång ----------
type Step = { cut?: boolean; calls?: { name: string; callId: string; argumentsJson: string }[]; answer?: string; output?: number };
function scripted(steps: Step[]) {
  const log: { effort: string; maxOutputTokens: number; parallel: boolean }[] = [];
  const model: ToolTurnModel = {
    firstInput: (request) => [{ role: "user", content: request.input }],
    async call<T>(request: ToolLoopRequest<T>, _input: unknown[], options: { toolChoice: "auto" | "none"; parallel?: boolean }): Promise<ModelCallResult<T>> {
      const next = steps[log.length]!;
      log.push({ effort: request.reasoningEffort, maxOutputTokens: request.maxOutputTokens, parallel: options.parallel === true });
      const usage = { inputTokens: 5_000, cachedInputTokens: 4_000, outputTokens: next.output ?? 300 };
      if (next.cut) throw Object.assign(new Error("Svaret blev för långt för AI-modellens gräns och avbröts."), { code: "incomplete_max_output_tokens", usage });
      const calls = options.toolChoice === "none" ? [] : next.calls ?? [];
      return { providerResponseId: `r${log.length}`, usage, calls, carry: calls, answer: () => ({ answer: next.answer ?? "Klart.", citations: [] }) as T, streamed: false };
    },
    resultItem: (callId, output) => ({ type: "function_call_output", call_id: callId, output }),
  };
  return { log, turn: makeToolTurn(model) };
}
const loopRequest = (over: Partial<ToolLoopRequest<unknown>> = {}): ToolLoopRequest<unknown> => ({ model: "m", reasoningEffort: "medium", maxOutputTokens: 4_000, instructions: "i", input: "q", schema: {} as never, schemaName: "s", tools: [], maxToolCalls: 8,
  callTool: async () => "{}", tokenBudget: { inputTokens: 200_000, outputTokens: 20_000, outputPerTurn: 4_000, toolResultTokens: 2_000 }, ...over });
test("4. a turn that is cut off by the output limit is made once more with low effort, counted, instead of failing the answer", async () => {
  const card = [{ name: "propose_card", callId: "c1", argumentsJson: "{}" }];
  const first = scripted([{ calls: [{ name: "list_maintenance_parts", callId: "c0", argumentsJson: "{}" }] }, { cut: true, output: 4_000 }, { calls: card }, { answer: "Kortet väntar på ditt Godkänn." }]);
  const done = await runToolLoop(first.turn, loopRequest());
  assert.deepEqual(first.log.map((item) => item.effort), ["medium", "medium", "low", "medium"], "only the cut turn is made again, with low effort");
  assert.equal(done.usage.outputTokens, 300 + 4_000 + 300 + 300, "what the cut turn used is part of the answer's usage");
  assert.equal(done.usage.inputTokens, 20_000);
  assert.ok(first.log.every((item) => item.maxOutputTokens === 4_000), "every turn has the route's own limit, not a seventh of the answer's");
  // Twice in one answer is a real fault: it fails as before, with the reason the person reads.
  const twice = scripted([{ cut: true }, { cut: true }]);
  await assert.rejects(() => runToolLoop(twice.turn, loopRequest()), /för långt/);
  // Low effort has nothing to lower, and without room left in the answer's budget nothing is made again.
  await assert.rejects(() => runToolLoop(scripted([{ cut: true }]).turn, loopRequest({ reasoningEffort: "low" })), /för långt/);
  await assert.rejects(() => runToolLoop(scripted([{ cut: true, output: 4_000 }]).turn, loopRequest({ tokenBudget: { inputTokens: 200_000, outputTokens: 9_000, outputPerTurn: 4_000, toolResultTokens: 2_000 } })), /för långt/);
  assert.ok(first.log.every((item) => item.parallel === CHAT_PARALLEL_CALLS));
});

// ---------- 5. Sök före skapande av kund ----------
test("5. a customer with a similar name is found before a new one is proposed", () => {
  const register = [{ id: "c1", name: "PLATS-PROV 114226 Brf Lärkan", company: "" }, { id: "c2", name: "Lärkans El AB", company: "" }, { id: "c3", name: "Anna Berg", company: "Brf Lärkan" }, { id: "c1", name: "PLATS-PROV 114226 Brf Lärkan" }];
  assert.deepEqual(similarCustomers({ name: "Brf Lärkan" }, register).map((row) => row.id), ["c1", "c3"], "the name as whole words in the other's name or company, each customer once");
  assert.deepEqual(similarCustomers({ name: "Brf Lärkan Södra" }, [{ id: "c4", name: "Brf Lärkan" }]).map((row) => row.id), ["c4"], "also when the new name is the longer one");
  assert.deepEqual(similarCustomers({ name: "Elbolaget" }, register), []);
  assert.deepEqual(similarCustomers({ name: "AB" }, register), [], "too short a name says nothing");

});

// ---------- 6. En veckodag räknas av servern ----------
test("6. a weekday means the coming such day, counted by the server – never today", () => {
  const days = swedishWeekdayDates(wednesday);
  assert.equal(days.coming.onsdag, "2026-12-30", "said on a Wednesday, 'på onsdag' is next week's");
  assert.equal(days.coming.torsdag, "2026-12-24");
  assert.equal(days.past.onsdag, "2026-12-16");
  assert.deepEqual(weekdayNamed("sätt klart senast på onsdag i stället", { now: wednesday }), { weekday: "onsdag", day: "2026-12-30" });
  assert.deepEqual(weekdayNamed("jag jobbade 7-11 i måndags", { now: wednesday, past: true }), { weekday: "måndag", day: "2026-12-21" });
  assert.deepEqual(weekdayNamed("skriv tid 7-11 på onsdag", { now: wednesday, past: true }), { weekday: "onsdag", day: "2026-12-23" }, "time that has been: today counts");
  for (const text of ["varje onsdag", "byt filter på onsdagar", "flytta från måndag till onsdag", "på onsdag nästa vecka", "onsdag den 6 januari", "klart 30/12", "i morgon"]) assert.equal(weekdayNamed(text, { now: wednesday }), null, text);
  // The model's own counting (today) is refused with the right day; the right day passes.
  const wrong = weekdayProblem(["sätt klart senast på onsdag i stället"], { taskId: "t1", dueDate: "2026-12-23" }, { now: wednesday });
  assert.match(wrong ?? "", /Personen skrev onsdag: det är onsdag 2026-12-30 \(i dag är onsdag 2026-12-23\), inte 2026-12-23/);
  assert.equal(weekdayProblem(["sätt klart senast på onsdag i stället"], { taskId: "t1", dueDate: "2026-12-30" }, { now: wednesday }), null);
  assert.equal(weekdayProblem(["den 4 januari i stället", "Skapa en arbetsorder på fredag"], { dueDate: "2027-01-04" }, { now: wednesday }), null, "the newest words about a day decide");
  assert.equal(weekdayProblem(["ja", "Skapa en arbetsorder: byta lampa på fredag"], { title: "Byta lampa", dueDate: "2026-12-25" }, { now: wednesday }), null);
  const refused = checkProposalInput("update_task", JSON.stringify({ taskId: "t1", dueDate: "2026-12-23" }), { userTexts: ["sätt klart senast på onsdag i stället"], now: wednesday });
  assert.equal(refused.ok, false);
  // The model looks the day up, and the card shows the weekday.
  const input = JSON.parse(prepareWorkflowAssistantRequest({ model: "m", reasoningEffort: "low", maxOutputTokens: 1, organizationId: "o", actorId: "u", sources: [], history: [{ role: "USER", content: "på onsdag" }], now: wednesday }).input);
  assert.equal(input.today.coming.onsdag, "2026-12-30");
  assert.deepEqual(actionLines({ dueDate: "2026-12-30" }, { dueDate: "2026-12-28" }), [{ label: "Klart senast", from: "mån 28 dec. 2026", to: "ons 30 dec. 2026" }]);
});

// ---------- 8. Avbryt ----------
test("8. 'avbryt' is the person's own decision, read by rule, and ends the assignment", () => {
  for (const text of ["avbryt", "Avbryt.", "nej, avbryt", "avbryt förslaget", "glöm det", "strunta i det", "ta bort förslaget"]) assert.equal(isCancel(text), true, text);
  for (const text of ["avbryt arbetsordern 12", "kan man avbryta en rond?", "nej"]) assert.equal(isCancel(text), false, text);
  assert.equal(openAssignment([{ role: "USER", content: "Skapa en arbetsorder" }, { role: "ASSISTANT", content: "Förslaget väntar." }, { role: "USER", content: "avbryt förslaget" }]), null);
  assert.match(PROPOSAL_INSTRUCTION, /säg aldrig att du har avbrutit det/);
});

// ---------- 9. Offert utan projekt; aldrig ett verktygsnamn ----------
test("9. a quote needs no project, and the answer never shows a tool's name or a source key", () => {
  const quote = chatProposalInput.propose_quote.parse({ projectId: null, customerId: "c1", title: "LED-armaturer", description: "", lines: [{ kind: "MATERIAL", name: "LED-armatur", quantity: "10", unit: "st" }, { kind: "LABOUR", name: "Arbete", quantity: "6", unit: "h" }] });
  assert.equal(quote.projectId, null);
  assert.equal(quote.lines.length, 2);
  assert.match(CHAT_PROPOSAL_DEFINITIONS.propose_quote.description, /Utan projekt \(projectId null\)/);
  assert.equal(plainAnswer("Jag kan inte skapa offerten ännu, för propose_quote behöver ett projekt."), "Jag kan inte skapa offerten ännu, för offertförslaget behöver ett projekt.");
  assert.equal(plainAnswer("Använd `create_planned_activity` eller update_task."), "Använd planera aktivitet eller ändra uppgift.");
  assert.equal(plainAnswer("Planen är skapad (source-7).\nKälla: source-7, source-8"), "Planen är skapad.");
  assert.equal(plainAnswer("Fläkten F1 står i drift [source-12] och är märkt QA_F1."), "Fläkten F1 står i drift och är märkt QA_F1.", "a marking with an underscore is no tool");
});

// ---------- 10. "Vilka kunder har jag?" ----------
test("10. a list is asked for in many ways, and a Swedish word edge is written out", () => {
  for (const question of ["Vilka kunder har jag?", "Vilka är mina kunder?", "vilka kunder har vi", "Mina kunder", "kunder", "Visa alla kunder", "lista våra kunder", "Vilka kunder finns det?", "Vilka kunder är registrerade?"]) {
    const plan = planAnswer(question);
    assert.equal(plan.kind === "tool" && plan.tool, "list_customers", question);
  }
  const counted = planAnswer("Hur många kunder har jag?");
  assert.equal(counted.kind === "tool" && counted.heading, "Antal kunder");
  for (const question of ["Vilka offerter är öppna?", "Vilka offerter har vi?", "Mina offerter", "offerter"]) {
    const plan = planAnswer(question);
    assert.equal(plan.kind === "tool" && plan.tool, "list_quotes", question);
    assert.deepEqual(plan.kind === "tool" && plan.input, { status: "open" }, question);
  }
  const mine = planAnswer("Vilka arbetsordrar har jag?");
  assert.equal(mine.kind === "tool" && mine.tool, "list_my_work");
  // Still a search for a name, and still a town.
  assert.equal(planAnswer("kund Elkraft").kind, "lookup");
  const town = planAnswer("vilka kunder har vi i Vetlanda");
  assert.deepEqual(town.kind === "tool" && town.input, { query: "vetlanda", limit: 25 });
});

// ---------- 11. Det personen gör själv ----------
test("11. completing and signing is said to be the person's own, and reporting time without AI says where it is done", () => {
  for (const question of ["Färdigställ och signera min senaste arbetsorder", "Signera arbetsordern", "kan du färdigställa den", "Slutför jobbet"]) assert.deepEqual(planAnswer(question), { kind: "self", what: "complete" }, question);
  assert.deepEqual(planAnswer("Rapportera 2 timmar på belysningen i trapphuset"), { kind: "action", what: "time" }, "before: the list of time already reported");
  assert.deepEqual(planAnswer("skriv tid 7-11 på centralbytet"), { kind: "action", what: "time" });
  assert.equal(planAnswer("Min rapporterade tid den här veckan").kind, "tool", "a question about reported time is still answered with it");
});

// ---------- 12 och 13. Kortets ord, hela intervallet och vems intervallet är ----------
test("12–13. a changed interval is shown whole, and the model is told whose it is", () => {
  const before = { every: 3, unit: "MONTH" };
  const own = planStepExtras("update_maintenance_plan", { planId: "p1", every: 6 }, actionLines({ planId: "p1", every: 6 }, before), ["gör det var sjätte månad i stället"], before);
  assert.deepEqual(own.lines, [{ label: "Intervall", from: "Var 3:e månad", to: "Var 6:e månad" }], "never 'Intervall: 6'");
  assert.equal(own.aiInterval, undefined, "the person named it");
  assert.equal(intervalNote({ tool: "update_maintenance_plan", lines: own.lines }), " Intervallet har personen själv angett: återge det som det är, utan att säga vems förslag det är.");
  const guessed = planStepExtras("create_maintenance_plan", { partId: "x", name: "Smörjning", every: 6, unit: "MONTH" }, actionLines({ name: "Smörjning", every: 6, unit: "MONTH" }, null), ["lägg upp motorn med service"]);
  assert.match(intervalNote({ steps: [{ tool: "create_maintenance_part", lines: [] }, { tool: "create_maintenance_plan", lines: guessed.lines, aiInterval: guessed.aiInterval }] }), /det är ditt eget förslag ur allmän kunskap/);
  assert.equal(intervalNote({ tool: "update_task", lines: [] }), "");
  assert.doesNotMatch(PROPOSAL_INSTRUCTION, /Intervallet är mitt förslag – ändra det/, "the example no longer says it whatever the person wrote");
});

// ---------- 14. Kostnad och det som inte är delat ----------
test("14. a tool's answer carries no empty fields and Workflow's own words, and what is not shared is said", async () => {
  const runner = createAssistantToolRunner({ policy, alias: new AliasMap(), run: async () => ({ parts: [{ id: "p1", name: "Fläkt", marking: "", status: "IN_SERVICE", partType: null, notes: "", openItems: 0, parentId: null }] }) });
  const text = await runner.callTool("list_maintenance_parts", JSON.stringify({ query: "fläkt" }));
  assert.deepEqual(JSON.parse(text).data.parts[0], { id: "p1", name: "Fläkt", status: "I drift", openItems: 0 });
  // Written back in the same words, it is the code again.
  const made = checkProposalInput("create_maintenance_part", JSON.stringify({ name: "Motor", parentId: "p1", status: "I drift" }));
  assert.equal(made.ok && made.input.status, "IN_SERVICE");
  const request = prepareWorkflowAssistantRequest({ model: "m", reasoningEffort: "low", maxOutputTokens: 1, organizationId: "o", actorId: "u", sources: [], history: [{ role: "USER", content: "Skapa en arbetsorder hos Brf Lärkan" }], notShared: ["kunder"] });
  assert.deepEqual(JSON.parse(request.input).notShared, ["kunder"]);
  assert.match(request.instructions, /notShared i indatan är det företagets admin har valt att inte dela med dig/);
  assert.match(request.instructions, /Föreslå aldrig att skapa en kund eller annan post för att du inte ser den/);
  const shared = prepareWorkflowAssistantRequest({ model: "m", reasoningEffort: "low", maxOutputTokens: 1, organizationId: "o", actorId: "u", sources: [], history: [{ role: "USER", content: "Hej" }], notShared: [] });
  assert.equal("notShared" in JSON.parse(shared.input), false);
});

// ---------- Det som proven mot Azure visade (2026-12-23) ----------
test("Azure 1. the words of Underhåll are one list: the tools, the reads beforehand and the card follow the same words", () => {
  const question = "Lägg upp fläkten QA Granskning F12 hos Brf Lärkan och byt filter på den var tredje månad";
  assert.equal(namesMachinery(question), true, "before: 'fläkt' and 'filter' gave none of Underhåll's tools, and the answer spent eight turns finding them");
  const selection = selectAssistantTools({ read: assistantToolDefinitions(policy), proposals: Object.values(CHAT_PROPOSAL_DEFINITIONS), question, workRequest: true, assignment: [question] });
  for (const name of ["list_maintenance_parts", "list_maintenance_places", "get_maintenance_part", "propose_card"]) assert.ok(selection.definitions.some((tool) => tool.name === name), name);
  assert.equal(setsUpMaintenance({ texts: [question], indexes: [0], continues: false, photo: false }), true, "the places and machines are read before the model is asked");
  assert.equal(setsUpMaintenance({ texts: ["Skapa en arbetsorder: byta lampa"], indexes: [0], continues: false, photo: false }), false);
});

test("Azure 2. the tools stay through a conversation, and a time said in passing is a time report", () => {
  const read = assistantToolDefinitions(policy);
  const proposals = Object.values(CHAT_PROPOSAL_DEFINITIONS);
  const names = (input: Parameters<typeof selectAssistantTools>[0]) => selectAssistantTools(input).definitions.map((tool) => tool.name).join(",");
  const earlier = ["Skapa en arbetsorder QA: byta belysning", "ändra den till måndag i stället"];
  const second = names({ read, proposals, question: earlier[1]!, conversation: [earlier[0]!], recentUser: [earlier[0]!] });
  const third = names({ read, proposals, question: "och lägg till kunden", conversation: earlier, recentUser: earlier });
  assert.ok(third.startsWith(second.replace(/,propose_.*/, "")), "what an earlier message brought in is still sent, in the same order (the provider reads the tools before the instructions)");
  assert.ok(third.includes("propose_work_order"));
  const said = selectAssistantTools({ read, proposals, question: "jag jobbade 13-14 i går på QA Granskning A3" });
  for (const name of ["propose_time_entry", "list_time_entries"]) assert.ok(said.definitions.some((tool) => tool.name === name), name);
  assert.deepEqual(planAnswer("Lägg upp kunden Lärkan"), { kind: "action", what: "customer" }, "before: a word search for the whole sentence");
});

test("Azure 3. the last call is the proposal's, and no limit is named to the person", async () => {
  const ran: string[] = [];
  const runner = createAssistantToolRunner({ policy, alias: new AliasMap(), maxCalls: 3, keepLastForProposal: true, run: async (name) => { ran.push(name); return {}; },
    proposer: { allowed: ["propose_card"], handle: async () => ({ status: "pending", proposal: { id: "p1", kind: "CARD", summary: "" }, note: "" }) } });
  await runner.callTool("search", JSON.stringify({ query: "fläkt" }));
  await runner.callTool("get_customer", JSON.stringify({ customerId: "c1" }));
  const kept = await runner.callTool("list_my_work", "{}");
  assert.match(kept, /Ett anrop återstår, och det är förslagets[^]*Nämn aldrig verktyg eller gränser för personen/);
  assert.deepEqual(ran, ["search", "get_customer"], "the read was not run");
  assert.match(await runner.callTool("propose_card", "{}"), /"pending"/, "the proposal still fits");
  assert.match(await runner.callTool("search", "{}"), /Gränsen för verktygsanrop är nådd[^]*Nämn aldrig verktyg eller gränser/);
  // A plain question keeps all its calls for reading.
  const plain = createAssistantToolRunner({ policy, alias: new AliasMap(), maxCalls: 3, run: async () => ({}), proposer: { allowed: ["propose_card"], handle: async () => ({}) } });
  for (let index = 0; index < 3; index += 1) assert.doesNotMatch(await plain.callTool("search", JSON.stringify({ query: "x" })), /återstår/);
});

test("Azure 4. an answer that says a proposal waits without having laid one is put right once, and an unreadable answer is asked for again", async () => {
  assert.equal(claimsProposal("Jag har lagt upp ett kort som skapar motorn. Kortet väntar på ditt Godkänn."), true);
  assert.equal(claimsProposal("Det väntar nu på ditt **Godkänn**."), true);
  assert.equal(claimsProposal("Jag hittar inte fläkten QA Granskning F13 i Workflow, så jag kan inte lägga upp motorn utan att gissa."), false);
  assert.match(NOTHING_PROPOSED, /inget förslag finns\. Anropa förslagsverktyget nu/);
  assert.match(NOTHING_PROPOSED_NOTE, /^Obs: inget förslag blev framtaget/);
  // The loop: the false answer is not given; the model is told, calls the tool and answers again.
  let proposed = false;
  const told: unknown[] = [];
  const steps: Step[] = [{ answer: "Kortet väntar på ditt Godkänn." }, { calls: [{ name: "propose_card", callId: "c1", argumentsJson: "{}" }] }, { answer: "Kortet väntar på ditt Godkänn." }];
  const first = scripted(steps);
  const done = await runToolLoop(first.turn, loopRequest({ reasoningEffort: "low", callTool: async () => { proposed = true; return "{}"; },
    verifyAnswer: (output) => { told.push(output); return !proposed && claimsProposal((output as { answer: string }).answer) ? NOTHING_PROPOSED : null; } }));
  assert.equal(proposed, true);
  assert.equal(done.turns, 3);
  assert.equal(done.usage.outputTokens, 900, "every model call is counted");
  assert.equal(told.length, 1, "asked once: the second answer is given as it is");
  // An empty answer (the schema refuses it) is asked for once more instead of failing the whole answer.
  let asked = 0;
  const model: ToolTurnModel = {
    firstInput: (request) => [{ role: "user", content: request.input }],
    async call<T>(): Promise<ModelCallResult<T>> {
      asked += 1;
      const n = asked;
      return { providerResponseId: `r${n}`, usage: { inputTokens: 1_000, cachedInputTokens: 0, outputTokens: 10 }, calls: [], carry: [], streamed: false,
        answer: () => { if (n === 1) throw new Error("Ett obligatoriskt fält saknas."); return { answer: "Klart.", citations: [] } as T; } };
    },
    resultItem: (callId, output) => ({ type: "function_call_output", call_id: callId, output }),
  };
  const again = await runToolLoop(makeToolTurn(model), loopRequest({ reasoningEffort: "low" }));
  assert.deepEqual([asked, again.usage.inputTokens], [2, 2_000]);
});

test("Azure 5. a plan's text never calls the person's own interval the AI's proposal, and a short reply chooses the category", () => {
  const own = checkProposalInput("create_maintenance_plan", JSON.stringify({ partId: "p", name: "Smörjning", unit: "MONTH", every: 6, description: "Smörjning enligt rutin. Intervall 6 månader är mitt förslag.", startDate: "2027-01-10" }), { userTexts: ["smörj den var sjätte månad"] });
  assert.equal(own.ok && own.input.description, "Smörjning enligt rutin.");
  const guessed = checkProposalInput("create_maintenance_plan", JSON.stringify({ partId: "p", name: "Smörjning", unit: "MONTH", every: 6, description: "Intervall 6 månader är mitt förslag.", startDate: "2027-01-10" }), { userTexts: ["lägg upp motorn med service"] });
  assert.equal(guessed.ok && guessed.input.description, "Intervall 6 månader är mitt förslag.", "an interval the AI chose may say so");
  const deviation = { title: "Skadad kabel", description: "Vid centralen", category: "IMMEDIATE" };
  assert.equal(personChoiceProblem("create_deviation", deviation, ["direkt", "Rapportera en avvikelse: skadad kabel"]), null, "the model's own question offers 'direkt eller rutin'");
  assert.notEqual(personChoiceProblem("create_deviation", deviation, ["Rapportera en avvikelse direkt i appen: skadad kabel"]), null, "in a longer text 'direkt' says nothing about the category");
  assert.match(CHAT_PROPOSAL_DEFINITIONS.propose_work_order.description, /Arbetsordern behöver ingen koppling/);
});

test("the customer the person named is read out of the words, and only what lacks a customer is stopped", async () => {
  const { namedAt, lacksCustomer, readProposalInput } = await import("../lib/ai/proposal-input");
  assert.deepEqual(namedAt(["Lägg upp fläkten QA F31 hos Brf Lärkan och byt filter på den var tredje månad"]), ["Brf Lärkan"]);
  assert.deepEqual(namedAt(["montera sakerna hos brf lärkan", "Skapa en arbetsorder åt Elana på fredag"]), ["brf lärkan", "Elana"]);
  assert.deepEqual(namedAt(["Skapa en arbetsorder: byt filter på pumpen, klart till måndag"]), []);
  assert.equal(lacksCustomer("create_maintenance_part", { name: "Fläkt" }), true);
  assert.equal(lacksCustomer("create_maintenance_part", { name: "Filter" }, { parentId: 1 }), false, "a part follows its machine");
  assert.equal(lacksCustomer("create_work_order", { title: "Byt filter", projectId: "p" }), false);
  assert.equal(lacksCustomer("create_maintenance_plan", { name: "Filterbyte" }), false, "a plan follows its part");
  assert.equal(readProposalInput("create_maintenance_part", { name: "F31", partType: "MACHINE" }).partType, "Maskin");
  assert.equal("partType" in readProposalInput("create_maintenance_part", { name: "F31", partType: "OTHER" }), false);
  assert.equal(readProposalInput("create_maintenance_part", { name: "S1", partType: "PLC" }).partType, "PLC", "the company's own word stays");
});

test("a card's machine points at the place's step with placeId, never as the part it sits in", async () => {
  const { cardStepRefs } = await import("../lib/ai/chat-card");
  const steps = (key: string) => [{ tool: "create_maintenance_place", effect: "create", input: { name: "Kraftstationen" } }, { tool: "create_maintenance_part", effect: "create", input: { name: "Pump", [key]: "@1" } }] as never;
  assert.deepEqual(cardStepRefs(steps("placeId"), 1), { refs: { placeId: 1 } });
  assert.match((cardStepRefs(steps("parentId"), 1) as { error: string }).error, /Skriv @1 i placeId/);
});
