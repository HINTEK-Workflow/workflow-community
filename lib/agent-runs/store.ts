// A run in the database (HINTEGO ai som agent, steg 1, 2026-12-13). The run is a row in AgentRun – the same table as the missions'
// runs, told apart by the empty missionId – and its steps are rows in the AI log (AiRunEvent) numbered within the run.
//
// Who may write: a worker that has taken the run (`claimRun`) writes with its claim – the run's id and the number of the taking –
// and a write whose claim is no longer the run's changes nothing, so a worker that lost the run to another never overwrites it.
// The person's own actions (Stoppa, an answer, Fortsätt) are bound to the company and the owner and to the status they may change.
import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { proposalNote, shownCitations } from "@/lib/ai/conversation-notes";
import { RUN_LOCK_MS, RUN_WAIT_MS, RUNS_PER_PERSON, runLeft, type RunLeft } from "./limits";
import { readRunPhoto, type RunPhotoState } from "./photo";
import { runningToolText } from "./tools";
import { ACTIVE_RUN_STATUSES, readPlan, readWaitingFor, RUN_EVENTS, type AgentRunStatus, type RunEventAction, type RunPlan, type WaitingFor } from "./model";

type Db = Prisma.TransactionClient | typeof prisma;

/** The trigger of a run a person started with a message. */
export const MESSAGE_TRIGGER = "message";
export const messageRunKey = (messageId: string) => `message:${messageId}`;

const runSelect = {
  id: true, organizationId: true, ownerId: true, conversationId: true, startMessageId: true, trigger: true, status: true, attempts: true, lockedUntil: true, nextAttemptAt: true,
  goal: true, plan: true, waitingFor: true, loopState: true, activeMs: true, toolCalls: true, creditCap: true, chargedCredits: true, aiRunId: true,
  stopRequestedAt: true, lastSeenAt: true, draftText: true, message: true, createdAt: true, startedAt: true, finishedAt: true,
} satisfies Prisma.AgentRunSelect;
export type RunRow = Prisma.AgentRunGetPayload<{ select: typeof runSelect }>;
/** A run as the engine works with it: a run from a message always has its owner, its conversation and its goal. */
export type MessageRun = RunRow & { ownerId: string; conversationId: string; goal: string };
const asMessageRun = (row: RunRow | null): MessageRun | null => row && row.trigger === MESSAGE_TRIGGER && row.ownerId && row.conversationId && row.goal !== null ? row as MessageRun : null;

export type RunClaim = { id: string; attempts: number };
export type NewRunEvent = { action: RunEventAction; data: Record<string, unknown>; /** The round's run in the credit ledger, when the step was made in a round. */ aiRunId?: string | null };

// ---------- creating ----------

export async function createMessageRun(input: { organizationId: string; ownerId: string; conversationId: string; startMessageId: string; goal: string; creditCap: number | null; loopState: Prisma.InputJsonValue; now: Date }): Promise<MessageRun | null> {
  try {
    const row = await prisma.agentRun.create({
      data: {
        organizationId: input.organizationId, ownerId: input.ownerId, startedById: input.ownerId, conversationId: input.conversationId, startMessageId: input.startMessageId,
        runKey: messageRunKey(input.startMessageId), trigger: MESSAGE_TRIGGER, slotAt: input.now, nextAttemptAt: input.now, status: "queued", cost: "ai",
        goal: input.goal, creditCap: input.creditCap, loopState: input.loopState,
      },
      select: runSelect,
    });
    return asMessageRun(row);
  } catch (error) {
    // The message already started a run (a double click): that run is the answer.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
      return asMessageRun(await prisma.agentRun.findUnique({ where: { organizationId_runKey: { organizationId: input.organizationId, runKey: messageRunKey(input.startMessageId) } }, select: runSelect }));
    throw error;
  }
}

/** The person's runs that are not ended, in the company: how many, and whether the conversation already has one. */
export async function activeRunsOf(person: { organizationId: string; userId: string }, conversationId: string) {
  const rows = await prisma.agentRun.findMany({
    where: { organizationId: person.organizationId, ownerId: person.userId, missionId: null, trigger: MESSAGE_TRIGGER, status: { in: [...ACTIVE_RUN_STATUSES] } },
    select: { id: true, status: true, conversationId: true },
  });
  return { working: rows.filter((row) => row.status !== "waiting").length, inConversation: rows.find((row) => row.conversationId === conversationId) ?? null };
}

/** The conversation's run that is not ended, for the person (a message written there goes to it). */
export async function activeRunInConversation(person: { organizationId: string; userId: string }, conversationId: string): Promise<MessageRun | null> {
  return asMessageRun(await prisma.agentRun.findFirst({
    where: { organizationId: person.organizationId, ownerId: person.userId, conversationId, missionId: null, trigger: MESSAGE_TRIGGER, status: { in: [...ACTIVE_RUN_STATUSES] } },
    orderBy: { createdAt: "desc" }, select: runSelect,
  }));
}

// ---------- the worker's side ----------

/**
 * Takes the run with one conditional UPDATE: only a run from a message that is queued and due, or whose worker's lock has run out
 * (an interrupted run is taken up again), and only while the person has fewer than two runs working. The lock is held for two
 * minutes and renewed by the holder. Null when someone else has it or it is not to be taken.
 */
export async function claimRun(runId: string, now: Date): Promise<MessageRun | null> {
  const lockedUntil = new Date(now.getTime() + RUN_LOCK_MS);
  const taken = await prisma.$queryRaw<{ id: string }[]>`
    UPDATE "AgentRun" a SET "status" = 'running', "lockedUntil" = ${lockedUntil}, "attempts" = a."attempts" + 1, "startedAt" = COALESCE(a."startedAt", ${now})
    WHERE a."id" = ${runId} AND a."missionId" IS NULL AND a."trigger" = ${MESSAGE_TRIGGER}
      AND ((a."status" = 'queued' AND a."nextAttemptAt" <= ${now}) OR (a."status" = 'running' AND a."lockedUntil" < ${now}))
      AND (SELECT count(*) FROM "AgentRun" o WHERE o."ownerId" = a."ownerId" AND o."organizationId" = a."organizationId" AND o."id" <> a."id" AND o."missionId" IS NULL
            AND o."status" = 'running' AND o."lockedUntil" >= ${now}) < ${RUNS_PER_PERSON}
    RETURNING a."id"`;
  if (!taken.length) return null;
  return asMessageRun(await prisma.agentRun.findUnique({ where: { id: runId }, select: runSelect }));
}

/** Runs to take, oldest first: queued and due, or running with a lock that has run out. */
export async function dueRunIds(now: Date, limit: number): Promise<string[]> {
  const rows = await prisma.agentRun.findMany({
    where: { missionId: null, trigger: MESSAGE_TRIGGER, OR: [{ status: "queued", nextAttemptAt: { lte: now } }, { status: "running", lockedUntil: { lt: now } }] },
    orderBy: { nextAttemptAt: "asc" }, take: limit, select: { id: true },
  });
  return rows.map((row) => row.id);
}

/** Renews the holder's lock; false when the run is no longer the holder's. */
export async function renewRunLock(claim: RunClaim, now: Date): Promise<boolean> {
  const renewed = await prisma.agentRun.updateMany({ where: { id: claim.id, attempts: claim.attempts, status: "running" }, data: { lockedUntil: new Date(now.getTime() + RUN_LOCK_MS) } });
  return renewed.count > 0;
}

/** Whether the person has pressed Stoppa (or the run is no longer the holder's: then the holder stops as well). */
export async function stopRequested(claim: RunClaim): Promise<boolean> {
  const row = await prisma.agentRun.findUnique({ where: { id: claim.id }, select: { stopRequestedAt: true, attempts: true, status: true } });
  return !row || row.attempts !== claim.attempts || row.status !== "running" || row.stopRequestedAt !== null;
}

export type RunPatch = {
  status?: AgentRunStatus;
  plan?: RunPlan | null;
  waitingFor?: WaitingFor | null;
  /** undefined leaves it; null empties it. */
  loopState?: Prisma.InputJsonValue | null;
  addActiveMs?: number;
  addToolCalls?: number;
  addCredits?: number;
  creditCap?: number | null;
  aiRunId?: string | null;
  draftText?: string | null;
  message?: string | null;
  nextAttemptAt?: Date;
  /** true releases the lock (the run is no longer worked on). */
  release?: boolean;
  finished?: Date;
};

const json = (value: Prisma.InputJsonValue | null | undefined) => value === undefined ? undefined : value === null ? Prisma.DbNull : value;

function patchData(patch: RunPatch): Prisma.AgentRunUpdateInput {
  return {
    ...(patch.status ? { status: patch.status } : {}),
    ...(patch.plan !== undefined ? { plan: json(patch.plan as Prisma.InputJsonValue | null) } : {}),
    ...(patch.waitingFor !== undefined ? { waitingFor: json(patch.waitingFor as Prisma.InputJsonValue | null) } : {}),
    ...(patch.loopState !== undefined ? { loopState: json(patch.loopState) } : {}),
    ...(patch.addActiveMs ? { activeMs: { increment: Math.max(0, Math.round(patch.addActiveMs)) } } : {}),
    ...(patch.addToolCalls ? { toolCalls: { increment: patch.addToolCalls } } : {}),
    ...(patch.addCredits ? { chargedCredits: { increment: patch.addCredits } } : {}),
    ...(patch.creditCap !== undefined ? { creditCap: patch.creditCap } : {}),
    ...(patch.aiRunId !== undefined ? { aiRunId: patch.aiRunId } : {}),
    ...(patch.draftText !== undefined ? { draftText: patch.draftText } : {}),
    ...(patch.message !== undefined ? { message: patch.message === null ? null : patch.message.slice(0, 500) } : {}),
    ...(patch.nextAttemptAt ? { nextAttemptAt: patch.nextAttemptAt } : {}),
    ...(patch.release ? { lockedUntil: null } : {}),
    ...(patch.finished ? { finishedAt: patch.finished } : {}),
  };
}

/** Writes steps numbered after the run's latest; the caller holds the run's row lock. */
async function appendEvents(tx: Prisma.TransactionClient, run: { id: string; organizationId: string; ownerId: string | null }, events: readonly NewRunEvent[]) {
  if (!events.length) return;
  const last = await tx.aiRunEvent.aggregate({ where: { agentRunId: run.id }, _max: { seq: true } });
  let seq = last._max.seq ?? 0;
  await tx.aiRunEvent.createMany({
    data: events.map((event) => ({ agentRunId: run.id, seq: (seq += 1), runId: event.aiRunId ?? null, organizationId: run.organizationId, actorId: run.ownerId, action: event.action, data: event.data as Prisma.InputJsonValue })),
  });
}

/**
 * The holder's write: the run's fields and its new steps in one transaction, only while the claim is the run's (it is still running
 * and nobody has taken it since). Returns false when the run was lost – then nothing was written – and whether Stoppa is asked.
 */
export async function saveRun(claim: RunClaim, patch: RunPatch, events: readonly NewRunEvent[] = [], options: { /** Write nothing when the person has written to the run after this step (the run's row is locked, so none can come in between). */ unlessNoteAfter?: number } = {}): Promise<{ held: boolean; stop: boolean; note: boolean }> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; organizationId: string; ownerId: string | null; stopRequestedAt: Date | null }[]>`
      SELECT "id", "organizationId", "ownerId", "stopRequestedAt" FROM "AgentRun" WHERE "id" = ${claim.id} AND "attempts" = ${claim.attempts} AND "status" = 'running' FOR UPDATE`;
    const row = rows[0];
    if (!row) return { held: false, stop: true, note: false };
    if (options.unlessNoteAfter !== undefined && (await runNotesAfter(claim.id, options.unlessNoteAfter, tx)).length) return { held: true, stop: row.stopRequestedAt !== null, note: true };
    await appendEvents(tx, row, events);
    const data = patchData(patch);
    if (Object.keys(data).length) await tx.agentRun.update({ where: { id: claim.id }, data });
    return { held: true, stop: row.stopRequestedAt !== null, note: false };
  });
}

/**
 * What the person wrote to the run while a round was working (the steps "run_person" of the kind "note"), after step `afterSeq`.
 * A worker owns the run's saved state while it works, so the person's words wait here, as steps, until a round takes them.
 */
export async function runNotesAfter(runId: string, afterSeq: number, db: Db = prisma): Promise<{ seq: number; text: string; photo: RunPhotoState | null }[]> {
  const rows = await db.aiRunEvent.findMany({ where: { agentRunId: runId, action: RUN_EVENTS.person, seq: { gt: afterSeq }, data: { path: ["kind"], equals: "note" } }, orderBy: { seq: "asc" }, take: 20, select: { seq: true, data: true } });
  return rows.flatMap((row) => { const text = (row.data as { text?: unknown } | null)?.text; return typeof text === "string" && text && row.seq !== null ? [{ seq: row.seq, text, photo: readRunPhoto((row.data as { photo?: unknown }).photo) }] : []; });
}

/** The answer while it is written; outside the transactions, and only while the claim is the run's. */
export async function saveDraft(claim: RunClaim, text: string | null) {
  await prisma.agentRun.updateMany({ where: { id: claim.id, attempts: claim.attempts, status: "running" }, data: { draftText: text === null ? null : text.slice(0, 12_000) } });
}

export const readRun = async (runId: string): Promise<MessageRun | null> => asMessageRun(await prisma.agentRun.findUnique({ where: { id: runId }, select: runSelect }));

/** Whether the person still is an active member of an active company (asked before every tool call). */
export async function personHasAccess(person: { organizationId: string; userId: string }): Promise<boolean> {
  const member = await prisma.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId: person.organizationId, userId: person.userId } },
    select: { isActive: true, organization: { select: { isActive: true } }, user: { select: { isActive: true } } },
  });
  return Boolean(member?.isActive && member.organization.isActive && member.user.isActive);
}

/**
 * The run's proposals: those that wait for Godkänn (and still can be approved), and what the person did with the others –
 * `decisions`, the notes the next round reads, with the id and the link of what a Godkänn created (lib/ai/conversation-notes.ts).
 * A proposal that is being carried out right now (the short claim ACCEPTED) still waits. `passed`: proposals the person went on
 * without deciding (Fortsätt); the run no longer waits for them, they stay where they are and can still be approved, and the next
 * round is told so.
 */
export async function runProposals(run: { id: string; organizationId: string; ownerId: string }, now: Date, passed: readonly string[] = []) {
  const rows = await prisma.aiProposal.findMany({
    where: { agentRunId: run.id, organizationId: run.organizationId, createdById: run.ownerId }, orderBy: { createdAt: "asc" }, take: 100,
    select: { id: true, kind: true, status: true, payload: true, result: true, proposedByMessageId: true, createdAt: true },
  });
  const waits = (row: { status: string; createdAt: Date }) => (row.status === "PENDING" || row.status === "ACCEPTED") && now.getTime() - row.createdAt.getTime() < RUN_WAIT_MS;
  const skipped = new Set(passed);
  const pendingIds = rows.filter((row) => waits(row) && !skipped.has(row.id)).map((row) => row.id);
  const decisions = rows.flatMap((row) => {
    const note = proposalNote(row);
    if (!note) return [];
    if (row.status !== "PENDING" && row.status !== "ACCEPTED") return [note.text];
    return skipped.has(row.id) && waits(row) ? [`Personen gick vidare utan att avgöra det här: ${note.text}`] : [];
  });
  const createdIds = rows.flatMap((row) => row.status === "APPLIED" ? proposalNote(row)?.refs.map((ref) => ref.id) ?? [] : []);
  return { pendingIds, decisions, createdIds };
}

/** The answer's proposals belong to its message, so the conversation shows them again when it is opened. */
export async function linkProposalsToMessage(run: { id: string; organizationId: string }, messageId: string) {
  await prisma.aiProposal.updateMany({ where: { agentRunId: run.id, organizationId: run.organizationId, proposedByMessageId: null }, data: { proposedByMessageId: messageId } });
}

/** Proposals of the run that no answer showed (a round that failed or was stopped) are never offered. */
export async function expireUnansweredProposals(run: { id: string; organizationId: string }) {
  await prisma.aiProposal.updateMany({ where: { agentRunId: run.id, organizationId: run.organizationId, proposedByMessageId: null, status: "PENDING" }, data: { status: "EXPIRED" } });
}

/** Runs that have waited for the person past their time are ended; what waits for Godkänn stays as it is. Returns their ids. */
export async function endExpiredWaits(now: Date): Promise<string[]> {
  const rows = await prisma.agentRun.findMany({ where: { missionId: null, trigger: MESSAGE_TRIGGER, status: "waiting", nextAttemptAt: { lte: now } }, select: { id: true }, take: 50 });
  const ended: string[] = [];
  for (const row of rows) {
    const text = "Körningen väntade på dig i 24 timmar och avslutades. Be om arbetet igen om det ska fortsätta.";
    if (await personChange({ id: row.id }, ["waiting"], { status: "done", waitingFor: null, loopState: null, message: text, finished: now, release: true }, [{ action: RUN_EVENTS.status, data: { status: "done", reason: "wait-over", text } }], now)) ended.push(row.id);
  }
  return ended;
}

// ---------- the person's side ----------

/**
 * A change made outside a worker (Stoppa, an answer, Fortsätt, the wait running out): only while the run has one of the statuses
 * `from`, and – when `owner` is given – only the owner's own run in the company. Returns the run after the change, or null.
 */
export async function personChange(where: { id: string; owner?: { organizationId: string; userId: string } }, from: readonly AgentRunStatus[], patch: RunPatch | ((run: MessageRun) => RunPatch | null), events: readonly NewRunEvent[] | ((run: MessageRun) => readonly NewRunEvent[]), now: Date): Promise<MessageRun | null> {
  void now;
  return prisma.$transaction(async (tx) => {
    const owner = where.owner;
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "AgentRun" WHERE "id" = ${where.id} AND "missionId" IS NULL AND "trigger" = ${MESSAGE_TRIGGER} AND "status" = ANY(${[...from]})
        AND (${owner?.organizationId ?? null}::text IS NULL OR ("organizationId" = ${owner?.organizationId ?? null} AND "ownerId" = ${owner?.userId ?? null})) FOR UPDATE`;
    if (!locked.length) return null;
    const run = asMessageRun(await tx.agentRun.findUnique({ where: { id: where.id }, select: runSelect }));
    if (!run) return null;
    const change = typeof patch === "function" ? patch(run) : patch;
    if (!change) return null;
    await appendEvents(tx, run, typeof events === "function" ? events(run) : events);
    return asMessageRun(await tx.agentRun.update({ where: { id: run.id }, data: patchData(change), select: runSelect }));
  });
}

/** Stoppa on a run that is being worked on: the holder sees the mark and stops. */
export async function markStopRequested(where: { id: string; owner: { organizationId: string; userId: string } }, now: Date): Promise<boolean> {
  const marked = await prisma.agentRun.updateMany({ where: { id: where.id, organizationId: where.owner.organizationId, ownerId: where.owner.userId, missionId: null, status: "running", stopRequestedAt: null }, data: { stopRequestedAt: now } });
  return marked.count > 0;
}

// ---------- reading for the panel ----------

export type RunEventView = { seq: number; action: string; data: unknown; createdAt: string };
export type RunMessageView = { id: string; role: string; content: string; citations: unknown[]; model: string | null; createdAt: string; proposals: { id: string; kind: string; status: string; payload: unknown; result: unknown }[] };
export type RunView = {
  id: string;
  conversationId: string;
  startMessageId: string | null;
  status: string;
  goal: string;
  plan: RunPlan | null;
  waitingFor: WaitingFor | null;
  /** Credits charged so far and the run's ceiling (null: the run is not charged credits). */
  chargedCredits: number;
  creditCap: number | null;
  left: RunLeft;
  /** The answer while it is written; null between the answers. */
  draftText: string | null;
  /** Why the run ended or what it tells the person, in the server's own words. */
  message: string | null;
  /** The tool that is running right now, in the panel's words; its step (`events`) comes when it is done. Null when none is. */
  doing: string | null;
  stopRequested: boolean;
  /** The steps after the cursor, in order, and the number of the latest step read (the next cursor). */
  events: RunEventView[];
  lastSeq: number;
  /** The run's answers in the conversation, oldest first, with their proposals. */
  messages: RunMessageView[];
  createdAt: string;
  finishedAt: string | null;
};

/**
 * A run for its owner, with the steps after `after` (the panel's cursor). Null when the run is not the person's own in the company.
 * Reading it also notes that the panel has the run in view (`lastSeenAt`), which decides whether a notice is sent.
 */
export async function readRunView(viewer: { organizationId: string; userId: string }, runId: string, after = 0, now = new Date(), db: Db = prisma): Promise<RunView | null> {
  const run = asMessageRun(await db.agentRun.findFirst({ where: { id: runId, organizationId: viewer.organizationId, ownerId: viewer.userId, missionId: null }, select: runSelect }));
  if (!run) return null;
  // The cursor comes from the panel: anything that is not a step number within the column's range reads from the start or past the end.
  const cursor = Number.isInteger(after) && after > 0 ? Math.min(after, 2_147_483_647) : 0;
  const [events, answers] = await Promise.all([
    db.aiRunEvent.findMany({ where: { agentRunId: run.id, organizationId: run.organizationId, seq: { gt: cursor } }, orderBy: { seq: "asc" }, take: 200, select: { seq: true, action: true, data: true, createdAt: true } }),
    db.aiMessage.findMany({
      where: { conversationId: run.conversationId, organizationId: run.organizationId, role: "ASSISTANT", run: { subjectType: "AGENT_RUN", subjectId: run.id } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 50,
      select: { id: true, role: true, content: true, citations: true, model: true, createdAt: true },
    }),
  ]);
  const proposals = answers.length ? await db.aiProposal.findMany({
    where: { agentRunId: run.id, organizationId: run.organizationId, createdById: run.ownerId, proposedByMessageId: { in: answers.map((answer) => answer.id) } }, orderBy: { createdAt: "asc" },
    select: { id: true, kind: true, status: true, payload: true, result: true, proposedByMessageId: true },
  }) : [];
  if (!run.lastSeenAt || now.getTime() - run.lastSeenAt.getTime() > 5_000) await db.agentRun.updateMany({ where: { id: run.id }, data: { lastSeenAt: now } });
  return {
    id: run.id, conversationId: run.conversationId, startMessageId: run.startMessageId, status: run.status, goal: run.goal,
    plan: readPlan(run.plan), waitingFor: readWaitingFor(run.waitingFor), chargedCredits: run.chargedCredits, creditCap: run.creditCap, left: runLeft(run),
    draftText: run.draftText, message: run.message, doing: run.status === "running" ? runningToolText(run.loopState) : null, stopRequested: run.stopRequestedAt !== null,
    events: events.map((event) => ({ seq: event.seq ?? 0, action: event.action, data: event.data, createdAt: event.createdAt.toISOString() })),
    lastSeq: events.length ? events[events.length - 1]!.seq ?? cursor : cursor,
    messages: answers.map((answer) => ({ id: answer.id, role: answer.role, content: answer.content, citations: shownCitations(answer.citations), model: answer.model, createdAt: answer.createdAt.toISOString(),
      proposals: proposals.filter((proposal) => proposal.proposedByMessageId === answer.id).map((proposal) => ({ id: proposal.id, kind: proposal.kind, status: proposal.status, payload: proposal.payload, result: proposal.result })) })),
    createdAt: run.createdAt.toISOString(), finishedAt: run.finishedAt?.toISOString() ?? null,
  };
}

// ---------- the credit ledger's abandoned runs ----------

/**
 * Ledger runs nobody finished: reserved or started longer ago than `before`, and not the round of a run that a worker holds right
 * now. Their reservations are given back by the worker's sweep (lib/agent-runs/worker.ts).
 */
export async function abandonedAiRuns(before: Date, now: Date, limit = 50) {
  const rows = await prisma.aiRun.findMany({ where: { status: { in: ["RESERVED", "RUNNING"] }, createdAt: { lt: before } }, orderBy: { createdAt: "asc" }, take: limit, select: { id: true, organizationId: true, actorId: true } });
  if (!rows.length) return [];
  const held = await prisma.agentRun.findMany({ where: { aiRunId: { in: rows.map((row) => row.id) }, status: "running", lockedUntil: { gte: now } }, select: { aiRunId: true } });
  const working = new Set(held.map((row) => row.aiRunId));
  return rows.filter((row) => !working.has(row.id));
}
