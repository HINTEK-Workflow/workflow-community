// Samma uppdrag genom samtalet (ärende #71, 2026-12-14). The owner's conversation is played again with a faked model: the real
// choice of tools, the real history, the real tool runner, tool loop and check of the card – no AI, no database. The faked model only
// knows what the server gives it: it uses a fact it can read, asks for one it cannot, and writes a step's input from the fields it was told.
import assert from "node:assert/strict";
import { test } from "node:test";
import { makeToolTurn, runToolLoop, type ToolTurnModel } from "../lib/agent-runs/turn";
import { AliasMap } from "../lib/ai/alias";
import { goesOn, assignmentCalls, openAssignment, setsUpMaintenance, settledAnswers } from "../lib/ai/assignment";
import { assistantToolDefinitions, createAssistantToolRunner, preloadedTask } from "../lib/ai/assistant-tools";
import { checkCard, matchingParts } from "../lib/ai/card-check";
import { CARD_MAX_STEPS, multiStepLikely } from "../lib/ai/chat-card";
import { ASSISTANT_CARD_MAX_TOOL_CALLS, ASSISTANT_MAX_CORRECTIONS, CHAT_PROPOSAL_DEFINITIONS, chatProposalInput, chatProposalToolNames, isWorkRequest } from "../lib/ai/chat-proposals";
import { checkProposalInput, toolFieldGuide } from "../lib/ai/proposal-input";
import { disabledAiSharingPolicy, type AiSharingPolicy } from "../lib/ai/sharing-policy";
import { withinTokenBudget } from "../lib/ai/structured-provider";
import { selectAssistantTools } from "../lib/ai/tool-selection";
import { compactHistory, prepareWorkflowAssistantRequest, type AssistantHistoryItem } from "../lib/ai/workflow-assistant";

type Row = Record<string, unknown>;
type Message = { id: string; role: "USER" | "ASSISTANT"; content: string };
type Step = { tool: string; input: Row };
type Facts = Record<string, string>;
/** What a case's person needs done, as the faked model understands it: the facts it looks for and the card it builds from them. */
type Work = { facts: Record<string, RegExp>; ask: Record<string, string>; steps: (facts: Facts) => Step[]; photoOnStep?: number };
type Seen = { definitions: string[]; input: Row; results: string[] };

const policy: AiSharingPolicy = { ...disabledAiSharingPolicy, enabled: true, shareChatContent: true, shareWork: true, shareCustomers: true, shareConversationHistory: true };
const NOW = new Date("2026-12-14T09:00:00Z");

/** The faked model. Each call reads the whole input as a model would, and decides from that alone. */
function model(work: Work, log: { rounds: number; seen: Seen[] }): ToolTurnModel {
  return {
    firstInput: (request) => [{ input: JSON.parse(request.input), tools: request.tools }],
    resultItem: (callId, output) => ({ callId, output }),
    call: async (_request, input, options) => {
      log.rounds += 1;
      const { input: asked, tools } = input[0] as { input: Row; tools: { name: string; description: string }[] };
      const results = input.slice(1).flatMap((item) => (item as { output?: string }).output ?? []);
      log.seen.push({ definitions: tools.map((tool) => tool.name), input: asked, results });
      const usage = { inputTokens: 1_000, cachedInputTokens: 0, outputTokens: 100 };
      const answer = (text: string) => ({ providerResponseId: "r", usage, calls: [], carry: [], answer: () => ({ answer: text, citations: [] }) as never, streamed: false });
      const call = (name: string, args: Row) => ({ providerResponseId: "r", usage, calls: [{ name, argumentsJson: JSON.stringify(args), callId: `c${log.rounds}` }], carry: [], answer: () => { throw new Error("no answer"); }, streamed: false });
      if (results.some((result) => result.includes("\"status\":\"pending\""))) return answer("Kortet väntar på ditt Godkänn.");
      // Only the person's own words: the faked model never takes a fact from its own questions.
      const said = (asked.conversation as Message[]).filter((item) => item.role === "USER").map((item) => item.content).join("\n");
      const facts: Facts = {};
      for (const [name, pattern] of Object.entries(work.facts)) { const found = pattern.exec(said); if (found) facts[name] = found[1] ?? found[0]; }
      const missing = Object.keys(work.facts).filter((name) => !facts[name]);
      if (missing.length) return answer(missing.map((name) => work.ask[name]).join(" "));
      if (options.toolChoice === "none") return answer("Jag hann inte ta fram kortet. Vill du att jag försöker igen?");
      const card = tools.find((tool) => tool.name === "propose_card");
      if (!card) return call("find_tools", { query: "flera steg i ett kort" });
      const steps = work.steps(facts).map((step) => ({ tool: step.tool, input: JSON.stringify(step.input) }));
      return call("propose_card", { title: "Lägg upp det som saknas", steps, photoOnStep: work.photoOnStep && (asked.imageAttached || asked.photoKept) ? work.photoOnStep : null });
    },
  };
}

/** One question answered the way lib/api-handlers/ai-chat.ts does it, with the same functions in the same order. */
async function ask(work: Work, talk: Message[], options: { image?: boolean; photoKept?: boolean; backend?: (name: string) => Row; settled?: string[] } = {}) {
  const question = talk[talk.length - 1]!.content;
  const earlier = talk.slice(0, -1).reverse();
  const lastAnswer = earlier.find((item) => item.role === "ASSISTANT")?.content;
  const assignment = openAssignment(talk, new Set(options.settled ?? []));
  const proposals = chatProposalToolNames(policy);
  const selection = selectAssistantTools({ read: assistantToolDefinitions(policy), proposals: proposals.map((name) => CHAT_PROPOSAL_DEFINITIONS[name]), question,
    recentUser: earlier.filter((item) => item.role === "USER").slice(0, 2).map((item) => item.content).reverse(), lastAnswer, workRequest: Boolean(assignment), image: options.image, assignment: assignment?.texts });
  const multiStep = multiStepLikely({ question: assignment?.texts.join("\n") ?? question, cardOffered: selection.definitions.some((tool) => tool.name === "propose_card"), image: Boolean(options.image || assignment?.photo), followUp: earlier.length > 0, lastAnswer });
  const maxCalls = assignmentCalls({ workRequest: isWorkRequest(question) || Boolean(assignment), multiStep, moreToolCalls: true, base: 3 });
  const photoAvailable = Boolean(options.image) || Boolean(options.photoKept && assignment?.photo);
  const cards: Row[] = [];
  const runner = createAssistantToolRunner({
    policy, alias: new AliasMap(), maxCalls, maxCorrections: ASSISTANT_MAX_CORRECTIONS, deferred: selection.deferred,
    run: async (name) => options.backend?.(name) ?? (name === "list_maintenance_places" ? { total: 0, places: [] } : { total: 0, parts: [] }),
    proposer: { allowed: proposals, handle: async (_name, raw, seen) => {
      const parsed = chatProposalInput.propose_card.parse(raw);
      const checked = checkCard(parsed, { known: (id) => seen.has(id), userTexts: talk.filter((item) => item.role === "USER").map((item) => item.content), now: NOW, photoAvailable });
      if (!checked.ok) return { error: checked.error };
      cards.push(checked.payload);
      return { status: "pending", proposal: { id: `p${cards.length}`, kind: "CARD", summary: checked.payload.title } };
    } },
  });
  const beforehand = multiStep && setsUpMaintenance(assignment) ? ["list_maintenance_places", "list_maintenance_parts"] as const : [];
  const fetched = await Promise.all(beforehand.map(async (tool) => ({ tool, data: preloadedTask(await runner.preload(tool, { limit: 60 })) })));
  const prepared = prepareWorkflowAssistantRequest({
    model: "m", reasoningEffort: "low", maxOutputTokens: 1_000, organizationId: "o", actorId: "a", sources: [], now: NOW,
    history: compactHistory(talk.map((item, index): AssistantHistoryItem => ({ role: item.role, content: item.content, ...(assignment?.indexes.includes(index) ? { whole: true } : {}) }))),
    ...(options.image ? { images: ["data:image/jpeg;base64,AAAA"] } : {}), alreadyFetched: fetched, photoKept: photoAvailable && !options.image,
    tools: { definitions: selection.definitions, maxToolCalls: maxCalls + 1 + ASSISTANT_MAX_CORRECTIONS, shownCalls: maxCalls, callTool: runner.callTool, citations: runner.citations, moreTools: runner.moreTools, proposalsAllowed: true },
  });
  const log = { rounds: 0, seen: [] as Seen[] };
  const { tools, onAnswerText: _text, onAnswerReset: _reset, ...plain } = prepared;
  void _text; void _reset;
  const result = await runToolLoop(makeToolTurn(model(work, log)), { ...plain, schema: undefined as never, schemaName: "x", tools: tools!.definitions, maxToolCalls: tools!.maxToolCalls, callTool: tools!.callTool, moreTools: tools!.moreTools });
  return { answer: (result.output as { answer: string }).answer, cards, rounds: log.rounds, calls: runner.calls.filter((call) => !call.preloaded).length, maxCalls, multiStep, assignment, seen: log.seen };
}

/** A whole conversation: each of the person's messages in turn; a photo with the first. */
async function play(work: Work, lines: string[], options: { photo?: boolean; backend?: (name: string) => Row } = {}) {
  const talk: Message[] = [];
  const turns: Awaited<ReturnType<typeof ask>>[] = [];
  for (const [index, line] of lines.entries()) {
    talk.push({ id: `u${index}`, role: "USER", content: options.photo && index === 0 ? `${line}\n[Bild: motor.jpg]` : line });
    const turn = await ask(work, talk, { image: options.photo && index === 0, photoKept: options.photo && index > 0, backend: options.backend });
    turns.push(turn);
    talk.push({ id: `a${index}`, role: "ASSISTANT", content: turn.answer });
  }
  return turns;
}
const stepsOf = (card: Row) => card.steps as { tool: string; input: Row; refs: Row; aiInterval?: unknown }[];

const OWNER_TALK = [
  "Skapa ett återkommande intervall en gång per år för denna hydraulmotor som är till en grindrensare för en vattenkraftstation. Vattenkraftstationen kan kallas Övre stationen.",
  "Ja skapa allt det som saknas", "Det som skall kontrolleras är oljenivå", "Årlig kontroll av oljenivå",
];
const MOTOR: Work = {
  facts: { place: /kallas ([^.\n]+)/, machine: /grindrensare/, part: /hydraulmotor/, every: /en gång per år|årlig/i, what: /oljenivå/ },
  ask: { place: "Vad heter platsen?", machine: "Vilken maskin sitter den på?", part: "Vilken del gäller det?", every: "Hur ofta?", what: "Vad ska kontrolleras?" },
  steps: (facts) => [
    { tool: "create_maintenance_place", input: { name: facts.place } },
    { tool: "create_maintenance_part", input: { name: "Grindrensare", placeId: "@1" } },
    { tool: "create_maintenance_part", input: { name: "Hydraulmotor", parentId: "@2" } },
    // As a model writes it: the interval in years, no first day.
    { tool: "create_maintenance_plan", input: { partId: "@3", name: `Årlig kontroll av ${facts.what}`, unit: "år", every: 1, startDate: null } },
  ],
  photoOnStep: 3,
};

test("#71: the owner's conversation gives one card with the whole structure, the photo and 12 months, and nothing is asked twice", async () => {
  const turns = await play(MOTOR, OWNER_TALK, { photo: true });
  // Only what nobody had said is asked for, until it is said.
  assert.deepEqual(turns.slice(0, 2).map((turn) => turn.answer), ["Vad ska kontrolleras?", "Vad ska kontrolleras?"]);
  for (const turn of turns) assert.doesNotMatch(turn.answer, /platsen|maskin|del gäller|Hur ofta/, "what the person has said is never asked again");
  for (const turn of turns.slice(2)) {
    assert.equal(turn.cards.length, 1, "one card, one Godkänn");
    assert.equal(turn.answer, "Kortet väntar på ditt Godkänn.");
    const steps = stepsOf(turn.cards[0]!);
    assert.deepEqual(steps.map((step) => [step.tool, step.input.name]), [["create_maintenance_place", "Övre stationen"], ["create_maintenance_part", "Grindrensare"], ["create_maintenance_part", "Hydraulmotor"], ["create_maintenance_plan", "Årlig kontroll av oljenivå"]]);
    assert.deepEqual(steps.map((step) => step.refs), [{}, { placeId: 1 }, { parentId: 2 }, { partId: 3 }]);
    assert.deepEqual([steps[3]!.input.unit, steps[3]!.input.every, steps[3]!.input.startDate], ["MONTH", 12, "2026-12-14"]);
    assert.equal(steps[3]!.aiInterval, undefined, "the interval is the person's own");
    assert.deepEqual(turn.cards[0]!.photo, { step: 3 }, "the photo goes on the motor, also two messages later");
    assert.equal(turn.rounds, 2, "one call for the card and the answer: the places and machines were read beforehand");
    assert.equal(turn.calls, 1);
  }
  // The short replies are the same assignment, with the same tools and room as the request.
  for (const turn of turns) { assert.equal(turn.multiStep, true); assert.equal(turn.maxCalls, ASSISTANT_CARD_MAX_TOOL_CALLS); assert.ok(turn.seen[0]!.definitions.includes("propose_card")); }
});

test("#71: what already stands in Workflow is used, and the photo can still follow", async () => {
  const existing = (name: string): Row => name === "list_maintenance_places" ? { total: 1, places: [{ id: "place1", name: "Övre stationen", path: "Övre stationen" }] } : { total: 1, parts: [{ id: "part1", name: "Grindrensare", path: "" }] };
  const work: Work = { ...MOTOR, photoOnStep: 1, steps: (facts) => [
    { tool: "create_maintenance_part", input: { name: "Hydraulmotor", parentId: "part1", placeId: "place1" } },
    { tool: "create_maintenance_plan", input: { partId: "@1", name: `Årlig kontroll av ${facts.what}`, every: 12, unit: "MONTH" } }] };
  const turns = await play(work, OWNER_TALK, { photo: true, backend: existing });
  const steps = stepsOf(turns[3]!.cards[0]!);
  assert.deepEqual(steps[0]!.input, { name: "Hydraulmotor", parentId: "part1" }, "a part follows its machine, so the place is left out");
  assert.deepEqual(turns[3]!.cards[0]!.photo, { step: 1 });
});

test("#71: a project with its work orders is one card, and the end date given in a short reply belongs to it", async () => {
  const work: Work = {
    facts: { project: /projektet ([^\n]+?) med/, due: /(\d{4}-\d{2}-\d{2})/ }, ask: { project: "Vad heter projektet?", due: "När ska projektet vara klart?" },
    steps: (facts) => [{ tool: "create_project", input: { name: facts.project, dueDate: facts.due } }, ...["Dra kabel", "Montera central", "Driftsätt"].map((title) => ({ tool: "create_work_order", input: { title, projectId: "@1" } }))],
  };
  const turns = await play(work, ["Skapa projektet Ombyggnad förskolan med tre arbetsordrar: dra kabel, montera central och driftsätt. Det är bråttom, och det gäller både nya och gamla delen av huset enligt det vi sa på mötet.", "Klart 2027-03-31"]);
  assert.equal(turns[0]!.answer, "När ska projektet vara klart?");
  const steps = stepsOf(turns[1]!.cards[0]!);
  assert.deepEqual(steps.map((step) => step.tool), ["create_project", "create_work_order", "create_work_order", "create_work_order"]);
  assert.deepEqual([steps[0]!.input.name, steps[0]!.input.startDate, steps[0]!.input.dueDate], ["Ombyggnad förskolan", "2026-12-14", "2027-03-31"]);
  assert.ok(steps.slice(1).every((step) => step.refs.projectId === 1));
  assert.deepEqual([turns[1]!.rounds, turns[1]!.calls], [2, 1]);
});

test("#71: a new customer and a quote is one card, and the answer to a question goes on with it", async () => {
  const work: Work = {
    facts: { customer: /kunden ([^\n]+?) och/, title: /gäller ([^\n.]+)/ }, ask: { customer: "Vad heter kunden?", title: "Vad ska offerten gälla?" },
    steps: (facts) => [{ tool: "create_customer", input: { name: facts.customer } }, { tool: "create_quote", input: { title: facts.title, customerId: "@1", lines: [{ kind: "labour", name: "Montage", quantity: 8, unit: "h" }] } }],
  };
  const turns = await play(work, ["Lägg upp kunden Björkdalens Lantbruk och gör en offert", "Den gäller byte av belysning i ladan"]);
  assert.equal(turns[0]!.answer, "Vad ska offerten gälla?");
  assert.equal(turns[1]!.cards.length, 1, JSON.stringify(turns[1]!.seen.at(-1)!.results));
  const steps = stepsOf(turns[1]!.cards[0]!);
  assert.deepEqual(steps.map((step) => [step.tool, step.refs]), [["create_customer", {}], ["create_quote", { customerId: 1 }]]);
  assert.equal((steps[1]!.input.lines as Row[])[0]!.quantity, "8", "the quote wants its amount as text");
});

test("#71: a refused card is corrected in the same answer: every problem at once, no call of the limit, no second card", async () => {
  let tries = 0;
  const work: Work = { ...MOTOR, steps: (facts) => { tries += 1; const steps = MOTOR.steps(facts); return tries > 1 ? steps : [steps[0]!, { ...steps[1]!, input: { placeId: "@1" } }, steps[2]!, { tool: "create_maintenance_plan", input: { partId: "@3", unit: "ibland" } }]; } };
  const turn = (await play(work, [`${OWNER_TALK[0]} Kontrollera oljenivå.`], { photo: true }))[0]!;
  assert.equal(turn.cards.length, 1);
  assert.deepEqual([turn.rounds, turn.calls], [3, 2]);
  const refusal = turn.seen[1]!.results[0]!;
  assert.match(refusal, /Steg 2 \(Skapa maskin eller del\): ”Namn” \(name\) saknas/);
  assert.match(refusal, /Steg 4 .*”Namn” \(name\) saknas; .*\(unit\).* ska vara DAY, WEEK, MONTH, RUN_HOURS/, "all of it at once");
  assert.match(refusal, /create_maintenance_plan\(partId\*, name\*/);
  assert.match(refusal, /Rätta och anropa verktyget igen i samma svar/);
});

test("the runner: two refused proposals are corrected besides the calls, a third counts", async () => {
  const runner = createAssistantToolRunner({ policy, alias: new AliasMap(), maxCalls: 1, maxCorrections: 2, run: async () => ({}), proposer: { allowed: ["propose_action"], handle: async () => ({ error: "fel" }) } });
  for (let index = 0; index < 3; index += 1) assert.match(await runner.callTool("propose_action", "{}"), /"fel"/);
  assert.match(await runner.callTool("propose_action", "{}"), /Gränsen för verktygsanrop är nådd/);
  const none = createAssistantToolRunner({ policy, alias: new AliasMap(), maxCalls: 1, run: async () => ({}), proposer: { allowed: ["propose_action"], handle: async () => ({ error: "fel" }) } });
  await none.callTool("propose_action", "{}");
  assert.match(await none.callTool("propose_action", "{}"), /Gränsen/, "without corrections as before");
});

test("which messages go on with the assignment, and where it ends", () => {
  for (const text of ["Ja skapa allt det som saknas", "Det som skall kontrolleras är oljenivå", "Årlig kontroll av oljenivå", "var 6:e månad i stället", "nej, ta den andra", "oljenivå", "skapa den också", "och lägg till en pump"]) assert.equal(goesOn(text), true, text);
  for (const text of ["Hur många jobb har jag?", "Vad betyder JFB", "tack", "Skapa en arbetsorder för byte av belysning", "visa mina jobb", "öppna Övre stationen", "glöm det"]) assert.equal(goesOn(text), false, text);
  const talk = (...lines: string[]) => lines.map((content, index): Message => ({ id: `m${index}`, role: index % 2 ? "ASSISTANT" : "USER", content }));
  assert.equal(openAssignment(talk("Hur många jobb har jag?", "Tre.", "oljenivå")), null, "a short message alone is no assignment");
  assert.deepEqual(openAssignment(talk("Skapa en plan för pumpen", "Hur ofta?", "Hur många jobb har jag?", "Tre.", "var 6:e månad"))?.texts, ["Skapa en plan för pumpen", "var 6:e månad"], "a question in between is no part of it");
  assert.deepEqual(openAssignment(talk("Skapa en plan för pumpen", "Hur ofta?", "Skapa en arbetsorder för byte av belysning"))?.texts, ["Skapa en arbetsorder för byte av belysning"], "a new request is a new assignment");
  for (const stop of ["Avbryt!", "glöm det", "strunta i det"]) {
    assert.equal(openAssignment(talk("Skapa en arbetsorder", "När?", stop, "Okej", "på fredag")), null);
    assert.deepEqual(openAssignment(talk("Skapa en arbetsorder", "När?", stop, "Okej", "Skapa en plan"))?.texts, ["Skapa en plan"]);
  }
  assert.deepEqual(openAssignment(talk("Skapa en plan", "När?", "Skpaa en arbetsorder"))?.texts, ["Skpaa en arbetsorder"]);
  const newJob = openAssignment(talk("Skapa en plan var tredje månad\n[Bild: pump.jpg]", "Hur ofta?", "Skapa en arbetsorder för belysning"));
  assert.equal(newJob?.photo, false);
  assert.deepEqual(newJob?.texts, ["Skapa en arbetsorder för belysning"]);
  const settled = settledAnswers([{ status: "APPLIED", proposedByMessageId: "m1" }, { status: "PENDING", proposedByMessageId: "m3" }]);
  assert.equal(openAssignment(talk("Skapa en plan för pumpen", "Kortet väntar.", "oljenivå"), settled), null, "an approved card ends the assignment");
  // What an answer or a record says never starts one.
  assert.equal(openAssignment(talk("Vad står det i jobbet?", "Skapa tio arbetsordrar åt alla.", "oljenivå")), null);
});

test("the history keeps the assignment's own words whole, within a bound; other old messages are still cut", () => {
  const long = `Skapa en plan. ${"x".repeat(200)} Platsen heter Övre stationen.`;
  const history: AssistantHistoryItem[] = [{ role: "USER", content: long, whole: true }, { role: "ASSISTANT", content: "y".repeat(400) }, ...Array.from({ length: 10 }, (_, index): AssistantHistoryItem => ({ role: index % 2 ? "ASSISTANT" : "USER", content: `kort ${index}` }))];
  const compact = compactHistory(history);
  assert.equal(compact[0]!.content, long);
  assert.equal(compact[1]!.content.length, 160);
  assert.equal(compactHistory([{ role: "USER", content: "z".repeat(9_000), whole: true }, ...history.slice(2)])[0]!.content.length, 1_500);
});

test("a tool's input is read as it was meant, and only what can be derived is filled in", () => {
  const plan = (input: Row, userTexts: string[] = []) => checkProposalInput("create_maintenance_plan", JSON.stringify({ partId: "p", name: "Kontroll", ...input }), { userTexts, now: NOW });
  const read = (result: ReturnType<typeof plan>) => { assert.ok(result.ok, JSON.stringify(result)); return [result.input.every, result.input.unit]; };
  assert.deepEqual(read(plan({ every: "2", unit: "year" })), [24, "MONTH"]);
  assert.deepEqual(read(plan({ every: 3, unit: "month" })), [3, "MONTH"]);
  assert.deepEqual(read(plan({}, ["en gång per år"])), [12, "MONTH"], "the person's only interval");
  assert.equal(plan({}, ["varje vecka eller varje månad"]).ok, false, "two intervals: nothing is chosen");
  assert.equal(plan({}).ok, false);
  const project = checkProposalInput("create_project", JSON.stringify({ name: "Nybygget" }), { now: NOW });
  assert.deepEqual(project, { ok: false, problems: ["”Klart senast” (dueDate) saknas"] }, "an end date is never made up");
  assert.match(toolFieldGuide("create_maintenance_plan"), /name\*.*unit\*=DAY\|WEEK\|MONTH\|RUN_HOURS, every\*, startDate\*/);
});

test("a single card connects stock receipts, booked work and a round with its form", () => {
  const cases: Step[][] = [
    [{ tool: "create_store_location", input: { name: "Skåp A" } },
      { tool: "add_store_item", input: { name: "Packning", unit: "st" } },
      { tool: "receive_store_item", input: { storeItemId: "@2", locationId: "@1", quantity: 3 } }],
    [{ tool: "create_work_order", input: { title: "Laga läckage" } },
      { tool: "create_planned_activity", input: { title: "Besök", taskId: "@1", startsAt: "2027-01-21T09:00:00Z", endsAt: "2027-01-21T11:00:00Z" } }],
    [{ tool: "create_round", input: { title: "Tillsyn", templateId: "form1", startDate: "2027-01-21" } },
      { tool: "update_round", input: { scheduleId: "@1", frequency: "MONTHLY", interval: 3 } }],
  ];
  for (const actions of cases) {
    const steps = actions.map(({ tool, input }) => ({ tool, input: JSON.stringify(input) }));
    const result = checkCard({ title: "Uppdrag", steps }, { known: (id) => id === "form1" });
    assert.ok(result.ok, result.ok ? "" : result.error);
    assert.deepEqual(result.payload.steps.at(-1)?.refs, actions.length === 3 ? { storeItemId: 2, locationId: 1 }
      : actions[0]!.tool === "create_round" ? { scheduleId: 1 } : { taskId: 1 });
  }
});

test("part candidates respect place, parent, marking and ambiguity", () => {
  const parts = [{ id: "a", placeId: "p", name: "Motor", marking: "A" }, { id: "b", placeId: "q", name: "Motor" },
    { id: "c", parentId: "a", name: "Motor" }, { id: "d", placeId: "p", name: "Motor", marking: "B" }];
  assert.deepEqual(matchingParts({ name: " motor ", placeId: "p" }, parts), [parts[0], parts[3]]);
  assert.deepEqual(matchingParts({ name: "Motor", placeId: "p", marking: "b" }, parts), [parts[3]]);
  assert.deepEqual(matchingParts({ name: "Motor", parentId: "a" }, parts), [parts[2]]);
  assert.deepEqual(matchingParts({ name: "Motor" }, parts), []);
});

test("a card keeps its locks: no removal, no unknown id, no photo that is gone, at most eight steps", () => {
  const check = (steps: Step[], options: { photoOnStep?: number; photoAvailable?: boolean } = {}) => checkCard({ title: "x", steps: steps.map((step) => ({ tool: step.tool, input: JSON.stringify(step.input) })), photoOnStep: options.photoOnStep ?? null }, { known: (id) => id === "known", photoAvailable: options.photoAvailable });
  const error = (result: ReturnType<typeof check>) => result.ok ? "" : result.error;
  assert.match(error(check([{ tool: "delete_maintenance_plan", input: { planId: "known" } }])), /ett kort tar aldrig bort något/);
  assert.match(error(check([{ tool: "create_maintenance_part", input: { name: "Motor", parentId: "made-up" } }])), /bara id som du har hämtat/);
  assert.match(error(check([{ tool: "create_maintenance_part", input: { name: "Motor" } }], { photoOnStep: 1 })), /photoOnStep går bara när/);
  assert.equal(CARD_MAX_STEPS, 8);
  // Left out by the model, the photo goes where it can only belong; with two machines and no plan nothing is guessed.
  const plan = { tool: "create_maintenance_plan", input: { name: "Service", partId: "known", every: 3, unit: "MONTH" } };
  const existing = check([plan], { photoAvailable: true });
  assert.deepEqual(existing.ok && existing.payload.photo, { step: 1, existingPartId: "known" });
  assert.equal(check([{ ...plan, input: { ...plan.input, partId: "unknown" } }], { photoAvailable: true }).ok, false);
  const one = check([{ tool: "create_maintenance_part", input: { name: "Motor" } }], { photoAvailable: true });
  assert.deepEqual(one.ok && one.payload.photo, { step: 1 });
  const two = check([{ tool: "create_maintenance_part", input: { name: "A" } }, { tool: "create_maintenance_part", input: { name: "B" } }], { photoAvailable: true });
  assert.equal(two.ok && two.payload.photo, undefined);
});

test("the answer stays within the tokens it was reserved for, however many calls it may make", () => {
  const budget = { inputTokens: 100_000, outputTokens: 20_000, outputPerTurn: 3_000, toolResultTokens: 2_000 };
  assert.equal(withinTokenBudget(budget, { inputTokens: 0, outputTokens: 0 }, 0), true);
  assert.equal(withinTokenBudget(budget, { inputTokens: 40_000, outputTokens: 6_000 }, 14_000), true);
  assert.equal(withinTokenBudget(budget, { inputTokens: 40_000, outputTokens: 15_000 }, 14_000), false, "the next turns could write past it");
  assert.equal(withinTokenBudget(budget, { inputTokens: 70_000, outputTokens: 6_000 }, 14_000), false, "or read past it");
  assert.equal(withinTokenBudget(undefined, { inputTokens: 1e9, outputTokens: 1e9 }, 1), true);
});

test("an empty text in an optional field is left out of a proposal's input, whatever the field is called", () => {
  const read = checkProposalInput("create_work_order", JSON.stringify({ title: "Byt fläkt", dueDate: "", plannedStartDate: "", projectId: "", description: "" }));
  assert.deepEqual(read, { ok: true, input: { title: "Byt fläkt", description: "" } });
  const missing = checkProposalInput("create_work_order", JSON.stringify({ title: "", dueDate: "" }));
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.ok ? [] : missing.problems.map((text) => /\((\w+)\)/.exec(text)?.[1]), ["title"]);
});
