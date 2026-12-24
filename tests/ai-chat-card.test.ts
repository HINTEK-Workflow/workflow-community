// Flerstegskortet (#69, beslut 2026-12-11): the references between the steps of a card, the stop at a failed step, the interval as
// the AI's own proposal, the wording guard, the model choice and the conversation's notes. Pure rules; no model calls, no database.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  AI_INTERVAL_NOTE, CARD_MAX_STEPS, cardRefOf, cardResultMessage, cardStepIds, cardStepRefs, CardStepError, intervalsInText, intervalText, multiStepLikely,
  verifyCardPlans, planIntervalSource, planWordingProblem, resolveCardInput, runCardSteps,
} from "../lib/ai/chat-card";
import { CHAT_PROPOSAL_DEFINITIONS, CHAT_PROPOSAL_KIND, CHAT_PROPOSAL_TOOLS, chatProposalInput, chatProposalSummary, isWorkRequest } from "../lib/ai/chat-proposals";
import { conversationNotes, proposalNote, shownCitations, withFoundSources } from "../lib/ai/conversation-notes";
import { answerMeasurement } from "../lib/ai/answer-metrics";
import { routeAiModel } from "../lib/ai/model-catalog";
import { parseProposalRequest } from "../lib/ai/proposals";
import { aiSharingPolicySchema, disabledAiSharingPolicy, historyDefault } from "../lib/ai/sharing-policy";
import { TOOL_LOOP_BUDGET_MS, toolChoiceFor } from "../lib/ai/structured-provider";
import { AI_SURFACE_LABELS } from "../lib/ai/surface-labels";
import { assistantTaskLimits, chatTaskKind, outputPerTurnWithin } from "../lib/ai/task-router";
import { getWorkflowAgent } from "../lib/ai/agent-registry";
import { ASSISTANT_WORK_MAX_TOOL_CALLS } from "../lib/ai/chat-proposals";
import { selectAssistantTools } from "../lib/ai/tool-selection";
import { compactHistory, historyRefs, PROPOSAL_INSTRUCTION, prepareWorkflowAssistantRequest, type AssistantHistoryItem } from "../lib/ai/workflow-assistant";
import { IMAGE_INSTRUCTION, IMAGE_READING_PREFIX } from "../lib/ai/chat-media";
import { TOOL_CATALOG } from "../lib/tools/catalog";
import { agentToolAllowed } from "../lib/agents/tool-policy";
import { AI_NAME } from "../lib/ai/assistant-name";

// The acceptance case: kraftstation → grindrensare → hydraulmotor → underhållsplan, as one card.
const STEPS: { tool: string; effect: string; input: Record<string, unknown> }[] = [
  { tool: "create_maintenance_place", effect: "create", input: { name: "Kraftstationen", level: "SITE" } },
  { tool: "create_maintenance_part", effect: "create", input: { name: "Grindrensare", placeId: "@1" } },
  { tool: "create_maintenance_part", effect: "create", input: { name: "Hydraulmotor", parentId: "@2" } },
  { tool: "create_maintenance_plan", effect: "create", input: { partId: "@3", name: "Kontrollera hydraulmotorn", unit: "MONTH", every: 6, startDate: "2027-01-11" } },
];
const withRefs = STEPS.map((step, index) => ({ tool: step.tool, input: step.input, refs: (cardStepRefs(STEPS, index) as { refs: Record<string, number> }).refs }));

test("the card is one of the chat's proposal tools, with one kind and a strict schema", () => {
  // New tools are added after it (steg 5: the memory line and the notice to a colleague), so the earlier tools keep their place for the provider's prompt cache.
  assert.equal(CHAT_PROPOSAL_TOOLS.indexOf("propose_card"), 10);
  assert.deepEqual(CHAT_PROPOSAL_TOOLS.slice(11), ["propose_memory", "propose_colleague_notice"]);
  assert.equal(CHAT_PROPOSAL_KIND.propose_card, "CARD");
  const definition = CHAT_PROPOSAL_DEFINITIONS.propose_card;
  const parameters = definition.parameters as { required: string[]; additionalProperties: boolean };
  assert.deepEqual(parameters.required, ["title", "steps", "photoOnStep"]);
  assert.equal(parameters.additionalProperties, false);
  assert.match(definition.description, /ETT kort/);
  assert.match(definition.description, /@1/);
  assert.match(definition.description, /Inget sparas förrän personen klickar Godkänn/);
  const step = { tool: "create_maintenance_part", input: "{}" };
  assert.equal(chatProposalInput.propose_card.safeParse({ title: "x", steps: [] }).success, false, "a card has at least one step");
  assert.equal(chatProposalInput.propose_card.safeParse({ title: "x", steps: Array.from({ length: CARD_MAX_STEPS + 1 }, () => step) }).success, false);
  assert.equal(chatProposalInput.propose_card.safeParse({ title: "x", steps: [step], photoOnStep: null }).success, true);
  assert.match(chatProposalSummary("CARD", { title: "Lägg upp hydraulmotorn", steps: [{ title: "Skapa plats i Underhåll" }, { title: "Skapa maskin eller del" }] }), /med 2 steg: Skapa plats i Underhåll, Skapa maskin eller del/);
  assert.equal(isWorkRequest("lägg upp hydraulmotorn i underhåll"), true);
  // Every tool of the acceptance case is a catalog tool the block list lets through, and none of them removes anything.
  for (const item of STEPS) { assert.equal(agentToolAllowed(item.tool).ok, true); assert.equal(TOOL_CATALOG[item.tool as keyof typeof TOOL_CATALOG].effect, "create"); }
});

test("a reference points only at an earlier step that creates something, and only where an id goes", () => {
  assert.equal(cardRefOf("@2"), 2);
  assert.equal(cardRefOf("abc"), null);
  assert.equal(cardRefOf("@0"), null);
  assert.deepEqual(withRefs.map((step) => step.refs), [{}, { placeId: 1 }, { parentId: 2 }, { partId: 3 }]);
  const bad = (steps: typeof STEPS, index: number) => (cardStepRefs(steps, index) as { error?: string }).error ?? "";
  assert.match(bad([STEPS[0]!, { ...STEPS[1]!, input: { name: "Grindrensare", placeId: "@2" } }], 1), /samma eller ett senare steg/);
  assert.match(bad([{ ...STEPS[0]!, input: { name: "X", parentId: "@1" } }], 0), /samma eller ett senare steg/);
  assert.match(bad([{ tool: "update_maintenance_part", effect: "update", input: { partId: "p1", name: "Ny" } }, { ...STEPS[3]!, input: { ...STEPS[3]!.input, partId: "@1" } }], 1), /inte skapar något/);
  assert.match(bad([STEPS[0]!, { ...STEPS[1]!, input: { name: "@1" } }], 1), /bara stå där ett id ska stå/);
  assert.match(bad([STEPS[0]!, { ...STEPS[1]!, input: { name: "G", placeId: "@steg1" } }], 1), /ingen giltig hänvisning/);
  // The ordinary ids of a step are checked like propose_action's; a reference is not one of them.
  assert.deepEqual(cardStepIds({ partId: "@3", assignedToUserId: "user-1", name: "x" }), ["user-1"]);
});

test("a step gets the id of what the earlier step made", () => {
  assert.deepEqual(resolveCardInput({ name: "Grindrensare", placeId: "@1" }, { placeId: 1 }, [{ id: "place-9" }]), { name: "Grindrensare", placeId: "place-9" });
  assert.throws(() => resolveCardInput({ partId: "@1" }, { partId: 1 }, [{}]), CardStepError);
  assert.throws(() => resolveCardInput({ partId: "@1" }, { partId: 1 }, [null]), /Steg 1 gav inget id/);
});

test("one Godkänn runs every step in order, each with the earlier steps' ids", async () => {
  const seen: Record<string, unknown>[] = [];
  const result = await runCardSteps(withRefs, async (step, index) => { seen.push(step.input); return { created: { id: `made-${index + 1}` }, before: null, url: `/u/${index + 1}` }; }, () => "fel");
  assert.equal(result.failedAt, null);
  assert.deepEqual(result.steps.map((step) => step.status), ["done", "done", "done", "done"]);
  assert.equal(seen[1]!.placeId, "made-1");
  assert.equal(seen[2]!.parentId, "made-2");
  assert.equal(seen[3]!.partId, "made-3");
  assert.equal(cardResultMessage(result, ["a", "b", "c", "d"]), "Alla 4 steg är gjorda.");
});

test("verify the saved plan once per part and flag a mismatch or interrupted read", async () => {
  const step = { tool: "create_maintenance_plan", refs: {}, input: { partId: "part", every: 3, unit: "MONTH" } };
  const result = await runCardSteps([step, step], async (_, index) => ({ created: { id: String(index) }, before: null, url: "" }), String);
  let reads = 0;
  assert.match(await verifyCardPlans(result, async (partId) => {
    reads++;
    assert.equal(partId, "part");
    return { plans: ["0", "1"].map((id) => ({ id, intervalText: intervalText(3, "MONTH") })) };
  }), /kontrollerats/);
  assert.equal(reads, 1);
  assert.match(await verifyCardPlans(result, async () => ({ plans: [{ id: "0", intervalText: "fel" }] })), /Kontrollera planen/);
  assert.match(await verifyCardPlans(result, async () => { throw new Error(); }), /Kontrollera planen/);
});

test("a failed step stops the card, says which step and leaves what was created", async () => {
  const ran: number[] = [];
  const result = await runCardSteps(withRefs, async (_step, index) => {
    ran.push(index);
    if (index === 2) throw new Error("Namnet finns redan under maskinen.");
    return { created: { id: `made-${index + 1}` }, before: null, url: `/u/${index + 1}` };
  }, (error) => (error as Error).message);
  assert.deepEqual(ran, [0, 1, 2], "the step after the failed one never runs");
  assert.equal(result.failedAt, 2);
  assert.deepEqual(result.steps.map((step) => step.status), ["done", "done", "failed", "skipped"]);
  assert.equal((result.steps[0] as { url: string }).url, "/u/1", "what was made keeps its link");
  const message = cardResultMessage(result, ["Skapa plats i Underhåll", "Skapa maskin eller del", "Skapa maskin eller del", "Skapa underhållsplan"]);
  assert.match(message, /stannade vid steg 3 \(Skapa maskin eller del\): Namnet finns redan under maskinen\./);
  assert.match(message, /Steg 1–2 är sparade och ligger kvar\./);
  assert.match(message, /Det sista steget gjordes inte\./);
});

test("when the very first step fails nothing was made, and the error comes back as it was", async () => {
  await assert.rejects(runCardSteps(withRefs, async () => { throw new Error("Du saknar behörighet."); }, () => "x"), /Du saknar behörighet\./);
});

test("a step whose earlier step gave no id fails as that step, not as a crash", async () => {
  const result = await runCardSteps(withRefs.slice(0, 2), async () => ({ created: {}, before: null, url: "" }), (error) => (error as Error).message);
  assert.deepEqual(result.steps.map((step) => step.status), ["done", "failed"]);
  assert.match((result.steps[1] as { message: string }).message, /Steg 1 gav inget id/);
});

test("the person's own change on the card and the photo's note pass the proposals API's check", () => {
  const apply = parseProposalRequest({ action: "apply", id: "p1", card: { intervals: { "4": { every: 3, unit: "MONTH" } }, photo: true } });
  assert.deepEqual((apply as { card?: unknown }).card, { intervals: { "4": { every: 3, unit: "MONTH" } }, photo: true });
  assert.throws(() => parseProposalRequest({ action: "apply", id: "p1", card: { intervals: { "4": { every: 0, unit: "MONTH" } } } }));
  assert.throws(() => parseProposalRequest({ action: "apply", id: "p1", card: { intervals: { "4": { every: 3, unit: "YEAR" } } } }));
  assert.throws(() => parseProposalRequest({ action: "apply", id: "p1", card: { steps: [] } }), "nothing else of the card can be changed from the browser");
  assert.equal((parseProposalRequest({ action: "photo", id: "p1", imageId: "img1" }) as { action: string }).action, "photo");
});

test("an interval is the person's own only when their own words name it; otherwise it is the AI's proposal", () => {
  assert.deepEqual(intervalsInText("service var 6:e månad"), [{ every: 6, unit: "MONTH" }]);
  assert.deepEqual(intervalsInText("en gång om året"), [{ every: 12, unit: "MONTH" }]);
  assert.deepEqual(intervalsInText("varannan vecka"), [{ every: 2, unit: "WEEK" }]);
  assert.deepEqual(intervalsInText("smörj var 500:e drifttimme"), [{ every: 500, unit: "RUN_HOURS" }]);
  assert.deepEqual(intervalsInText("årlig kontroll i mars"), [{ every: 12, unit: "MONTH" }]);
  assert.deepEqual(intervalsInText("bytte olja i år"), [], "a year named in passing is not an interval");
  const plan = { every: 6, unit: "MONTH" };
  assert.equal(planIntervalSource(["lägg upp hydraulmotorn med intervallunderhåll"], plan), "ai");
  assert.equal(planIntervalSource(["lägg upp hydraulmotorn", "var 6:e månad"], plan), "user");
  assert.equal(planIntervalSource(["två gånger per år kanske"], plan), "ai", "anything the rules cannot read is marked as the AI's");
  assert.equal(planIntervalSource(["var 14:e dag"], { every: 2, unit: "WEEK" }), "user");
  assert.equal(planIntervalSource(["var tredje månad"], plan), "ai", "another interval than the person's is the AI's own");
  assert.equal(intervalText(6, "MONTH"), "Var 6:e månad");
  assert.equal(intervalText(1, "WEEK"), "Varje vecka");
  assert.equal(intervalText(6, "YEAR"), "");
  assert.match(AI_INTERVAL_NOTE, new RegExp(String.raw`${AI_NAME}:s förslag`));
  assert.match(AI_INTERVAL_NOTE, /Ändra intervallet eller godkänn det/);
});

test("the wording guard: a plan never leans on a manufacturer, a manual or a standard", () => {
  const plan = (fields: Record<string, unknown>) => planWordingProblem({ partId: "p", name: "Kontrollera hydraulmotorn", unit: "MONTH", every: 6, startDate: "2027-01-11", ...fields });
  assert.equal(plan({}), null);
  assert.equal(plan({ description: "Kontrollera läckage, slangar och infästning. Lyssna efter missljud.", checklist: ["Läckage", "Slangar"] }), null);
  for (const text of ["Service enligt tillverkarens rekommendation", "Byt olja enligt manualen", "Se servicemanual kapitel 4", "Intervall enligt leverantören", "Enligt SS-EN 123", "Rekommenderat av tillverkaren", "Enligt instruktionsboken"]) {
    assert.match(plan({ description: text }) ?? "", /får inte hänvisa till en tillverkare, en manual eller en standard/, text);
  }
  assert.notEqual(plan({ checklist: ["Kontrollera enligt tillverkarens anvisning"] }), null, "the checklist is read too");
  assert.notEqual(plan({ name: "Service enligt manual" }), null);
  // The model is told the same rule, and that the interval is marked as its own.
  assert.match(PROPOSAL_INSTRUCTION, /intervallet i en underhållsplan får du föreslå ur allmän teknisk kunskap/);
  assert.match(PROPOSAL_INSTRUCTION, /hänvisa aldrig till en tillverkare, en manual eller en standard/);
  assert.match(PROPOSAL_INSTRUCTION, /ETT kort med propose_card/);
});

test("the larger model only when a multi-step card is likely; everything else stays on the small one", () => {
  const offered = { cardOffered: true };
  assert.equal(multiStepLikely({ ...offered, question: "Lägg upp hydraulmotorn på grindrensaren i kraftstationen med service var 6:e månad" }), true);
  assert.equal(multiStepLikely({ ...offered, question: "Lägg upp den här motorn i underhåll", image: true }), true, "a photo and a setup");
  assert.equal(multiStepLikely({ ...offered, question: "Skapa en arbetsorder för centralen" }), false);
  assert.equal(multiStepLikely({ ...offered, question: "Vilka maskiner finns i kraftstationen?" }), false, "a question is not a setup");
  assert.equal(multiStepLikely({ ...offered, question: "Vad är det här?", image: true }), false, "a photo alone is read on the small model");
  assert.equal(multiStepLikely({ cardOffered: false, question: "Lägg upp hydraulmotorn på grindrensaren i kraftstationen" }), false, "never without the card tool");
  const offer = `${AI_NAME}:s läsning av bilden: en hydraulmotor. Jag kan lägga upp kraftstationen, grindrensaren och motorn med en underhållsplan som ett kort. Vill du det?`;
  assert.equal(multiStepLikely({ ...offered, question: "ja, gör det", followUp: true, lastAnswer: offer }), true, "the yes to an offer of a card");
  assert.equal(multiStepLikely({ ...offered, question: "ja, gör det", followUp: true, lastAnswer: "Arbetsordern har tre uppgifter kvar. Vill du se dem?" }), false);

  const base = { question: "x", hasTools: true, hasSources: false, proposalsOffered: true };
  assert.equal(chatTaskKind({ ...base, multiStep: true }), "WORKFLOW_PROPOSAL");
  assert.equal(chatTaskKind({ ...base }), "WORKFLOW_SEARCH");
  assert.equal(chatTaskKind({ ...base, multiStep: true, fixed: true }), "WORKFLOW_SEARCH", "a tip, a summary and the form mode keep their routes");
  assert.equal(chatTaskKind({ ...base, multiStep: true, proposalsOffered: false }), "WORKFLOW_SEARCH");
  assert.notEqual(routeAiModel("WORKFLOW_PROPOSAL").model, routeAiModel("WORKFLOW_SEARCH").model, "the proposal route is the larger model");
  // The use is recorded: the run's task kind and surface, and the card's steps in the answer's measurement.
  assert.equal(AI_SURFACE_LABELS["chat-card"], "Flerstegskort i chatten");
  const measured = answerMeasurement({ calls: [], definitions: [], deferredCount: 0, usage: { inputTokens: 10, cachedInputTokens: 0, outputTokens: 5 }, taskKind: "WORKFLOW_PROPOSAL", model: "gpt-5.6-terra", startedAt: 0, finishedAt: 10, knowledge: "v", historyMessages: 3, followUp: true, multiStep: true, cardSteps: 4 });
  assert.deepEqual([measured.taskKind, measured.model, measured.multiStep, measured.cardSteps, measured.followUp], ["WORKFLOW_PROPOSAL", "gpt-5.6-terra", true, 4, true]);
  const plain = answerMeasurement({ calls: [], definitions: [], deferredCount: 0, usage: { inputTokens: 10, cachedInputTokens: 0, outputTokens: 5 }, taskKind: "WORKFLOW_SEARCH", model: "gpt-5.6-luna", startedAt: 0, finishedAt: 10, knowledge: "v", historyMessages: 1 });
  assert.equal("multiStep" in plain || "cardSteps" in plain || "followUp" in plain, false, "an ordinary answer's measurement is unchanged");
  // A card's answer – five calls, one find_tools and the answer – reserves within the assistant's own ceiling; the small routes are unchanged.
  const ceiling = getWorkflowAgent("workflow-assistant")!.limits.maxOutputTokens;
  const turns = ASSISTANT_WORK_MAX_TOOL_CALLS + 2;
  const perTurn = outputPerTurnWithin(assistantTaskLimits("WORKFLOW_PROPOSAL").maxOutputTokens, turns, ceiling);
  assert.ok(perTurn * turns <= ceiling && perTurn >= 2_000, `${perTurn} per turn`);
  assert.equal(outputPerTurnWithin(assistantTaskLimits("WORKFLOW_SEARCH").maxOutputTokens, turns, ceiling), assistantTaskLimits("WORKFLOW_SEARCH").maxOutputTokens);
  assert.equal(outputPerTurnWithin(assistantTaskLimits("SIMPLE_CHAT").maxOutputTokens, 1, ceiling), assistantTaskLimits("SIMPLE_CHAT").maxOutputTokens);
  // A card's answer may keep fetching longer; every other answer keeps the old budget.
  assert.equal(toolChoiceFor(1, 5, TOOL_LOOP_BUDGET_MS + 1), "none");
  assert.equal(toolChoiceFor(1, 5, TOOL_LOOP_BUDGET_MS + 1, 45_000), "auto");
});

test("a setup in Underhåll, a photo and the yes to an offer get the card tool", () => {
  const proposals = CHAT_PROPOSAL_TOOLS.map((name) => CHAT_PROPOSAL_DEFINITIONS[name]);
  const names = (input: Partial<Parameters<typeof selectAssistantTools>[0]> & { question: string }) => selectAssistantTools({ read: [], proposals, ...input }).definitions.map((tool) => tool.name);
  assert.ok(names({ question: "Lägg upp hydraulmotorn på grindrensaren i kraftstationen" }).includes("propose_card"));
  assert.ok(names({ question: "Vad är det här?", image: true }).includes("propose_card"));
  assert.ok(names({ question: "ja, gör det", lastAnswer: "Vill du att jag lägger upp maskinen med en underhållsplan?" }).includes("propose_card"));
  assert.equal(names({ question: "Skapa en arbetsorder för centralbytet" }).includes("propose_card"), false, "an ordinary request does not carry the card");
  assert.equal(names({ question: "Vad betyder JFB?" }).some((name) => name.startsWith("propose_")), false);
});

test("Godkänn, Avvisa and Ångra are written into the conversation, with the id and link of what was made", () => {
  const card = { kind: "CARD", status: "APPLIED", proposedByMessageId: "m2", payload: { title: "Lägg upp hydraulmotorn", steps: STEPS.map((step) => ({ tool: step.tool })) },
    result: { failedAt: 3, photo: { step: 3, saved: true }, steps: [
      { status: "done", created: { id: "place1" }, url: "/?view=maintenance" }, { status: "done", created: { id: "part1" }, url: "/?view=maintenance&part=part1" },
      { status: "done", created: { id: "part2" }, url: "/?view=maintenance&part=part2" }, { status: "failed", message: "Startdagen har passerat." }] } };
  const note = proposalNote(card)!;
  assert.match(note.text, /^Personen godkände: Kortet ”Lägg upp hydraulmotorn” med 4 steg\. Kortet stannade – steg 1 klart – Skapa plats i Underhåll \(create_maintenance_place\): id place1/);
  assert.match(note.text, /steg 3 klart – Skapa maskin eller del \(create_maintenance_part\): id part2, länk \/\?view=maintenance&part=part2/);
  assert.match(note.text, /steg 4 \(Skapa underhållsplan\) gick inte: Startdagen har passerat\./);
  assert.match(note.text, /bilden är sparad på det som steg 3 skapade/);
  assert.deepEqual(note.refs, [{ type: "create_maintenance_place", id: "place1" }, { type: "create_maintenance_part", id: "part1" }, { type: "create_maintenance_part", id: "part2" }]);

  const linked = proposalNote({ kind: "CARD", status: "APPLIED", proposedByMessageId: "m2",
    payload: { title: "Plan", steps: [{ tool: "create_maintenance_plan" }] },
    result: { steps: [{ status: "done", input: { partId: "motor1" }, created: { id: "plan2" } }] } });
  assert.match(linked!.text, /planId plan2 på partId motor1/);
  const action = { kind: "ACTION", status: "APPLIED", proposedByMessageId: "m4", payload: { tool: "create_maintenance_plan", title: "Skapa underhållsplan" }, result: { tool: "create_maintenance_plan", created: { id: "plan1" }, url: "/?view=plans" } };
  assert.match(proposalNote(action)!.text, /Personen godkände: Förslaget Skapa underhållsplan\. Gjort – Skapa underhållsplan \(create_maintenance_plan\): id plan1, länk \/\?view=plans\./);
  const unclear = proposalNote({ ...action, result: { tool: "run_connector_change", created: {}, unclear: true, message: "Oklart." } })!.text;
  assert.match(unclear, /oklart om ändringen blev gjord/);
  assert.doesNotMatch(unclear, /Gjort/);
  assert.match(proposalNote({ ...action, status: "REJECTED", result: {} })!.text, /^Personen avvisade: .*Inget sparades\.$/);
  assert.match(proposalNote({ ...action, status: "PENDING", result: {} })!.text, /väntar på personens Godkänn\. Inget är sparat\.$/);
  assert.match(proposalNote({ ...action, status: "UNDONE" })!.text, /godkände och ångrade sedan/);
  assert.deepEqual(proposalNote({ ...action, status: "UNDONE" })!.refs, [], "what was taken back is no longer there to build on");
  assert.equal(proposalNote({ ...action, status: "EXPIRED" }), null);
  const order = { kind: "WORK_ORDER", status: "APPLIED", proposedByMessageId: "m6", payload: { title: "Byt lager" }, result: { taskId: "task1", url: "/?view=workflow_task&taskId=task1" } };
  assert.match(proposalNote(order)!.text, /Sparat – TASK id task1\. Länk \/\?view=workflow_task&taskId=task1\./);

  const notes = conversationNotes([card, action, order, { ...action, proposedByMessageId: null }]);
  assert.deepEqual([...notes.byMessage.keys()], ["m2", "m4", "m6"]);
  assert.deepEqual(notes.createdIds, ["place1", "part1", "part2", "plan1", "task1"], "what Godkänn created can be built on in the next turn");
});

test("the notes and the tools' finds go to the model with the conversation; the finds are never shown", () => {
  const cited = [{ resourceType: "TASK", resourceId: "t1", title: "Arbetsorder", description: "", href: "/t1", citationLabel: "Öppna" }];
  const found = [cited[0]!, { resourceType: "PROJECT", resourceId: "p1", title: "Hemligt namn" }, { resourceType: "CUSTOMER", resourceId: "c1", title: "Kund" }];
  const saved = withFoundSources(cited, found);
  assert.deepEqual(saved.slice(1), [{ resourceType: "PROJECT", resourceId: "p1", found: true }, { resourceType: "CUSTOMER", resourceId: "c1", found: true }], "only the kind and the id of a find are kept – never a name");
  assert.deepEqual(shownCitations(saved), cited, "the person sees only what the answer cited");
  assert.equal(withFoundSources(cited, Array.from({ length: 20 }, (_, index) => ({ resourceType: "TASK", resourceId: `x${index}` }))).length, 7);
  assert.deepEqual(historyRefs(saved), [{ type: "TASK", id: "t1" }, { type: "PROJECT", id: "p1" }, { type: "CUSTOMER", id: "c1" }]);

  const history: AssistantHistoryItem[] = [
    { role: "USER", content: "Lägg upp motorn\n[Bild: motor.jpg]" },
    { role: "ASSISTANT", content: `${IMAGE_READING_PREFIX} en hydraulmotor med märkskylt, monterad på en grindrensare. ${"Skylten visar märkdata. ".repeat(12)}`, notes: ["Personen godkände: Kortet ”Lägg upp hydraulmotorn” med 4 steg. steg 3 klart – Skapa maskin eller del (create_maintenance_part): id part2."] },
    { role: "USER", content: "tack" }, { role: "ASSISTANT", content: "Varsågod!" },
    { role: "USER", content: "en fråga till" }, { role: "ASSISTANT", content: "Ett svar." },
    { role: "USER", content: "lägg en plan på den" },
  ];
  const compact = compactHistory(history);
  assert.ok(compact[1]!.content.startsWith(IMAGE_READING_PREFIX), "the reading of the photo is what later turns have of it");
  assert.ok(compact[1]!.content.length > 250 && compact[1]!.content.length <= 500, "an older reading is kept longer than an ordinary older line");
  assert.deepEqual(compact[1]!.notes, history[1]!.notes, "an older answer keeps its notes");
  const request = prepareWorkflowAssistantRequest({ model: "gpt-5.6-luna", reasoningEffort: "low", maxOutputTokens: 100, organizationId: "o", actorId: "u", history, sources: [],
    tools: { definitions: [{ name: "propose_card", description: "", parameters: {} }], maxToolCalls: 5, callTool: async () => "", citations: new Map(), proposalsAllowed: true, loopBudgetMs: 45_000 } });
  const sent = JSON.parse(request.input) as { conversation: { notes?: string[] }[] };
  assert.match(sent.conversation[1]!.notes![0]!, /id part2/);
  assert.equal(request.tools?.loopBudgetMs, 45_000);
  assert.match(request.instructions, /notes på ett svar i conversation är serverns egna anteckningar/);
  assert.match(IMAGE_INSTRUCTION, /Läsningen sparas som text i konversationen/);
  assert.match(IMAGE_INSTRUCTION, /sparas då på den först när personen godkänner kortet/);
});

test("Tidigare frågor i samma konversation is on from the start when AI is switched on; a saved choice is kept", () => {
  const off = { enabled: false, shareConversationHistory: false };
  assert.deepEqual(historyDefault(off, { enabled: true, shareConversationHistory: false }), { shareConversationHistory: true, historyChosen: false }, "switching AI on switches it on");
  assert.deepEqual(historyDefault({ enabled: true, shareConversationHistory: false }, { enabled: true, shareConversationHistory: false }), { shareConversationHistory: false, historyChosen: false }, "a company whose AI is already on keeps its saved choice");
  assert.deepEqual(historyDefault({ enabled: true, shareConversationHistory: true }, { enabled: true, shareConversationHistory: false }), { shareConversationHistory: false, historyChosen: true }, "the admin's own change is remembered");
  assert.deepEqual(historyDefault({ ...off, historyChosen: true }, { enabled: true, shareConversationHistory: false }), { shareConversationHistory: false, historyChosen: true }, "and switching AI on again leaves it alone");
  assert.deepEqual(historyDefault(off, { enabled: false, shareConversationHistory: false }), { shareConversationHistory: false, historyChosen: false }, "nothing happens while AI stays off");
  // A policy saved before this has no marker and reads as before; the stored default of the choice itself is unchanged (off).
  assert.equal(aiSharingPolicySchema.parse({}).shareConversationHistory, false);
  assert.equal(aiSharingPolicySchema.parse({ enabled: true, shareChatContent: true }).historyChosen, undefined);
  assert.equal(disabledAiSharingPolicy.shareConversationHistory, false);
});

test("the chat sends a follow-up to the model only with the conversation, and gives the proposer what the conversation knows", () => {
  const chat = readFileSync("lib/api-handlers/ai-chat.ts", "utf8");
  assert.match(chat, /followUpToAi\(message\.content, plan, talk\)/);
  assert.match(chat, /early\.enabled && early\.shareChatContent && early\.shareConversationHistory/, "never without Tidigare frågor: the model would get the follow-up alone");
  assert.match(chat, /followUpRules \? runAsAi\(aiPerson, \(\) => answerWithRules\(followUpRules!\)\)/, "without the model the rules' own answer is the fallback");
  assert.match(chat, /knownIds, userTexts: .*photoAvailable: Boolean\(read\.image\) \|\| \(photoKept && Boolean\(assignment\?\.photo\)\)/);
  assert.match(chat, /const citations = withWebSources<RuleCitation>\(providerResult\.citations/, "the web's sources stand beside Workflow's own");
  assert.match(chat, /citations: withFoundSources\(citations,/);
  assert.match(chat, /surface = multiStep \? "chat-card" : baseSurface/);
  const proposals = readFileSync("lib/api-handlers/ai-proposals.ts", "utf8");
  assert.match(proposals, /if \(currentPrincipal\(\)\) throw new ApiError\(403, "Förslag godkänns av en person i Workflow\."\);/, "Godkänn stays a person's own act");
  assert.match(proposals, /TOOL_CATALOG\[step\.tool\]\.effect === "delete"\) throw new ApiError\(403/, "a card never removes anything, also on Godkänn");
  const server = readFileSync("lib/ai/card-check.ts", "utf8");
  assert.match(server, /ett kort tar aldrig bort något/);
  assert.match(server, /photoOnStep går bara när personen har bifogat en ny bild/);
});
