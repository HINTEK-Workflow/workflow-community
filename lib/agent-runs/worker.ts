// The runs' worker (HINTEGO ai som agent, steg 1, 2026-12-13). It lives in the app's own process – no new service, no queue beside
// the database: a run is a row with a status and a lock, and the worker takes the rows that are due. It is woken when a run is
// started or the person has answered (`wakeAgentRunWorker`) and looks by itself every fifteen seconds, so a run whose worker died
// is taken up again when its lock has run out. At most three runs are worked on at a time in a process.
//
// It also gives back reservations in the credit ledger that nobody finished (a process that died between the reservation and the
// settlement), whoever made them: after thirty minutes no answer is still on its way.
import "server-only";
import { compensateFailedAiRun } from "@/lib/ai/run-ledger";
import { ABANDONED_AI_RUN_MS, ABANDONED_SWEEP_MS, WORKER_MAX_RUNS, WORKER_POLL_MS } from "./limits";
import { processRun, type EngineDeps } from "./engine";
import { abandonedAiRuns, dueRunIds, endExpiredWaits } from "./store";

type WorkerState = { started: boolean; busy: Set<string>; ticking: boolean; again: boolean; lastSweep: number };
const KEY = Symbol.for("workflow.agentRunWorker");
const holder = globalThis as unknown as Record<symbol, WorkerState | undefined>;
// One state per process, also when the module is loaded twice (the dev server's reloads).
const state: WorkerState = holder[KEY] ?? (holder[KEY] = { started: false, busy: new Set(), ticking: false, again: false, lastSweep: 0 });

/** Never under a test or a build: there a run is worked on only when the test itself asks (`processRun`, `workDueRuns`). */
const mayStart = () => process.env.NEXT_PHASE !== "phase-production-build" && process.env.NODE_ENV !== "test" && !process.env.NODE_TEST_CONTEXT;

/** Gives back the ledger's abandoned reservations; returns how many. */
export async function sweepAbandonedAiRuns(now = new Date()): Promise<number> {
  const rows = await abandonedAiRuns(new Date(now.getTime() - ABANDONED_AI_RUN_MS), now);
  let count = 0;
  for (const row of rows) {
    try {
      const result = await compensateFailedAiRun({ organizationId: row.organizationId, runId: row.id, actorId: row.actorId, failureCode: "ABANDONED" }, now);
      if (result.compensated) count += 1;
    } catch { /* finished in the meantime, or its wallet could not be locked: the next sweep looks again */ }
  }
  if (count) console.info(`[agent-run] ${count} abandoned AI reservations given back`);
  return count;
}

/** Works a run, round after round, until it waits, ends or is another worker's. */
async function work(runId: string, deps?: Partial<EngineDeps>) {
  for (let rounds = 0; rounds < 50; rounds += 1) {
    const result = await processRun(runId, deps);
    if (result !== "again") return result;
  }
  return "again" as const;
}

/**
 * Everything that is due right now, one run at a time, until nothing is: for the tests and for a command line. Returns the runs
 * worked on with how each ended.
 */
export async function workDueRuns(deps?: Partial<EngineDeps>): Promise<{ id: string; result: string }[]> {
  const now = () => deps?.now?.() ?? new Date();
  const results: { id: string; result: string }[] = [];
  await endExpiredWaits(now());
  for (let pass = 0; pass < 20; pass += 1) {
    const ids = (await dueRunIds(now(), 20)).filter((id) => !results.some((item) => item.id === id && item.result !== "again"));
    if (!ids.length) break;
    for (const id of ids) results.push({ id, result: await work(id, deps) });
  }
  return results;
}

async function tick() {
  if (state.ticking) { state.again = true; return; }
  state.ticking = true;
  try {
    do {
      state.again = false;
      const now = new Date();
      await endExpiredWaits(now);
      if (now.getTime() - state.lastSweep >= ABANDONED_SWEEP_MS) { state.lastSweep = now.getTime(); await sweepAbandonedAiRuns(now); }
      const free = WORKER_MAX_RUNS - state.busy.size;
      if (free <= 0) break;
      const ids = (await dueRunIds(now, free + state.busy.size)).filter((id) => !state.busy.has(id)).slice(0, free);
      for (const id of ids) {
        state.busy.add(id);
        void work(id).catch((error) => console.error(`[agent-run ${id}] worker`, error instanceof Error ? error.name : "error"))
          // A finished run leaves room for the next one in the queue.
          .finally(() => { state.busy.delete(id); void tick(); });
      }
    } while (state.again);
  } catch (error) {
    console.warn(`[agent-run] worker: ${error instanceof Error ? error.name : "error"}`);
  } finally {
    state.ticking = false;
  }
}

/** Starts the worker in this process, once. Called when the server has started (ee/server.ts, serverStarted). */
export function startAgentRunWorker() {
  if (state.started || !mayStart()) return;
  state.started = true;
  const every = setInterval(() => void tick(), WORKER_POLL_MS);
  every.unref?.();
  const first = setTimeout(() => void tick(), 5_000);
  first.unref?.();
}

/** Whether this process is the one that works on runs (the app's own server): there, and only there, a run's notice is sent on. */
export const agentRunWorkerStarted = () => state.started;

/** A run was started or the person has answered: look for work now. Nothing happens where the worker is not started (tests). */
export function wakeAgentRunWorker() {
  if (!state.started) return;
  setImmediate(() => void tick());
}
