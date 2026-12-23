import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { assistantMood } from "../lib/ai/assistant-mood";
import { APPROVE_ALL_ABOVE, RUN_EVENTS_PER_ANSWER, RUN_POLL_WAITING_MS, RUN_POLL_WORKING_MS, mergeRun, moodWithRun, moreStepsWait, runControls, runCreditText, runEndReason, runPhase, runPollMs, runStatusMark, runToolRows, withRunMessages } from "../lib/agent-runs/panel";
import { RUN_EVENTS } from "../lib/agent-runs/model";
import type { RunEventView, RunView } from "../lib/agent-runs/store";

// The chat's panel and a run (HINTEGO ai som agent, steg 1 och 2, 2026-12-13; docs/agent-design.md avsnitt 4): the rules the panel
// follows, tested without a browser. The look is tested in tests/agent-run-panel.browser.cjs.
const event = (seq: number, action: string, data: unknown = {}): RunEventView => ({ seq, action, data, createdAt: "2026-12-13T08:00:00.000Z" });
const view = (over: Partial<RunView> = {}): RunView => ({
  id: "run1", conversationId: "c1", startMessageId: "u1", status: "running", goal: "Gör en arbetsorder", plan: null, waitingFor: null, chargedCredits: 0, creditCap: 30,
  left: { toolCalls: 40, activeMs: 600_000, credits: 30 }, draftText: null, message: null, doing: null, stopRequested: false, events: [], lastSeq: 0, messages: [], createdAt: "2026-12-13T08:00:00.000Z", finishedAt: null, ...over,
});

test("the panel asks every 1.5 seconds while the run works, every ten while it waits, and never when nobody looks", () => {
  assert.equal(RUN_POLL_WORKING_MS, 1_500);
  assert.equal(RUN_POLL_WAITING_MS, 10_000);
  const seen = { panelOpen: true, tabHidden: false };
  assert.equal(runPollMs({ status: "queued", ...seen }), 1_500, "a run that waits for a worker is on its way");
  assert.equal(runPollMs({ status: "running", ...seen }), 1_500);
  assert.equal(runPollMs({ status: "waiting", ...seen }), 10_000);
  for (const status of ["done", "failed", "stopped"]) assert.equal(runPollMs({ status, ...seen }), null, `${status}: an ended run is not asked about`);
  for (const status of ["queued", "running", "waiting"]) {
    assert.equal(runPollMs({ status, panelOpen: true, tabHidden: true }), null, `${status}: not while the tab is hidden`);
    assert.equal(runPollMs({ status, panelOpen: false, tabHidden: false }), null, `${status}: not while the chat is closed`);
  }
  assert.deepEqual(["queued", "running", "waiting", "done", "failed", "stopped"].map(runPhase), ["working", "working", "waiting", "ended", "ended", "ended"]);
});

test("the steps after the cursor are added to those the panel has: in order, each once, and the cursor never moves back", () => {
  const first = mergeRun(null, view({ events: [event(2, RUN_EVENTS.tool, { text: "Söker i Workflow", ok: true }), event(1, RUN_EVENTS.round, { round: 1, phase: "start" })], lastSeq: 2 }));
  assert.deepEqual(first.events.map((item) => item.seq), [1, 2], "in order");
  assert.equal(first.lastSeq, 2);
  // The next answer holds only what came after the cursor.
  const second = mergeRun(first, view({ status: "waiting", waitingFor: { kind: "credits" }, chargedCredits: 5, events: [event(3, RUN_EVENTS.tool, { text: "Listar arbetsordrar", ok: true })], lastSeq: 3 }));
  assert.deepEqual(second.events.map((item) => item.seq), [1, 2, 3]);
  assert.deepEqual([second.lastSeq, second.status, second.chargedCredits], [3, "waiting", 5], "the rest is the newest answer's");
  // No new steps: the cursor comes back as it was sent, and the list is the very same.
  const quiet = mergeRun(second, view({ status: "waiting", waitingFor: { kind: "credits" }, lastSeq: 3 }));
  assert.equal(quiet.events, second.events);
  assert.equal(quiet.lastSeq, 3);
  // The same answer twice, or one that overlaps, adds nothing twice.
  const twice = mergeRun(second, view({ events: [event(2, RUN_EVENTS.tool), event(3, RUN_EVENTS.tool), event(4, RUN_EVENTS.status, { status: "done", reason: "finished" })], lastSeq: 4, status: "done" }));
  assert.deepEqual(twice.events.map((item) => item.seq), [1, 2, 3, 4]);
  // An answer that was asked earlier and comes late never takes the run back: not its cursor, and not an ended run to running.
  const late = mergeRun(twice, view({ status: "running", events: [event(3, RUN_EVENTS.tool)], lastSeq: 3 }));
  assert.deepEqual([late.status, late.lastSeq, late.events.length], ["done", 4, 4]);
  // Another run replaces the old one, with its own steps only.
  const other = mergeRun(twice, view({ id: "run2", events: [event(1, RUN_EVENTS.round)], lastSeq: 1 }));
  assert.deepEqual([other.id, other.events.length, other.lastSeq], ["run2", 1, 1]);
});

test("the answer to the person's own action changes the run's state but not the cursor or the steps", () => {
  const followed = mergeRun(null, view({ events: [event(1, RUN_EVENTS.round), event(2, RUN_EVENTS.tool, { text: "Söker i Workflow" })], lastSeq: 2 }));
  // POST /api/ai/runs answers with no steps and the highest cursor there is; the panel keeps its own.
  const stopped = mergeRun(followed, view({ stopRequested: true, events: [], lastSeq: 2_147_483_647 }), { withoutSteps: true });
  assert.deepEqual([stopped.stopRequested, stopped.lastSeq, stopped.events.length], [true, 2, 2]);
  const next = mergeRun(stopped, view({ status: "stopped", stopRequested: true, events: [event(3, RUN_EVENTS.status, { status: "stopped", reason: "stop" })], lastSeq: 3 }));
  assert.deepEqual([next.status, next.lastSeq, next.events.map((item) => item.seq)], ["stopped", 3, [1, 2, 3]], "the step of the stop is read with the next question");
  assert.equal(mergeRun(null, view({ lastSeq: 2_147_483_647 }), { withoutSteps: true }).lastSeq, 0, "a run the panel did not have is read from the start");
  assert.equal(moreStepsWait(view({ events: Array.from({ length: RUN_EVENTS_PER_ANSWER }, (_, index) => event(index + 1, RUN_EVENTS.tool)) })), true, "a full answer is followed by another question");
  assert.equal(moreStepsWait(view({ events: [event(1, RUN_EVENTS.tool)] })), false);
});

test("the run's answers are put in the thread once, and an unchanged thread is the very same list", () => {
  const thread = [{ id: "u1", role: "USER", content: "Gör en arbetsorder" }, { id: "a1", role: "ASSISTANT", content: "Här är ett förslag.", proposals: [{ id: "p1", status: "PENDING" }] }];
  const same = withRunMessages(thread, [{ id: "a1", role: "ASSISTANT", content: "Här är ett förslag.", proposals: [{ id: "p1", status: "PENDING" }] }]);
  assert.equal(same, thread, "nothing differs: the same list");
  const added = withRunMessages(thread, [{ id: "a1", role: "ASSISTANT", content: "Här är ett förslag.", proposals: [{ id: "p1", status: "PENDING" }] }, { id: "a2", role: "ASSISTANT", content: "Klart.", proposals: [] }]);
  assert.deepEqual(added.map((message) => message.id), ["u1", "a1", "a2"], "a new answer comes last");
  assert.equal(added[1], thread[1], "an answer that is the same is not made anew");
  const decided = withRunMessages(added, [{ id: "a1", role: "ASSISTANT", content: "Här är ett förslag.", proposals: [{ id: "p1", status: "APPLIED" }] }]);
  assert.deepEqual(decided.map((message) => message.id), ["u1", "a1", "a2"], "the order stands");
  assert.equal(decided[1]!.proposals![0]!.status, "APPLIED", "a proposal decided elsewhere gets the server's status");
  assert.equal(withRunMessages(thread, []), thread);
});

test("one row per tool in the server's own words, and why the run ended from its last status step", () => {
  const events = [event(1, RUN_EVENTS.round, { round: 1, phase: "start" }), event(2, RUN_EVENTS.plan, { plan: [], note: "" }), event(3, RUN_EVENTS.tool, { tool: "search", text: "Söker i Workflow", ok: true }),
    event(4, RUN_EVENTS.tool, { tool: "list_work_orders", text: "Listar arbetsordrar", ok: false }), event(5, RUN_EVENTS.tool, { tool: "x", text: "  " }), event(6, RUN_EVENTS.person, { kind: "note", text: "Ta med ritningen" })];
  assert.deepEqual(runToolRows(events), [{ seq: 3, text: "Söker i Workflow", ok: true }, { seq: 4, text: "Listar arbetsordrar", ok: false }]);
  // Tillåt alltid, Fråga, Blockera (steg 3): a change carried out at once and one never proposed say so; a blocked one is no failure.
  assert.deepEqual(runToolRows([event(1, RUN_EVENTS.tool, { tool: "propose_action", text: "Föreslår en ändring", ok: true, proposalId: "p1", always: true }), event(2, RUN_EVENTS.tool, { tool: "propose_action", text: "Föreslår en ändring", ok: false, blocked: true }), event(3, RUN_EVENTS.tool, { tool: "propose_action", text: "Föreslår en ändring", ok: true, proposalId: "p2" })]),
    [{ seq: 1, text: "Föreslår en ändring", ok: true, note: "utfört direkt, du har valt Tillåt alltid" }, { seq: 2, text: "Föreslår en ändring", ok: true, note: "inget förslag, du har valt Blockera" }, { seq: 3, text: "Föreslår en ändring", ok: true }]);
  assert.equal(runEndReason({ status: "running", events }), null, "not ended");
  assert.equal(runEndReason({ status: "done", events: [...events, event(7, RUN_EVENTS.status, { status: "waiting", reason: "approval" }), event(8, RUN_EVENTS.status, { status: "done", reason: "limit", text: "…" })] }), "limit", "the last status step");
  assert.equal(runEndReason({ status: "done", events }), null, "the step is not read yet");
});

test("the status in a word: working, waiting for what, and each way a run ends", () => {
  const mark = (over: Partial<RunView>) => runStatusMark(view(over));
  assert.deepEqual(mark({ status: "queued" }), { label: "Väntar på tur", tone: "neutral" });
  assert.deepEqual(mark({ status: "running" }), { label: "Pågår", tone: "warning" });
  assert.equal(mark({ status: "running", stopRequested: true }).label, "Stoppar");
  assert.equal(mark({ status: "waiting", waitingFor: { kind: "approval", proposalIds: ["p1"] } }).label, "Väntar på Godkänn");
  assert.equal(mark({ status: "waiting", waitingFor: { kind: "question", text: "Vilken kund?", options: [] } }).label, "Väntar på ditt svar");
  assert.equal(mark({ status: "waiting", waitingFor: { kind: "credits" } }).label, "Väntar på dig");
  assert.deepEqual(mark({ status: "done", events: [event(9, RUN_EVENTS.status, { status: "done", reason: "finished" })] }), { label: "Klar", tone: "success" });
  assert.deepEqual(mark({ status: "done" }), { label: "Klar", tone: "success" });
  assert.deepEqual(mark({ status: "done", events: [event(9, RUN_EVENTS.status, { status: "done", reason: "limit" })] }), { label: "Nådde gränsen", tone: "warning" });
  for (const reason of ["steps-left", "ended", "wait-over"]) assert.equal(mark({ status: "done", events: [event(9, RUN_EVENTS.status, { status: "done", reason })] }).label, "Avslutad", reason);
  assert.deepEqual(mark({ status: "stopped" }), { label: "Stoppad", tone: "neutral" });
  assert.deepEqual(mark({ status: "failed" }), { label: "Misslyckades", tone: "danger" });
});

test("the credit line: the ceiling and what is used, and nothing where the run is not charged", () => {
  assert.equal(runCreditText({ creditCap: 30, chargedCredits: 4 }), "Högst 30 krediter. 4 använda hittills.");
  assert.equal(runCreditText({ creditCap: 1, chargedCredits: 1 }), "Högst 1 kredit. 1 använd hittills.");
  assert.equal(runCreditText({ creditCap: 30, chargedCredits: 0 }), "Högst 30 krediter. 0 använda hittills.");
  assert.equal(runCreditText({ creditCap: null, chargedCredits: 0 }), "");
});

test("which buttons a run shows in which state", () => {
  const none = { stop: false, stopping: false, goOn: false, approveAll: 0, end: false, question: null };
  const shown = (over: Partial<RunView>) => runControls(view(over));
  // Working: Stoppa, and nothing else.
  assert.deepEqual(shown({ status: "running" }), { ...none, stop: true });
  assert.deepEqual(shown({ status: "queued" }), { ...none, stop: true });
  assert.deepEqual(shown({ status: "running", stopRequested: true }), { ...none, stopping: true }, "Stoppa is pressed: it cannot be pressed again");
  // Waiting for Godkänn: Fortsätt; Godkänn alla only when more than three wait.
  assert.equal(APPROVE_ALL_ABOVE, 3);
  assert.deepEqual(shown({ status: "waiting", waitingFor: { kind: "approval", proposalIds: ["a", "b", "c"] } }), { ...none, goOn: true }, "three: no Godkänn alla");
  assert.deepEqual(shown({ status: "waiting", waitingFor: { kind: "approval", proposalIds: ["a", "b", "c", "d"] } }), { ...none, goOn: true, approveAll: 4 });
  // A question: its choices; neither Fortsätt nor Stoppa.
  assert.deepEqual(shown({ status: "waiting", waitingFor: { kind: "question", text: "Vilken kund?", options: ["Bageriet", "Skolan"] } }), { ...none, question: { text: "Vilken kund?", options: ["Bageriet", "Skolan"] } });
  // The credit ceiling: Fortsätt or Avsluta.
  assert.deepEqual(shown({ status: "waiting", waitingFor: { kind: "credits" } }), { ...none, goOn: true, end: true });
  assert.deepEqual(shown({ status: "waiting", waitingFor: null }), none);
  for (const status of ["done", "failed", "stopped"]) assert.deepEqual(shown({ status, waitingFor: { kind: "credits" } }), none, `${status}: an ended run has no buttons`);
});

test("the figure thinks while a run works, and follows the chat otherwise", () => {
  const idle = assistantMood({ sending: false, streaming: false, outcome: null });
  assert.equal(moodWithRun(idle, null), "idle");
  assert.equal(moodWithRun(idle, { status: "running" }), "thinking");
  assert.equal(moodWithRun(idle, { status: "queued" }), "thinking");
  assert.equal(moodWithRun(assistantMood({ sending: false, streaming: false, outcome: "answered" }), { status: "running" }), "thinking", "a run that works comes before how the last question ended");
  assert.equal(moodWithRun(idle, { status: "waiting" }), "idle", "a run that waits for the person does not think");
  assert.equal(moodWithRun(assistantMood({ sending: false, streaming: false, outcome: "answered" }), { status: "done" }), "done");
  assert.equal(moodWithRun(assistantMood({ sending: false, streaming: false, outcome: "failed" }), { status: "failed" }), "failed");
});

test("the panel follows a run through the shared parts, and a company without runs gets nothing new", () => {
  const panel = readFileSync("features/ai/assistant-panel.tsx", "utf8");
  assert.match(panel, /if \(result\.mode === "RUN" && result\.run\) \{/, "only the chat's answer with mode RUN starts the following");
  assert.match(panel, /moodWithRun\(assistantMood\(\{ sending, streaming: messages\.some\(\(message\) => message\.streaming\), outcome \}\), run\)/);
  assert.match(panel, /useSearchParams\(\)\.get\("assistant"\)/, "the notice's link opens the chat on its conversation");
  const hook = readFileSync("features/ai/use-agent-run.ts", "utf8");
  assert.match(hook, /runPollMs\(\{ status: run\.status, panelOpen: open, tabHidden \}\)/, "the interval is the pure rule's");
  assert.match(hook, /document\.addEventListener\("visibilitychange", update\)/);
  assert.match(hook, /\?conversation=\$\{encodeURIComponent\(conversationId\)\}&after=0/, "a conversation's run is taken up again when it is opened");
  const parts = readFileSync("features/ai/agent-run.tsx", "utf8");
  for (const shared of ["FoldRow", "StatusPill", "ThinkingBubble", "AnswerBody", "ChatChip"]) assert.match(parts, new RegExp(`<${shared}\\b`), `${shared} is the shared one`);
  assert.doesNotMatch(parts, /animate-spin/, "never a spinner in the chat");
  // The assistant's name is read from one place, never written here.
  for (const text of [hook, parts]) assert.doesNotMatch(text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""), /HINTEGO|Workflow AI/);
});
