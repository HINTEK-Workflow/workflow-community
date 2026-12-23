import assert from "node:assert/strict";
import { test } from "node:test";
import { runningToolText } from "../lib/agent-runs/tools";
import { answerStream, STREAM_QUIET_MS } from "../lib/ai/answer-stream";

// A sign of life while a tool works (2026-12-21): the chat's stream is never quiet for long, and a run in the background tells which
// tool is running before its step is there.
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("the chat's stream sends an empty line while it is quiet, and nothing but whole JSON lines besides", async () => {
  assert.ok(STREAM_QUIET_MS <= 30_000, "well under the minute a server in between waits");
  const stream = answerStream(async (send) => { send({ type: "step", text: "Listar arbetsordrar" }); await wait(120); send({ type: "done", status: 200, body: { ok: true } }); }, 20);
  const lines = (await new Response(stream).text()).split("\n");
  const events = lines.filter((line) => line.trim()).map((line) => JSON.parse(line) as { type: string });
  assert.deepEqual(events.map((event) => event.type), ["step", "done"]);
  const between = lines.slice(lines.findIndex((line) => line.includes("step")) + 1, lines.findIndex((line) => line.includes("done")));
  assert.ok(between.length >= 2 && between.every((line) => line === ""), `the tool's time has its signs of life (${between.length})`);
});

test("the stream closes when the answer fails and stops when the person leaves", async () => {
  assert.equal((await new Response(answerStream(async () => { throw new Error("boom"); }, 20)).text()).trim(), "", "closed without a last line, which the panel tells as an answer that never came");
  let sent = 0;
  let over = () => {};
  const finished = new Promise<void>((resolve) => { over = resolve; });
  const stream = answerStream(async (send) => { for (let index = 0; index < 5; index += 1) { await wait(10); send({ type: "delta", text: "a" }); sent += 1; } over(); }, 5);
  const reader = stream.getReader();
  await reader.read();
  await reader.cancel();
  await finished;
  assert.equal(sent, 5, "what goes on after the person left writes to nobody and does not throw");
});

test("a run tells which tool is running, by its title only", () => {
  const state = (...names: string[]) => ({ round: { turn: { pending: names.map((name, index) => ({ name, callId: `c${index}`, argumentsJson: "{\"query\":\"Bageriet AB\"}" })) } } });
  assert.equal(runningToolText(state("list_planned_activities")), "Listar planering");
  assert.equal(runningToolText(state("search", "search")), "Söker i Workflow");
  assert.equal(runningToolText(state("search", "propose_work_order")), "Söker i Workflow och 1 till");
  assert.equal(runningToolText(state("plan", "find_tools", "ask_person")), null, "the run's own bookkeeping is not told");
  for (const quiet of [null, undefined, {}, { round: null }, { round: { turn: null } }, { round: { turn: { pending: [] } } }, { round: { turn: { pending: "x" } } }]) assert.equal(runningToolText(quiet), null);
  assert.equal(JSON.stringify(runningToolText(state("search"))).includes("Bageriet"), false);
});
