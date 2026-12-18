// A run started with a message, and what the person does with it afterwards (HINTEGO ai som agent, steg 1, 2026-12-13). This is
// what the chat's entry, the route /api/ai/runs, the panel and Godkänn call; none of them is built here. Every function takes the
// person (the company and the user of the server's own session) and only ever touches that person's own runs in that company.
import "server-only";
import { prisma } from "@/lib/db";
import { getAiSharingPolicy, mayRunInBackground } from "@/lib/ai/sharing-policy";
import { abortLocalRun, defaultEngineDeps, newLoopState, readLoopState, roundQuote, STOPPED_TEXT, type EngineDeps } from "./engine";
import { CREDIT_CAP_ROUNDS, creditCapFor, RUNS_PER_PERSON, RUNS_QUEUED_PER_PERSON, RUN_WAIT_MS } from "./limits";
import { keepRunPhoto, type RunPhoto } from "./photo";
import { AGENT_RUN_STATUSES, readWaitingFor, RUN_EVENTS } from "./model";
import { activeRunInConversation, activeRunsOf, createMessageRun, markStopRequested, messageRunKey, personChange, personHasAccess, readRunView, runProposals, type RunView } from "./store";
import { wakeAgentRunWorker } from "./worker";

export type RunPerson = { organizationId: string; userId: string };
type StartDeps = Pick<EngineDeps, "now" | "notReady" | "pricing"> & { wake: () => void };
const startDeps = (given: Partial<StartDeps> = {}): StartDeps => ({ now: defaultEngineDeps.now, notReady: defaultEngineDeps.notReady, pricing: defaultEngineDeps.pricing, wake: wakeAgentRunWorker, ...given });

export const BACKGROUND_OFF_TEXT = "Arbete i bakgrunden är avstängt för företaget. Företagets admin slår på det under Inställningar → Arbetssätt.";

/** May this company's people start runs that work in the background? The admin's switch, off from the start. */
export async function backgroundRunsAllowed(organizationId: string): Promise<boolean> {
  return mayRunInBackground(await getAiSharingPolicy(organizationId));
}

/** A photo as the chat's entry hands it over: what the run keeps about it, and the photo itself for the process's memory. */
export type SentPhoto = RunPhoto & { dataUrl: string };
const photoFacts = (photo?: SentPhoto): RunPhoto | null => photo ? { messageId: photo.messageId, tokens: photo.tokens, fresh: photo.fresh, attachmentId: photo.attachmentId } : null;

export type StartRunResult = { ok: true; runId: string; created: boolean } | { ok: false; code: "off" | "message" | "busy" | "queue" | "not-ready" | "no-access"; reason: string };

/**
 * Starts a run from the person's own message in the person's own conversation: the message's text is the goal. Refused – with a
 * text for the person – when the company's switch is off, when the conversation already has a run that is not ended, when the
 * person's queue is full and when the AI model may not run. A photo goes along (#71): it is kept in this process's memory while the run
 * works, never in the database (./photo.ts). The same message started twice gives the run that is already there.
 */
export async function startRunFromMessage(person: RunPerson, input: { conversationId: string; messageId: string; photo?: SentPhoto; photoKept?: boolean }, given: Partial<StartDeps> = {}): Promise<StartRunResult> {
  const deps = startDeps(given);
  if (!(await backgroundRunsAllowed(person.organizationId))) return { ok: false, code: "off", reason: BACKGROUND_OFF_TEXT };
  if (!(await personHasAccess(person))) return { ok: false, code: "no-access", reason: "Du har inte åtkomst till företaget." };
  const message = await prisma.aiMessage.findFirst({
    where: { id: input.messageId, conversationId: input.conversationId, organizationId: person.organizationId, authorId: person.userId, role: "USER", conversation: { createdById: person.userId, status: "ACTIVE" } },
    select: { id: true, content: true },
  });
  if (!message || !message.content.trim()) return { ok: false, code: "message", reason: "Meddelandet finns inte." };
  const existing = await prisma.agentRun.findUnique({ where: { organizationId_runKey: { organizationId: person.organizationId, runKey: messageRunKey(message.id) } }, select: { id: true, ownerId: true } });
  if (existing) return existing.ownerId === person.userId ? { ok: true, runId: existing.id, created: false } : { ok: false, code: "message", reason: "Meddelandet finns inte." };
  const active = await activeRunsOf(person, input.conversationId);
  if (active.inConversation) return { ok: false, code: "busy", reason: "Konversationen har redan ett arbete som pågår. Vänta tills det är klart, eller stoppa det." };
  if (active.working >= RUNS_PER_PERSON + RUNS_QUEUED_PER_PERSON) return { ok: false, code: "queue", reason: "Du har redan flera arbeten i kö. Vänta tills något av dem är klart." };
  const notReady = await deps.notReady(person.organizationId);
  if (notReady) return { ok: false, code: "not-ready", reason: notReady };
  // The run's ceiling: six rounds counted with the price list (svar 2, 2026-12-13). Null where no credits are charged.
  let creditCap: number | null;
  try {
    const pricing = await deps.pricing(person.organizationId);
    creditCap = pricing.free ? null : creditCapFor(roundQuote(pricing).reservedCredits);
  } catch (error) { return { ok: false, code: "not-ready", reason: error instanceof Error ? error.message.slice(0, 300) : "Priset kunde inte läsas." }; }
  const now = deps.now();
  const run = await createMessageRun({ organizationId: person.organizationId, ownerId: person.userId, conversationId: input.conversationId, startMessageId: message.id, goal: message.content.slice(0, 8_000), creditCap, loopState: JSON.parse(JSON.stringify(newLoopState({ photo: photoFacts(input.photo), photoKept: input.photoKept }))), now });
  if (!run) return { ok: false, code: "message", reason: "Arbetet kunde inte startas." };
  if (input.photo) keepRunPhoto(person.organizationId, input.photo.messageId, input.photo.dataUrl, now.getTime());
  deps.wake();
  return { ok: true, runId: run.id, created: true };
}

/** The run for its owner with the steps after `afterSeq` (the panel's cursor); null when it is not the person's own. */
export function readRun(person: RunPerson, runId: string, afterSeq = 0, now = new Date()): Promise<RunView | null> {
  return readRunView(person, runId, afterSeq, now);
}

/** The conversation's run that is not ended, for the person; null when there is none. */
export async function activeRunForConversation(person: RunPerson, conversationId: string, afterSeq = 0, now = new Date()): Promise<RunView | null> {
  const run = await activeRunInConversation(person, conversationId);
  return run ? readRunView(person, run.id, afterSeq, now) : null;
}

export type RunActionResult = { ok: true; status: string } | { ok: false; reason: string };
const NOT_FOUND: RunActionResult = { ok: false, reason: "Arbetet finns inte eller är redan avslutat." };

/**
 * Stoppa. A run that is being worked on is marked, and its worker stops the model call (at once in this process, within two seconds
 * in another); a run that waits or is queued is stopped here. What is already approved stays; what waits for Godkänn stays too.
 */
export async function stopRun(person: RunPerson, runId: string, now = new Date()): Promise<RunActionResult> {
  if (await markStopRequested({ id: runId, owner: person }, now)) {
    abortLocalRun(runId);
    wakeAgentRunWorker();
    return { ok: true, status: "running" };
  }
  const text = STOPPED_TEXT;
  const stopped = await personChange({ id: runId, owner: person }, ["queued", "waiting"], { status: "stopped", waitingFor: null, loopState: null, message: text, finished: now, release: true }, [{ action: RUN_EVENTS.status, data: { status: "stopped", reason: "stop", text } }], now);
  if (stopped) return { ok: true, status: "stopped" };
  // Taken by a worker between the two tries: mark it after all.
  if (await markStopRequested({ id: runId, owner: person }, now)) { abortLocalRun(runId); return { ok: true, status: "running" }; }
  return NOT_FOUND;
}

/**
 * The person's answer to the run's question, or anything else the person writes to a run that is not ended: the run gets the text
 * with its next round and is queued. While a round is working, the text is a step of its own (kind "note"): the worker owns the
 * run's saved state then, so the round ends after the model call it is in and the next round reads the text as a new instruction.
 * `messageSaved`: the text is already a message in the conversation (the chat's entry saved it); otherwise it is saved here, so
 * the conversation reads right afterwards.
 */
export async function answerRun(person: RunPerson, runId: string, text: string, options: { messageSaved?: boolean; photo?: SentPhoto; now?: Date; wake?: () => void } = {}): Promise<RunActionResult> {
  const now = options.now ?? new Date();
  const photo = photoFacts(options.photo);
  if (options.photo) keepRunPhoto(person.organizationId, options.photo.messageId, options.photo.dataUrl, now.getTime());
  const said = text.replace(/\s+/g, " ").trim().slice(0, 2_000);
  if (!said) return { ok: false, reason: "Svaret är tomt." };
  const changed = await personChange({ id: runId, owner: person }, ["waiting", "queued", "running"], (run) => {
    if (run.status === "running") return {};
    const waiting = readWaitingFor(run.waitingFor);
    const loop = readLoopState(run.loopState);
    loop.said = [...loop.said, waiting?.kind === "question" ? `Fråga: ${waiting.text} Personens svar: ${said}` : `Personen skrev: ${said}`].slice(-10);
    if (photo) loop.photo = { ...photo, read: false };
    // An answer to a question, or a message while proposals wait or the ceiling is reached, sets the run going again; the ceiling
    // itself is only raised by Fortsätt, so a run that waits for credits stays waiting.
    const goOn = run.status === "waiting" && waiting?.kind !== "credits";
    return { loopState: JSON.parse(JSON.stringify(loop)), ...(goOn ? { status: "queued" as const, waitingFor: null, nextAttemptAt: now } : {}) };
  }, (run) => [{ action: RUN_EVENTS.person, data: { kind: run.status === "running" ? "note" : "answer", text: said, ...(photo ? { photo } : {}) } }], now);
  if (!changed) return NOT_FOUND;
  if (!options.messageSaved) {
    await prisma.$transaction(async (tx) => {
      await tx.aiMessage.create({ data: { conversationId: changed.conversationId, organizationId: person.organizationId, authorId: person.userId, role: "USER", content: said } });
      await tx.aiConversation.update({ where: { id: changed.conversationId }, data: { lastMessageAt: now } });
    });
  }
  (options.wake ?? wakeAgentRunWorker)();
  return { ok: true, status: changed.status };
}

/**
 * Fortsätt. A run that waits at its credit ceiling gets six more rounds (and its ceiling raised by as much); a run that waits for
 * Godkänn goes on without the proposals the person has not decided – they stay where they are and can still be approved, and the
 * next round is told that the person went on without them. A run that waits for an answer is answered, not continued.
 */
export async function continueRun(person: RunPerson, runId: string, given: Partial<StartDeps> = {}): Promise<RunActionResult> {
  const deps = startDeps(given);
  const now = deps.now();
  const view = await readRunView(person, runId, 2_147_483_647, now);
  if (!view || view.status !== "waiting" || !view.waitingFor) return NOT_FOUND;
  if (view.waitingFor.kind === "question") return { ok: false, reason: "Arbetet väntar på ditt svar på frågan." };
  if (!(await backgroundRunsAllowed(person.organizationId))) return { ok: false, reason: BACKGROUND_OFF_TEXT };
  let more: number | null = null;
  if (view.waitingFor.kind === "credits") {
    try {
      const pricing = await deps.pricing(person.organizationId);
      more = pricing.free ? null : creditCapFor(roundQuote(pricing).reservedCredits);
    } catch (error) { return { ok: false, reason: error instanceof Error ? error.message.slice(0, 300) : "Priset kunde inte läsas." }; }
  }
  const kind = view.waitingFor.kind;
  const passed = kind === "approval" ? (await runProposals({ id: runId, organizationId: person.organizationId, ownerId: person.userId }, now)).pendingIds : [];
  const changed = await personChange({ id: runId, owner: person }, ["waiting"], (run) => {
    if (readWaitingFor(run.waitingFor)?.kind !== kind) return null;
    const loop = readLoopState(run.loopState);
    if (kind === "credits") loop.roundsLeft += CREDIT_CAP_ROUNDS;
    else loop.passed = [...new Set([...loop.passed, ...passed])].slice(-100);
    return { status: "queued", waitingFor: null, message: null, nextAttemptAt: now, loopState: JSON.parse(JSON.stringify(loop)), ...(kind === "credits" && more !== null && run.creditCap !== null ? { creditCap: Math.max(run.creditCap, run.chargedCredits) + more } : {}) };
  }, [{ action: RUN_EVENTS.person, data: { kind: "continue", ...(passed.length ? { passed } : {}) } }], now);
  if (!changed) return NOT_FOUND;
  deps.wake();
  return { ok: true, status: changed.status };
}

/** Avsluta: the person ends a run that waits. What waits for Godkänn stays as it is. */
export async function endRun(person: RunPerson, runId: string, now = new Date()): Promise<RunActionResult> {
  const text = "Körningen avslutades.";
  const changed = await personChange({ id: runId, owner: person }, ["waiting"], { status: "done", waitingFor: null, loopState: null, message: text, finished: now, release: true }, [{ action: RUN_EVENTS.person, data: { kind: "end" } }, { action: RUN_EVENTS.status, data: { status: "done", reason: "ended", text } }], now);
  return changed ? { ok: true, status: changed.status } : NOT_FOUND;
}

const passedOf = async (runId: string) => readLoopState((await prisma.agentRun.findUnique({ where: { id: runId }, select: { loopState: true } }))?.loopState).passed;

export type RunDecision = "approved" | "rejected" | "undone";

/**
 * After Godkänn, Avvisa or Ångra on a proposal (the proposals' own route calls this when it has decided): the decision is written
 * as a step of the run the proposal belongs to, whatever the run is doing. When the run waits for Godkänn and nothing of it waits
 * any more, it is queued for its next round – once, however many proposals there were; while something still waits, the run
 * keeps waiting for the rest. A run that is ended gets the step and nothing else. Returns the run's id and status when the
 * proposal belongs to a run of the person's.
 */
export async function runAfterDecision(person: RunPerson, proposalId: string, options: { decision?: RunDecision; now?: Date; wake?: () => void } = {}): Promise<{ runId: string; status: string } | null> {
  const now = options.now ?? new Date();
  const proposal = await prisma.aiProposal.findFirst({ where: { id: proposalId, organizationId: person.organizationId, createdById: person.userId, agentRunId: { not: null } }, select: { agentRunId: true } });
  if (!proposal?.agentRunId) return null;
  const runId = proposal.agentRunId;
  // The decision itself is already saved, so whichever of two decisions at the same moment comes last here sees both; the run's
  // row is locked while its status is read, so the run is started once.
  const left = (await runProposals({ id: runId, organizationId: person.organizationId, ownerId: person.userId }, now, await passedOf(runId))).pendingIds;
  let queued = false;
  const after = await personChange({ id: runId, owner: person }, AGENT_RUN_STATUSES, (run) => {
    const waitsForApproval = run.status === "waiting" && readWaitingFor(run.waitingFor)?.kind === "approval";
    if (!waitsForApproval) return {};
    if (left.length) return { waitingFor: { kind: "approval", proposalIds: left }, nextAttemptAt: new Date(now.getTime() + RUN_WAIT_MS) };
    queued = true;
    return { status: "queued", waitingFor: null, nextAttemptAt: now };
  }, [{ action: RUN_EVENTS.person, data: { kind: "decision", proposalId, decision: options.decision ?? "approved", left: left.length } }], now);
  if (!after) return null;
  if (queued) (options.wake ?? wakeAgentRunWorker)();
  return { runId, status: after.status };
}

/** The run's proposals that wait for Godkänn and still can be approved, oldest first (Godkänn alla); none for another's run. */
export async function pendingProposalsOfRun(person: RunPerson, runId: string, now = new Date()): Promise<string[] | null> {
  const run = await prisma.agentRun.findFirst({ where: { id: runId, organizationId: person.organizationId, ownerId: person.userId, missionId: null }, select: { id: true } });
  if (!run) return null;
  const rows = await prisma.aiProposal.findMany({ where: { agentRunId: run.id, organizationId: person.organizationId, createdById: person.userId, status: "PENDING", proposedByMessageId: { not: null }, createdAt: { gt: new Date(now.getTime() - RUN_WAIT_MS) } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 100, select: { id: true } });
  return rows.map((row) => row.id);
}

export { wakeAgentRunWorker } from "./worker";
export type { RunView } from "./store";
