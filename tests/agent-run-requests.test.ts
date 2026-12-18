// The chat's entry, the route /api/ai/runs and the notice (agenten steg 1 och 2, 2026-12-13): the pure rules. The database's
// side is tests/agent-runs-decisions.integration.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CardStepUnclear, cardResultMessage, runCardSteps } from "../lib/ai/chat-card";
import { parseProposalRequest } from "../lib/ai/proposals";
import { nextAfterRound, nextInRound, type InRoundFacts, type RoundFacts } from "../lib/agent-runs/model";
import {
  afterFailedStart, becomesRun, goesToActiveRun, panelHasRunInView, parseRunQuery, readRunNoticeKey, runActionSchema, runCursor, runNoticeKey, RUN_NOTICE_PREFIX, type RunCandidate,
} from "../lib/agent-runs/requests";
import { agentNoticeKey, parseAgentNoticeKey } from "../lib/agents/model";
import { blockedCall } from "../lib/tools/blocked";

const candidate = (over: Partial<RunCandidate> = {}): RunCandidate => ({ backgroundRuns: true, workRequest: true, multiStep: false, form: false, fromTip: false, summary: false, web: false, ...over });

test("a question becomes a run only as a work request or a multi-step question in a company that has runs on", () => {
  assert.equal(becomesRun(candidate()), true);
  assert.equal(becomesRun(candidate({ workRequest: false, multiStep: true })), true);
  assert.equal(becomesRun(candidate({ workRequest: false })), false, "a simple question is answered inside the request");
  assert.equal(becomesRun(candidate({ backgroundRuns: false })), false, "the switch off: the chat as before");
  assert.equal(becomesRun(candidate({ backgroundRuns: false, multiStep: true })), false);
  for (const key of ["form", "fromTip", "summary", "web"] as const) assert.equal(becomesRun(candidate({ [key]: true })), false, `${key} keeps the request's way`);
});

test("a run that could not start: a full queue or a busy conversation is told, everything else is answered as before", () => {
  assert.equal(afterFailedStart("busy"), "reason");
  assert.equal(afterFailedStart("queue"), "reason");
  for (const code of ["off", "not-ready", "message", "no-access"]) assert.equal(afterFailedStart(code), "request", code);
});

test("a message goes to the conversation's run only with the switch on and as an ordinary message", () => {
  const message = { backgroundRuns: true, form: false, fromTip: false, summary: false };
  assert.equal(goesToActiveRun(message), true);
  assert.equal(goesToActiveRun({ ...message, backgroundRuns: false }), false);
  for (const key of ["form", "fromTip", "summary"] as const) assert.equal(goesToActiveRun({ ...message, [key]: true }), false, key);
});

test("the chat's entry asks the rules in the right places, and answers a run with its id", () => {
  const source = readFileSync("lib/api-handlers/ai-chat.ts", "utf8");
  const toRun = source.indexOf("goesToActiveRun({");
  const rules = source.indexOf("planAnswer(message.content)");
  const starts = source.indexOf("becomesRun({");
  assert.ok(toRun > 0 && rules > toRun, "a message to a run is taken before the rules answer it");
  assert.ok(starts > source.indexOf("const multiStep = "), "a run is started when the question is known to go to the model and to be work");
  assert.ok(starts < source.indexOf("const surface = multiStep"), "and before anything is reserved or sent");
  assert.match(source, /run, chargedCredits: 0, mode: "RUN", reused/);
  // A photo goes along (#71) when the model behind the run's level reads photos; otherwise the answer comes inside the request.
  assert.match(source, /\(await backgroundRunsAllowed\(ctx\.organizationId\)\)[\s\S]{0,260}!attached \|\| \(await chatMediaStatus\(ctx\.organizationId, routeAiModel\("AGENT_RUN"\)/);
});

test("GET /api/ai/runs reads exactly one of id and conversation, and a cursor that is a step number", () => {
  const query = (text: string) => parseRunQuery(new URLSearchParams(text));
  assert.deepEqual(query("id=run_1&after=7"), { by: "id", id: "run_1", after: 7 });
  assert.deepEqual(query("conversation=c-1"), { by: "conversation", conversationId: "c-1", after: 0 });
  assert.equal(query(""), null);
  assert.equal(query("id=a&conversation=b"), null, "both");
  assert.equal(query("id=a/b"), null);
  assert.equal(query("id=" + "a".repeat(101)), null);
  assert.equal(query("id=%27%20OR%201=1"), null);
  assert.equal(runCursor(null), 0);
  assert.equal(runCursor("-1"), 0);
  assert.equal(runCursor("1.5"), 0);
  assert.equal(runCursor("abc"), 0);
  assert.equal(runCursor("99999999999"), 0, "past the column's range reads from the start");
  assert.equal(runCursor("2147483647"), 2_147_483_647);
});

test("POST /api/ai/runs takes four actions, and only an answer carries a text", () => {
  const ok = (value: unknown) => runActionSchema.safeParse(value).success;
  for (const action of ["stop", "continue", "end"]) assert.equal(ok({ id: "run1", action }), true, action);
  assert.equal(ok({ id: "run1", action: "answer", text: "Den andra." }), true);
  assert.equal(ok({ id: "run1", action: "answer" }), false);
  assert.equal(ok({ id: "run1", action: "answer", text: "   " }), false);
  assert.equal(ok({ id: "run1", action: "answer", text: "x".repeat(2_001) }), false);
  assert.equal(ok({ id: "run1", action: "stop", text: "x" }), false, "strict");
  assert.equal(ok({ id: "run1", action: "approve" }), false, "Godkänn is never this route's");
  assert.equal(ok({ id: "run 1", action: "stop" }), false);
  assert.equal(ok({ action: "stop" }), false);
  assert.equal(ok({ id: "run1", action: "stop", organizationId: "other" }), false);
});

test("the route is on the block list for every method, and refuses a key, an app, an agent and the AI's own tools itself", () => {
  assert.ok(blockedCall("GET", "/api/ai/runs", null));
  assert.ok(blockedCall("POST", "/api/ai/runs", { id: "r", action: "continue" }));
  const handler = readFileSync("lib/api-handlers/ai-runs.ts", "utf8");
  assert.match(handler, /if \(currentPrincipal\(\)\) throw new ApiError\(403/);
  assert.match(handler, /checkOrigin\(request\);\s+const who = await person\(\);/, "the Origin is checked on the mutation");
  assert.equal((handler.match(/await person\(\)/g) ?? []).length, 2, "both methods ask for the session's person");
  assert.match(readFileSync("lib/extensions/core-routes.ts", "utf8"), /"ai\/runs": \(\) => import\("@\/lib\/api-handlers\/ai-runs"\)/);
});

test("the notice's key: one per run and state, one per round for a wait, never a mission's key", () => {
  assert.equal(runNoticeKey("r1", "done"), `${RUN_NOTICE_PREFIX}r1:done`);
  assert.equal(runNoticeKey("r1", "done", 4), runNoticeKey("r1", "done", 9), "done is told once whatever the round");
  assert.equal(runNoticeKey("r1", "failed"), `${RUN_NOTICE_PREFIX}r1:failed`);
  assert.notEqual(runNoticeKey("r1", "waiting", 1), runNoticeKey("r1", "waiting", 2), "a run may wait more than once");
  assert.equal(runNoticeKey("r1", "waiting", 2), runNoticeKey("r1", "waiting", 2));
  assert.notEqual(runNoticeKey("r1", "done"), runNoticeKey("r2", "done"));
  assert.deepEqual(readRunNoticeKey(runNoticeKey("r1", "waiting", 3)), { runId: "r1", state: "waiting" });
  assert.deepEqual(readRunNoticeKey(runNoticeKey("r1", "failed")), { runId: "r1", state: "failed" });
  assert.equal(readRunNoticeKey(agentNoticeKey("r1")), null);
  assert.equal(readRunNoticeKey(`${RUN_NOTICE_PREFIX}r1:other`), null);
  assert.equal(parseAgentNoticeKey(runNoticeKey("r1", "done")), null, "the missions' reader does not take a chat run's notice for its own");
});

test("the panel has the run in view for twenty seconds after it asked", () => {
  const now = new Date("2026-12-13T10:00:00Z");
  assert.equal(panelHasRunInView(null, now, 20_000), false);
  assert.equal(panelHasRunInView(new Date(now.getTime() - 19_000), now, 20_000), true);
  assert.equal(panelHasRunInView(new Date(now.getTime() - 20_000), now, 20_000), false);
});

test("what the person writes while a round works ends the round after its model call, and is read by a new round", () => {
  const inRound = (over: Partial<InRoundFacts> = {}): InRoundFacts => ({ toolCalls: 1, toolCallLimit: 8, modelCalls: 1, asked: false, limit: null, planOpen: true, pending: false, budgetLow: false, ...over });
  assert.equal(nextInRound(inRound()), "call");
  assert.equal(nextInRound(inRound({ note: true })), "end");
  assert.equal(nextInRound(inRound({ note: true, modelCalls: 0 })), "call", "a round that has not called the model yet has the note in its input");
  assert.equal(nextInRound(inRound({ note: true, asked: true })), "answer");
  const after = (over: Partial<RoundFacts> = {}): RoundFacts => ({ stopRequested: false, question: null, pendingProposalIds: [], answered: true, planOpen: false, nudged: false, limit: null, canAfford: true, ...over });
  assert.equal(nextAfterRound(after()).status, "done");
  assert.equal(nextAfterRound(after({ note: true })).status, "queued", "a run that would be done reads the note first");
  assert.equal(nextAfterRound(after({ note: true, pendingProposalIds: ["p1"] })).status, "queued", "and so does one that would wait for Godkänn");
  assert.equal(nextAfterRound(after({ note: true, stopRequested: true })).status, "stopped");
  assert.equal(nextAfterRound(after({ note: true, limit: "calls" })).status, "done", "a limit still ends the run");
  assert.equal(nextAfterRound(after({ note: true, canAfford: false })).status, "waiting", "and the credit ceiling still holds");
});

test("Godkänn alla is its own action with the run's id, and nothing else", () => {
  assert.deepEqual(parseProposalRequest({ action: "apply-all", runId: "run1" }), { action: "apply-all", runId: "run1" });
  assert.throws(() => parseProposalRequest({ action: "apply-all" }));
  assert.throws(() => parseProposalRequest({ action: "apply-all", runId: "run1", ids: ["p1"] }), "the server chooses the proposals, never the request");
  const handler = readFileSync("lib/api-handlers/ai-proposals.ts", "utf8");
  const all = handler.slice(handler.indexOf('input.action === "apply-all"'), handler.indexOf("const proposal = await own(ctx, input.id);"));
  assert.match(all, /await applyProposal\(ctx, await own\(ctx, id\), \{\}\)/, "each through the same path as a single Godkänn");
  assert.ok(handler.indexOf("if (currentPrincipal()) throw new ApiError(403") < handler.indexOf('input.action === "apply-all"'), "refused for a key, an app, an agent and the AI before anything is read");
  assert.match(handler.slice(handler.indexOf("export async function applyProposal")), /if \(currentPrincipal\(\)\) throw new ApiError\(403, "Förslag godkänns av en person i Workflow\."\);/);
});

test("a card stops at a step that may already be saved – also the first – and never runs it", async () => {
  const ran: number[] = [];
  const steps = [{ tool: "create_place", input: {}, refs: {} }, { tool: "create_project", input: {}, refs: {} }];
  const result = await runCardSteps(steps, async (_step, index) => { if (index === 0) throw new CardStepUnclear("Oklart."); ran.push(index); return { created: { id: "x" }, before: null, url: "" }; }, (error) => (error as Error).message);
  assert.equal(result.failedAt, 0);
  assert.deepEqual(result.steps.map((step) => step.status), ["failed", "skipped"]);
  assert.deepEqual(ran, []);
  assert.equal(cardResultMessage(result, ["Skapa plats", "Skapa projekt"]), "Kortet stannade vid steg 1 (Skapa plats): Oklart. Det sista steget gjordes inte.");
  await assert.rejects(runCardSteps(steps, async () => { throw new Error("nej"); }, () => "x"), /nej/, "any other first-step error leaves the card as it was");
});
