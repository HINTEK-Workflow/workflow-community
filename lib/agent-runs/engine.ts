// A run's engine (HINTEGO ai som agent, steg 1, 2026-12-13; docs/agent-design.md avsnitt 1, 3 och 6). `processRun` takes a run
// (a conditional UPDATE), works one round on it and decides what comes next from facts. A round is one reservation in the credit
// ledger and at most eight counted tool calls; it is made one model call at a time, and after every model call the run's state –
// the provider's list, the tool runner, the placeholders, the counters and the steps for the panel – is saved in one transaction.
// A worker that dies leaves a lock that runs out; the next one goes on from the last saved call, and a tool call that was already
// asked for is finished with its own id, so a proposal is never laid twice.
//
// Everything the model asks for runs as the person (runAsAi → runTool): the person's rights, the company's sharing choices, the
// placeholders and the agents' deny list hold for every call, and the person's access is asked again before each of them.
import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { context } from "@/lib/kfid/server";
import { runTool } from "@/lib/tools/registry";
import { runAsAi } from "@/lib/integrations/principal";
import { getWorkflowAgent } from "@/lib/ai/agent-registry";
import { routeAiModel } from "@/lib/ai/model-catalog";
import { AliasMap } from "@/lib/ai/alias";
import { AI_NAME } from "@/lib/ai/assistant-name";
import { configuredStructuredProvider, euRefusal } from "@/lib/ai/assistant-provider";
import { assistantToolDefinitions, TOOL_OUTPUT_MAX_CHARS } from "@/lib/ai/assistant-tools";
import { assistantConnectorTools, connectorToolDefinitions } from "@/lib/ai/connector-tools";
import { CHAT_PROPOSAL_DEFINITIONS, chatProposalToolNames, type ChatProposalTool } from "@/lib/ai/chat-proposals";
import { createChatProposer } from "@/lib/ai/chat-proposals-server";
import { allowCompanyAiCall } from "@/lib/ai/company-limit";
import { companyKeyErrorReason } from "@/lib/ai/company-key-server";
import { conversationNotes, withFoundSources } from "@/lib/ai/conversation-notes";
import { quoteAiRun } from "@/lib/ai/cost-policy";
import { aiRunPricing } from "@/lib/ai/credit-settings-server";
import { readMemories } from "@/lib/ai/memory";
import { aiProviderStatus } from "@/lib/ai/provider-status";
import { allowAiCall } from "@/lib/ai/rate-limit";
import { compensateFailedAiRun, markAiRunStarted, reserveAiRun, settleAiRun } from "@/lib/ai/run-ledger";
import { getAiSharingPolicy, mayRunInBackground } from "@/lib/ai/sharing-policy";
import { aliasStreamRestorer, answerFieldStreamer } from "@/lib/ai/stream-text";
import { providerFailureReason, type ProviderUsage, type ToolLoopRequest } from "@/lib/ai/structured-provider";
import { assistantInputTokenLimit, assistantTaskLimits, estimateAssistantInputTokens, outputPerTurnWithin } from "@/lib/ai/task-router";
import { FIND_TOOLS_MAX, selectAssistantTools } from "@/lib/ai/tool-selection";
import { conversationSearchAllowed, conversationSearchDefinitions } from "@/lib/ai/conversation-search";
import { searchMyConversations } from "@/lib/ai/conversation-search-server";
import { assistantStructuredResultSchema, historyRefs, prepareWorkflowAssistantRequest } from "@/lib/ai/workflow-assistant";
import { openAssignment, settledAnswers } from "@/lib/ai/assignment";
import { attachmentImage } from "@/lib/ai/chat-media-server";
import { companyAgents } from "@/lib/agents/system-agents-server";
import { allowedProposalTools, focusInstruction, SYSTEM_AGENTS } from "@/lib/agents/system-agents";
import type { z } from "zod";
import {
  CREDIT_CAP_ROUNDS, DONE_LOG_MAX, DRAFT_SAVE_MS, MODEL_CALL_RETRIES, PARALLEL_READS, ROUND_INPUT_TOKENS, ROUND_MODEL_CALLS, ROUND_TOOL_CALLS,
  RUN_LOCK_RENEW_MS, RUN_STOP_POLL_MS, RUN_TOOL_CALLS, RUN_WAIT_MS, limitReached, runLeft,
} from "./limits";
import { limitText, nextAfterRound, nextInRound, planOpen, planStepsLeft, readPlan, readWaitingFor, RUN_EVENTS, STEPS_LEFT_REMARK, type RunPlan } from "./model";
import {
  claimRun, expireUnansweredProposals, linkProposalsToMessage, personHasAccess, renewRunLock, runNotesAfter, runProposals, saveDraft, saveRun, stopRequested,
  type MessageRun, type NewRunEvent, type RunClaim, type RunPatch,
  personChange,
} from "./store";
import type { RunNoticeState } from "./requests";
import { dropRunPhoto, missesPhoto, PHOTO_LOST_TEXT, readRunPhoto, runPhotoData, withoutPhotos, withPhoto, type RunPhoto, type RunPhotoState } from "./photo";
import { createRunTools, readRunToolsState, runProposalDefinition, RUN_TOOL_DEFINITIONS, type DoneEntry, type RunToolsState } from "./tools";
import type { ToolTurn, ToolTurnState } from "./turn";

type Answer = z.infer<typeof assistantStructuredResultSchema>;
const AGENT_ID = "workflow-assistant";
const TASK_KIND = "AGENT_RUN" as const;
const SURFACE = "agent-run";

// ---------- the run's saved state ----------

/** A round that is being worked on: its run in the credit ledger and where its tool loop stands. */
export type ActiveRound = {
  n: number;
  aiRunId: string;
  /** The model as the ledger records it; the answer's message names it. */
  model: string;
  reservedCredits: number;
  inputTokenLimit: number;
  maxOutputTokens: number;
  outputPerTurn: number;
  /** Counted tool calls this round may make: 8, or what was left of the run's 40. */
  toolLimit: number;
  turn: ToolTurnState | null;
  tools: RunToolsState | null;
};

/** What a run keeps between its model calls and between its rounds (AgentRun.loopState); plain JSON. */
export type RunLoopState = {
  v: 1;
  /** The placeholders handed out so far, with the real values: kept only here, in the company's own database. */
  alias: unknown;
  /** The ids the run's tools have returned; a proposal may only link to them. */
  seenIds: string[];
  /** What is done, newest last, as the next round's input gets it. */
  done: DoneEntry[];
  /** What the person answered or wrote to the run. */
  said: string[];
  /** The latest step of the kind "note" (what the person wrote while a round worked) that is taken into `said`. */
  noteSeq: number;
  /** Proposals the person went on without deciding (Fortsätt): the run does not wait for them again. */
  passed: string[];
  /** Rounds started. */
  rounds: number;
  /** Rounds left under the run's ceiling; Fortsätt gives more. */
  roundsLeft: number;
  /** The next round is told that steps of the plan remain; and whether the run has been told so once. */
  nudge: boolean;
  nudged: boolean;
  round: ActiveRound | null;
  /** The photo the person sent with the request (#71): what it is, never the photo itself (lib/agent-runs/photo.ts). */
  photo: RunPhotoState | null;
  /** The person's chat still has a photo from earlier in the assignment: a card may offer to save it on the machine it creates. */
  photoKept: boolean;
};

export const newLoopState = (start: { photo?: RunPhoto | null; photoKept?: boolean } = {}): RunLoopState => ({ v: 1, alias: null, seenIds: [], done: [], said: [], noteSeq: 0, passed: [], rounds: 0, roundsLeft: CREDIT_CAP_ROUNDS, nudge: false, nudged: false, round: null,
  photo: start.photo ? readRunPhoto({ ...start.photo, read: false }) : null, photoKept: start.photoKept === true });

export function readLoopState(saved: unknown): RunLoopState {
  const row = saved && typeof saved === "object" && !Array.isArray(saved) ? saved as Record<string, unknown> : {};
  const number = (value: unknown, fallback: number) => typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : fallback;
  const texts = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  const round = row.round && typeof row.round === "object" ? row.round as ActiveRound : null;
  return {
    v: 1, alias: row.alias ?? null, seenIds: texts(row.seenIds),
    done: (Array.isArray(row.done) ? row.done : []).filter((item): item is DoneEntry => Boolean(item) && typeof (item as DoneEntry).tool === "string" && typeof (item as DoneEntry).text === "string").slice(-DONE_LOG_MAX),
    said: texts(row.said).slice(-10), noteSeq: number(row.noteSeq, 0), passed: texts(row.passed).slice(-100), rounds: number(row.rounds, 0), roundsLeft: number(row.roundsLeft, CREDIT_CAP_ROUNDS), nudge: row.nudge === true, nudged: row.nudged === true,
    round: round && typeof round.aiRunId === "string" && typeof round.n === "number" ? round : null,
    photo: readRunPhoto(row.photo), photoKept: row.photoKept === true,
  };
}

// ---------- what the engine is given ----------

export type RunPricing = Pick<Awaited<ReturnType<typeof aiRunPricing>>, "minimumCredits" | "fx" | "free" | "creditValueOre" | "policy">;

/** The engine's ways out of the process; the tests give their own (a faked provider, a fixed clock, an interruption). */
export type EngineDeps = {
  now: () => Date;
  provider: (organizationId: string) => Promise<{ toolTurn: ToolTurn }>;
  /** Why the AI model may not run for the company right now, or null. */
  notReady: (organizationId: string) => Promise<string | null>;
  pricing: (organizationId: string) => Promise<RunPricing>;
  /** The protections against many calls: per person and per company. */
  allowCall: (person: { organizationId: string; userId: string }) => Promise<boolean>;
  runTool: typeof runTool;
  /**
   * The run is done, has failed or waits for the person: tells the person with a notice when the panel does not have the run in
   * view (lib/agent-runs/notice.ts).
   */
  notice: (run: { id: string; organizationId: string; ownerId: string }, state: RunNoticeState, round: number, now: Date) => Promise<unknown>;
  /** Called at named points of the work ("calls-saved", "tools-run", "settled" …); a test throws RunInterrupted from it. */
  at?: (point: string, run: { id: string }) => void | Promise<void>;
};

/** Thrown by a test's `at` to stand in for a process that died: nothing more is written, and the lock is left to run out. */
export class RunInterrupted extends Error { constructor() { super("interrupted"); this.name = "RunInterrupted"; } }

export const defaultEngineDeps: EngineDeps = {
  now: () => new Date(),
  provider: (organizationId) => configuredStructuredProvider(organizationId),
  notReady: async (organizationId) => {
    const [provider, stop] = await Promise.all([aiProviderStatus(organizationId), euRefusal(organizationId)]);
    if (!provider.enabled || !provider.configured || getWorkflowAgent(AGENT_ID)?.lifecycle !== "ENABLED") return "AI-modellen är inte påslagen.";
    return stop;
  },
  // A run is the agent mode: charged credits where the installation has the credit system (2026-11-21).
  pricing: (organizationId) => aiRunPricing(TASK_KIND, organizationId, "credits"),
  allowCall: async (person) => allowAiCall(person.userId) && (await allowCompanyAiCall(person.organizationId)),
  runTool,
  notice: async (run, state, round, now) => (await import("./notice")).noticeAfterChange(run, state, round, now),
};

/** What one round reserves at most, in credits: the run's ceiling is counted from it (lib/agent-runs/start-from-message.ts). */
export function roundQuote(pricing: RunPricing) {
  const limits = roundLimits();
  return quoteAiRun({ taskKind: TASK_KIND, policy: pricing.policy, inputTokenLimit: ROUND_INPUT_TOKENS, maxOutputTokens: limits.maxOutputTokens, usdSekRateMicros: pricing.fx.usdSekRateMicros, minimumCredits: pricing.minimumCredits, free: pricing.free, creditValueOre: pricing.creditValueOre });
}

function roundLimits() {
  const agent = getWorkflowAgent(AGENT_ID);
  const route = assistantTaskLimits(TASK_KIND);
  const ceiling = agent?.limits.maxRoundOutputTokens ?? agent?.limits.maxOutputTokens ?? route.maxOutputTokens;
  const outputPerTurn = outputPerTurnWithin(route.maxOutputTokens, ROUND_MODEL_CALLS, ceiling);
  return { minimumInputTokens: route.minimumInputTokens, outputPerTurn, maxOutputTokens: outputPerTurn * ROUND_MODEL_CALLS };
}

// ---------- Stoppa inside this process ----------

const working = new Map<string, AbortController>();
/** Stops the model call of a run this process is working on, at once; another process sees the mark within two seconds. */
export function abortLocalRun(runId: string) { working.get(runId)?.abort(); }

const log = (run: { id: string }, text: string) => console.info(`[agent-run ${run.id}] ${text}`);

export type ProcessResult = "not-taken" | "lost" | "again" | "waiting" | "done" | "failed" | "stopped" | "later";

/**
 * Takes the run and works one round on it. "again": the run is queued for its next round at once. "later": it is queued for a later
 * try (many calls right now). "lost": another worker has it. An error nobody foresaw fails the run with a plain text and gives the
 * round's reservation back; RunInterrupted (tests) leaves everything as a dead process would.
 */
export async function processRun(runId: string, given: Partial<EngineDeps> = {}): Promise<ProcessResult> {
  const deps: EngineDeps = { ...defaultEngineDeps, ...given };
  const run = await claimRun(runId, deps.now());
  if (!run) return "not-taken";
  const claim: RunClaim = { id: run.id, attempts: run.attempts };
  const abort = new AbortController();
  working.set(run.id, abort);
  let held = true;
  const renew = setInterval(() => { void renewRunLock(claim, deps.now()).then((ok) => { if (!ok) { held = false; abort.abort(); } }).catch(() => undefined); }, RUN_LOCK_RENEW_MS);
  const poll = setInterval(() => { void stopRequested(claim).then((stop) => { if (stop) abort.abort(); }).catch(() => undefined); }, RUN_STOP_POLL_MS);
  renew.unref?.();
  poll.unref?.();
  const work = new RoundWork(run, claim, deps, abort, () => held);
  try {
    const result = await work.round();
    log(run, `round ${work.loop.rounds}: ${result}`);
    return result;
  } catch (error) {
    if (error instanceof RunInterrupted) throw error;
    if (error instanceof LostRun) { log(run, "lost to another worker"); return "lost"; }
    console.error(`[agent-run ${run.id}] failed`, error instanceof Error ? `${error.name}: ${error.message.slice(0, 160)}` : "Unknown");
    try { return await work.fail("Körningen avbröts av ett fel. Inget drogs för den avbrutna omgången.", "error"); } catch { return "failed"; }
  } finally {
    clearInterval(renew);
    clearInterval(poll);
    if (working.get(run.id) === abort) working.delete(run.id);
  }
}

/** The run is no longer this worker's: nothing more is written. */
class LostRun extends Error {}

/** Stoppa (svar 10): the agent stops working; what waits for Godkänn stays and can be approved for 24 hours. */
export const STOPPED_TEXT = "Körningen stoppades. Det som redan är godkänt ligger kvar, och det som väntar på Godkänn kan du fortfarande godkänna.";

class RoundWork {
  loop: RunLoopState;
  private plan: RunPlan | null;
  private toolCalls: number;
  private activeMs: number;
  private charged: number;
  private mark: number;
  private readonly person: { organizationId: string; userId: string };

  constructor(private readonly run: MessageRun, private readonly claim: RunClaim, private readonly deps: EngineDeps, private readonly abort: AbortController, private readonly held: () => boolean) {
    this.loop = readLoopState(run.loopState);
    this.plan = readPlan(run.plan);
    this.toolCalls = run.toolCalls;
    this.activeMs = run.activeMs;
    this.charged = run.chargedCredits;
    this.mark = deps.now().getTime();
    this.person = { organizationId: run.organizationId, userId: run.ownerId };
  }

  private at(point: string) { return this.deps.at?.(point, this.run); }

  /** The active time since the last save. */
  private elapsed() {
    const now = this.deps.now().getTime();
    const passed = Math.max(0, now - this.mark);
    this.mark = now;
    this.activeMs += passed;
    return passed;
  }

  /**
   * The holder's write. `unlessNote`: nothing is written when the person has written to the run since the latest note the round
   * took – then false comes back, and the caller decides anew with the note.
   */
  private async save(patch: RunPatch, events: readonly NewRunEvent[] = [], unlessNote = false): Promise<boolean> {
    if (!this.held()) throw new LostRun();
    const passed = this.elapsed();
    const saved = await saveRun(this.claim, { addActiveMs: passed, ...patch }, events, unlessNote ? { unlessNoteAfter: this.loop.noteSeq } : {});
    if (!saved.held) throw new LostRun();
    if (saved.stop) this.abort.abort();
    // Nothing was written: the time is counted by the write that follows.
    if (saved.note) { this.activeMs -= passed; this.mark -= passed; return false; }
    return true;
  }

  /** Tells the person, when the panel does not have the run in view; a notice that fails never fails the run. */
  private async tell(state: RunNoticeState) {
    try { await this.deps.notice({ id: this.run.id, organizationId: this.run.organizationId, ownerId: this.run.ownerId }, state, this.loop.rounds, this.deps.now()); } catch { /* the run is saved; the notice is extra */ }
  }

  /** What the person wrote while a round worked, not yet taken into the run's state. */
  private freshNotes() { return runNotesAfter(this.run.id, this.loop.noteSeq); }
  private proposals() { return runProposals(this.run, this.deps.now(), this.loop.passed); }

  private state(): Prisma.InputJsonValue { return JSON.parse(JSON.stringify(this.loop)) as Prisma.InputJsonValue; }

  /** Ends the run: the status, the text the person reads, the lock released. */
  private async end(status: "done" | "failed" | "stopped", text: string, reason: string, extra: RunPatch = {}, events: readonly NewRunEvent[] = [], unlessNote = false): Promise<"done" | "failed" | "stopped" | null> {
    const round = this.loop.round;
    this.loop.round = null;
    // The saved state holds real names (the placeholders' map): it is emptied when the run is over (docs/agent-design.md avsnitt 3).
    const saved = await this.save({ status, message: text, loopState: null, waitingFor: null, draftText: null, aiRunId: null, release: true, finished: this.deps.now(), ...extra }, [...events, { action: RUN_EVENTS.status, data: { status, reason, text } }], unlessNote);
    if (!saved) { this.loop.round = round; return null; }
    // Stoppa is the person's own act; the rest is told when the panel is not looking.
    if (status !== "stopped") await this.tell(status);
    return status;
  }

  /**
   * Closes the ledger run of a round that will not get its answer: what the model calls so far used is charged (never more than was
   * reserved), and when nothing was used – or the settlement refuses – the whole reservation is given back. Proposals of the round
   * that no answer showed are never offered.
   */
  private async closeRound(failureCode: string): Promise<number> {
    const round = this.loop.round;
    if (!round) return 0;
    const usage = round.turn?.usage;
    const ledger = { organizationId: this.run.organizationId, runId: round.aiRunId, actorId: this.run.ownerId };
    let charged = 0;
    const current = await prisma.aiRun.findFirst({ where: { id: round.aiRunId, organizationId: this.run.organizationId }, select: { status: true, chargedCredits: true, inputTokens: true, cachedInputTokens: true, outputTokens: true } });
    if (current?.status === "COMPLETED") charged = current.chargedCredits ?? 0;
    else if (current?.status === "RESERVED" || current?.status === "RUNNING") {
      let settled = false;
      if (usage && usage.inputTokens + usage.outputTokens > 0) {
        try { charged = (await settleAiRun({ ...ledger, providerResponseId: `partial:${round.aiRunId}`.slice(0, 200), usage }, this.deps.now())).run.chargedCredits ?? 0; settled = true; } catch { settled = false; }
      }
      if (!settled) await compensateFailedAiRun({ ...ledger, failureCode }, this.deps.now());
    }
    await expireUnansweredProposals(this.run);
    this.charged += charged;
    this.loop.round = null;
    return charged;
  }

  async fail(text: string, reason: string): Promise<ProcessResult> {
    const charged = await this.closeRound("RUN_FAILED");
    return (await this.end("failed", text, reason, { addCredits: charged })) ?? "failed";
  }

  private async stop(): Promise<ProcessResult> {
    const charged = await this.closeRound("RUN_STOPPED");
    return (await this.end("stopped", STOPPED_TEXT, "stop", { addCredits: charged })) ?? "stopped";
  }

  /** One round: the checks, the reservation (or the round taken up again), the model calls, the settlement and the next status. */
  async round(): Promise<ProcessResult> {
    const { run, deps } = this;
    // The checks before any work: Stoppa, the person's access, the company's switch and that the AI model may run.
    if (run.stopRequestedAt) return this.stop();
    if (!(await personHasAccess(this.person))) return this.fail("Körningen avbröts: du har inte längre åtkomst till företaget.", "no-access");
    const policy = await getAiSharingPolicy(run.organizationId);
    if (!mayRunInBackground(policy)) return this.fail("Körningen avbröts: arbete i bakgrunden är avstängt för företaget.", "switched-off");
    const notReady = await deps.notReady(run.organizationId);
    if (notReady) return this.fail(`Körningen avbröts: ${notReady}`, "not-ready");

    let round = this.loop.round;
    if (round) {
      // A round taken up again after an interruption. Its ledger run decides: still open – go on from the last saved call; already
      // settled – the answer is saved, only the next status was not; given back (the sweep) – the round starts anew.
      const ledger = await prisma.aiRun.findFirst({ where: { id: round.aiRunId, organizationId: run.organizationId }, select: { status: true, chargedCredits: true, inputTokens: true, cachedInputTokens: true, outputTokens: true } });
      if (ledger?.status === "COMPLETED") {
        const answer = await prisma.aiMessage.findUnique({ where: { runId: round.aiRunId }, select: { id: true } });
        if (answer) await linkProposalsToMessage(run, answer.id);
        return this.afterRound({ answered: Boolean(answer), charged: ledger.chargedCredits ?? 0, usage: ledger, question: readRunToolsState(round.tools).question, reserved: round.reservedCredits });
      }
      if (ledger?.status !== "RESERVED" && ledger?.status !== "RUNNING") { this.loop.round = null; round = null; }
      else log(run, `round ${round.n} taken up again`);
    }
    const limit = limitReached({ toolCalls: this.toolCalls, activeMs: this.activeMs });
    if (!round && limit) return (await this.end("done", limitText(limit, planStepsLeft(this.plan).map((step) => step.title)), "limit")) ?? "done";
    // A new round takes what the person wrote while the last one worked: it is part of the round's input, as a new instruction.
    if (!round) {
      const notes = await this.freshNotes();
      if (notes.length) {
        this.loop.said = [...this.loop.said, ...notes.map((note) => `Personen skrev: ${note.text}`)].slice(-10);
        this.loop.noteSeq = notes[notes.length - 1]!.seq;
        // A photo sent while the last round worked (#71) is the run's photo from here on.
        const sent = notes.flatMap((note) => note.photo ? [note.photo] : []).pop();
        if (sent) this.loop.photo = { ...sent, read: false };
      }
    }

    // Bilden (#71): it goes with every model call of the round until the reading of it stands in the conversation.
    const photoNeeded = this.loop.photo && (!this.loop.photo.read || missesPhoto(round?.turn)) ? this.loop.photo : null;
    const photo = photoNeeded ? await this.photoData(photoNeeded) : null;
    if (photoNeeded && !photo) return this.fail(PHOTO_LOST_TEXT, "photo");

    // What the round is built on, read side by side.
    const [ctx, agents, memory, proposals, messages] = await Promise.all([
      runAsAi(this.person, () => context()),
      companyAgents(run.organizationId, run.ownerId),
      readMemories(run.organizationId, run.ownerId),
      this.proposals(),
      prisma.aiMessage.findMany({ where: { conversationId: run.conversationId, organizationId: run.organizationId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 24, select: { id: true, role: true, content: true, citations: true } }),
    ]);
    const conversationProposals = await prisma.aiProposal.findMany({
      where: { conversationId: run.conversationId, organizationId: run.organizationId, createdById: run.ownerId }, orderBy: { createdAt: "desc" }, take: 20,
      select: { kind: true, status: true, payload: true, result: true, proposedByMessageId: true },
    });
    const alias = AliasMap.fromJSON(this.loop.alias);
    const sharesHistory = policy.shareConversationHistory;
    const notes = sharesHistory ? conversationNotes(conversationProposals) : { byMessage: new Map<string, string[]>(), createdIds: [] as string[] };
    const earlier = [...messages].reverse();
    // Samma uppdrag (#71): what the person said before the run's own message, when it goes on with it ("Årlig kontroll av oljenivå").
    const startAt = earlier.findIndex((item) => item.id === run.startMessageId);
    const assignment = startAt >= 0 ? openAssignment(earlier.slice(0, startAt + 1), settledAnswers(conversationProposals.filter((item) => earlier.findIndex((message) => message.id === item.proposedByMessageId) < startAt))) : null;
    const wholeIds = new Set((assignment?.indexes ?? []).map((index) => earlier[index]!.id));
    const history = (sharesHistory ? earlier : earlier.filter((item) => item.id === run.startMessageId)).map((item) => ({
      role: item.role as "USER" | "ASSISTANT", content: item.content, ...(wholeIds.has(item.id) ? { whole: true } : {}),
      ...(item.role === "ASSISTANT" && historyRefs(item.citations) ? { refs: historyRefs(item.citations) } : {}),
      ...(item.role === "ASSISTANT" && notes.byMessage.get(item.id)?.length ? { notes: notes.byMessage.get(item.id) } : {}),
    }));
    const knownIds = new Set<string>([...this.loop.seenIds, ...notes.createdIds, ...proposals.createdIds, ...(sharesHistory ? earlier.flatMap((item) => historyRefs(item.citations)?.map((ref) => ref.id) ?? []) : [])]);

    // The tools: what the company allows, chosen for the goal as the chat chooses for a question, and the run's own two.
    const proposalNames = allowedProposalTools(chatProposalToolNames(policy), (agentId) => agents.get(agentId) ?? null) as ChatProposalTool[];
    const replies = startAt < 0 ? [] : earlier.slice(startAt + 1).filter((item) => item.role === "USER").map((item) => item.content);
    const userTexts = [...(assignment?.texts ?? [run.goal]), ...replies];
    // Kopplingarnas läsverktyg (HINTEGO ai Del 1): the same per-person rule as in the chat. Nobody watches a run, so nothing can be
    // shown beside its answer: a connection whose answers may not be sent to the AI provider is refused before anything is fetched.
    const connectorNames = await assistantConnectorTools(ctx);
    const selection = selectAssistantTools({ read: [...assistantToolDefinitions(policy), ...conversationSearchDefinitions(policy), ...connectorToolDefinitions(connectorNames)], proposals: proposalNames.map((name) => CHAT_PROPOSAL_DEFINITIONS[name]), question: run.goal, recentUser: userTexts.slice(-2), workRequest: true, image: Boolean(this.loop.photo), assignment: assignment?.texts });
    // In a run a card names the card it replaces (replacesProposalId); a new card replaces nothing else.
    const definitions = [...selection.definitions.map(runProposalDefinition), ...RUN_TOOL_DEFINITIONS];
    const toolLimit = round?.toolLimit ?? Math.max(0, Math.min(ROUND_TOOL_CALLS, RUN_TOOL_CALLS - this.toolCalls));
    const proposerOptions = { ctx, policy, conversationId: run.conversationId, runId: round?.aiRunId ?? null as string | null, knownIds, userTexts: [...userTexts].reverse(), agentRunId: run.id, now: deps.now(), photoAvailable: Boolean(this.loop.photo?.fresh) || this.loop.photoKept };
    const proposer = proposalNames.length ? createChatProposer(proposerOptions) : null;
    const tools = createRunTools({
      runId: run.id, person: this.person, policy, alias, plan: this.plan, toolCallLimit: toolLimit,
      run: (name, input) => deps.runTool(name, input),
      access: () => personHasAccess(this.person),
      ...(proposer ? { proposer: { allowed: proposalNames, handle: proposer.handle } } : {}),
      deferred: selection.deferred.map(runProposalDefinition),
      connectors: connectorNames,
      // Sök i egna äldre samtal (steg 5): the call runs as the person (the run's tools wrap it), who is read from that session.
      ...(conversationSearchAllowed(policy) ? { conversations: (query: string) => searchMyConversations({ query, exceptConversationId: run.conversationId }) } : {}),
      // A round taken up again goes on with its own state; a new round starts with the ids the run already knows.
      state: round?.tools ?? { runner: { seenIds: this.loop.seenIds } },
    });
    const focus = SYSTEM_AGENTS.filter((agent) => agent.kind === "proposal" && agents.get(agent.id)?.on && agents.get(agent.id)?.focus).map((agent) => `${agent.name}: ${focusInstruction(agents.get(agent.id)!.focus)}`).join("\n");
    const limits = roundLimits();
    const route = routeAiModel(TASK_KIND);
    const outputPerTurn = round?.outputPerTurn ?? limits.outputPerTurn;
    const left = runLeft({ toolCalls: this.toolCalls, activeMs: this.activeMs, chargedCredits: this.charged, creditCap: run.creditCap });
    const prepared = prepareWorkflowAssistantRequest({
      model: route.model, reasoningEffort: route.reasoningEffort, maxOutputTokens: outputPerTurn, organizationId: run.organizationId, actorId: run.ownerId,
      history, sources: [], memory: { company: [memory.company, focus].filter(Boolean).join("\n"), user: memory.user }, alias, now: deps.now(),
      ...(photo ? { images: [photo] } : { photoKept: Boolean(this.loop.photo?.fresh) || this.loop.photoKept }),
      run: { goal: run.goal, run: {
        // The whole assignment when the goal is a short reply in it.
        ...(assignment?.continues && sharesHistory ? { assignment: assignment.texts } : {}),
        plan: (this.plan ?? []).map((step) => ({ title: step.title, status: step.status })),
        done: this.loop.done,
        decisions: [...proposals.decisions, ...this.loop.said],
        left: { toolCalls: left.toolCalls, minutes: Math.floor(left.activeMs / 60_000), toolCallsThisRound: toolLimit },
        ...(this.loop.nudge ? { remark: STEPS_LEFT_REMARK } : {}),
      } },
      tools: { definitions, maxToolCalls: toolLimit, shownCalls: toolLimit, callTool: tools.callTool, citations: tools.citations, moreTools: tools.moreTools, proposalsAllowed: proposalNames.length > 0 },
    });

    if (!round) {
      // A new round: the protections against many calls, the price, the run's ceiling and the wallet – then the reservation.
      if (!(await deps.allowCall(this.person))) {
        await this.save({ status: "queued", nextAttemptAt: new Date(deps.now().getTime() + 60_000), release: true });
        return "later";
      }
      let pricing: RunPricing;
      try { pricing = await deps.pricing(run.organizationId); } catch (error) { return this.fail(`Körningen avbröts: ${error instanceof Error ? error.message.slice(0, 300) : "priset kunde inte läsas."}`, "pricing"); }
      const estimatedInputTokens = estimateAssistantInputTokens([prepared.instructions, prepared.input, JSON.stringify(definitions),
        selection.deferred.length ? JSON.stringify([...selection.deferred].sort((a, b) => JSON.stringify(b).length - JSON.stringify(a).length).slice(0, FIND_TOOLS_MAX)) : ""].join("\n")) + (photo ? photoNeeded!.tokens : 0);
      const inputTokenLimit = Math.max(estimatedInputTokens, assistantInputTokenLimit({ estimatedTokens: estimatedInputTokens, minimumInputTokens: limits.minimumInputTokens, maxOutputTokensPerTurn: limits.outputPerTurn, turns: ROUND_MODEL_CALLS, toolOutputTokens: ROUND_TOOL_CALLS * Math.ceil(TOOL_OUTPUT_MAX_CHARS / 3) }));
      if (estimatedInputTokens > ROUND_INPUT_TOKENS) return this.fail("Körningen avbröts: underlaget blev för stort för en omgång.", "too-large");
      const quote = quoteAiRun({ taskKind: TASK_KIND, policy: pricing.policy, inputTokenLimit, maxOutputTokens: limits.maxOutputTokens, usdSekRateMicros: pricing.fx.usdSekRateMicros, minimumCredits: pricing.minimumCredits, free: pricing.free, creditValueOre: pricing.creditValueOre });
      const wait = async (text: string) => {
        await this.save({ status: "waiting", waitingFor: { kind: "credits" }, message: text, loopState: this.state(), nextAttemptAt: new Date(deps.now().getTime() + RUN_WAIT_MS), release: true }, [{ action: RUN_EVENTS.status, data: { status: "waiting", reason: "credits", text } }]);
        await this.tell("waiting");
        return "waiting" as const;
      };
      if (this.loop.roundsLeft <= 0 || (run.creditCap !== null && this.charged + quote.reservedCredits > run.creditCap))
        return wait("Körningen har nått sitt tak för krediter. Välj Fortsätt för att ge den mer, eller Avsluta.");
      const wallet = (await prisma.creditWallet.findUnique({ where: { organizationId: run.organizationId }, select: { balance: true } })) ?? { balance: 0 };
      if (wallet.balance < quote.reservedCredits)
        return wait(`Företaget har för få AI-krediter för nästa omgång (minst ${quote.reservedCredits} krävs, ${wallet.balance} finns). Välj Fortsätt när det finns krediter, eller Avsluta.`);
      const n = this.loop.rounds + 1;
      const reserved = await reserveAiRun({
        organizationId: run.organizationId, subject: { type: "AGENT_RUN", id: run.id }, actorId: run.ownerId, agentId: AGENT_ID, minimumCredits: pricing.minimumCredits, free: pricing.free,
        creditValueOre: pricing.creditValueOre, taskKind: TASK_KIND, policy: pricing.policy,
        // One key per taking of the run: a reservation whose worker died before it was saved is never met again; the sweep gives it back.
        requestKey: `agentrun:${run.id}:r${n}:c${this.claim.attempts}`, surface: SURFACE, estimatedInputTokens, inputTokenLimit, maxOutputTokens: limits.maxOutputTokens,
        usdSekRateMicros: pricing.fx.usdSekRateMicros, fxSource: pricing.fx.source, fxEffectiveDate: pricing.fx.effectiveDate,
      }, deps.now());
      await markAiRunStarted(run.organizationId, reserved.run.id, run.ownerId, deps.now());
      round = { n, aiRunId: reserved.run.id, model: reserved.run.model, reservedCredits: reserved.run.reservedCredits, inputTokenLimit, maxOutputTokens: limits.maxOutputTokens, outputPerTurn: limits.outputPerTurn, toolLimit, turn: null, tools: null };
      this.loop = { ...this.loop, rounds: n, roundsLeft: this.loop.roundsLeft - 1, nudged: this.loop.nudged || this.loop.nudge, nudge: false, round };
      proposerOptions.runId = reserved.run.id;
      try {
        await this.save({ loopState: this.state(), aiRunId: reserved.run.id, message: null }, [{ action: RUN_EVENTS.round, aiRunId: reserved.run.id, data: { round: n, phase: "start" } }]);
      } catch (error) {
        // The run was lost between the reservation and its save: nobody else knows of the reservation, so it is given back here.
        if (error instanceof LostRun) await compensateFailedAiRun({ organizationId: run.organizationId, runId: reserved.run.id, actorId: run.ownerId, failureCode: "RUN_LOST" }, deps.now()).catch(() => undefined);
        throw error;
      }
      await this.at("round-started");
    }
    const active = round;

    // The answer while it is written, with the real names, saved at most twice a second.
    let draft = "";
    let draftSaved = 0;
    const restorer = aliasStreamRestorer((text) => alias.restore(text), (text) => {
      draft += text;
      if (Date.now() - draftSaved < DRAFT_SAVE_MS) return;
      draftSaved = Date.now();
      void saveDraft(this.claim, draft).catch(() => undefined);
    });
    const field = answerFieldStreamer((text) => restorer.push(text));
    const { tools: _tools, onAnswerText: _text, onAnswerReset: _reset, ...plain } = prepared;
    void _tools; void _text; void _reset;
    const provider = await deps.provider(run.organizationId);
    const request: ToolLoopRequest<Answer> = {
      ...plain, schema: assistantStructuredResultSchema, schemaName: "hintek_workflow_assistant",
      tools: definitions,
      // The round's own limit is kept by the run's runner, which does not count the plan, a question or find_tools.
      maxToolCalls: 1_000,
      callTool: tools.callTool, callTools: tools.callTools, moreTools: tools.moreTools,
      onText: (delta) => field.push(delta),
      onTextReset: () => { field.reset(); restorer.reset(); draft = ""; },
      signal: this.abort.signal,
    };

    let countedSaved = tools.counted();
    /** Saves the round as it stands: the provider's list, the runner, the placeholders, the plan, the counters and the new steps. */
    const saveStep = async (turn: ToolTurnState) => {
      const counted = tools.counted();
      const added = counted - countedSaved;
      countedSaved = counted;
      this.toolCalls += added;
      this.plan = tools.plan();
      const snapshot = tools.snapshot();
      // The photo is never written to the database: its place is marked, and it is put back when the round is taken up again.
      active.turn = withoutPhotos(turn);
      active.tools = snapshot;
      this.loop.alias = alias.toJSON();
      this.loop.seenIds = snapshot.runner.seenIds;
      this.loop.done = [...this.loop.done, ...tools.takeDone()].slice(-DONE_LOG_MAX);
      const planChanged = tools.takePlanChanged();
      await this.save({ loopState: this.state(), addToolCalls: added, ...(planChanged ? { plan: this.plan } : {}) }, tools.takeSteps().map((step) => ({ ...step, aiRunId: active.aiRunId })));
    };

    let turn = active.turn && photo ? withPhoto(active.turn, photo) : active.turn;
    let answer: { providerResponseId: string; output: Answer } | null = null;
    let lastInput = 0;
    while (!answer) {
      if (this.abort.signal.aborted) return this.held() ? this.stop() : this.lost();
      const usage: ProviderUsage = turn?.usage ?? { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
      // What one more model call may take: about the latest call's input, a tool's result and what the model writes.
      const nextInput = lastInput + Math.ceil(TOOL_OUTPUT_MAX_CHARS / 3) + active.outputPerTurn;
      const budgetLow = usage.outputTokens + 2 * active.outputPerTurn > active.maxOutputTokens || (lastInput > 0 && usage.inputTokens + 2 * nextInput > active.inputTokenLimit);
      const pending = turn?.pending?.length ? true : false;
      const next = pending ? "call" : nextInRound({
        toolCalls: tools.counted(), toolCallLimit: active.toolLimit, modelCalls: turn?.turns ?? 0, asked: Boolean(tools.question()),
        limit: limitReached({ toolCalls: this.toolCalls + (tools.counted() - countedSaved), activeMs: this.activeMs + Math.max(0, deps.now().getTime() - this.mark) }),
        planOpen: planOpen(tools.plan()), pending: (await this.proposals()).pendingIds.length > 0, budgetLow,
        // What the person writes while the round works ends the round after its current call: the next model call is a new round's.
        note: (await this.freshNotes()).length > 0,
      });
      if (next === "end") break;
      let step;
      for (let attempt = 0; ; attempt += 1) {
        let callsSaved = false;
        try {
          step = await provider.toolTurn(request, turn, {
            toolChoice: next === "answer" ? "none" : "auto", parallel: PARALLEL_READS,
            // The model's calls are saved before any of them runs: a call is never thought up twice.
            onCalls: async (state) => { await saveStep(state); callsSaved = true; await this.at("calls-saved"); },
          });
          break;
        } catch (error) {
          if (error instanceof RunInterrupted || error instanceof LostRun) throw error;
          if (this.abort.signal.aborted) return this.held() ? this.stop() : this.lost();
          // A failed model call is tried once more – never once its calls are saved, since the tools may have run.
          if (!callsSaved && attempt < MODEL_CALL_RETRIES) { log(run, "model call failed, trying once more"); continue; }
          console.error(`[agent-run ${run.id}] provider failed`, error instanceof Error ? `${error.name}: ${error.message.slice(0, 160)}` : "Unknown");
          const reason = companyKeyErrorReason(error) ?? providerFailureReason(error) ?? `${AI_NAME} kunde inte slutföra arbetet just nu.`;
          return this.fail(`Körningen avbröts: ${reason}`, "provider");
        }
      }
      await this.at("tools-run");
      lastInput = Math.max(0, step.state.usage.inputTokens - usage.inputTokens) || lastInput;
      turn = step.state;
      await saveStep(turn);
      await this.at("step-saved");
      // The person's access is asked before every tool call; without it nothing more is done.
      if (tools.lostAccess()) return this.fail("Körningen avbröts: du har inte längre åtkomst till företaget.", "no-access");
      if (step.result) answer = step.result;
    }
    restorer.flush();

    // The settlement: the answer becomes the conversation's message in the same transaction as the credits.
    const usage = turn?.usage ?? { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
    const ledger = { organizationId: run.organizationId, runId: active.aiRunId, actorId: run.ownerId };
    let charged = 0;
    if (answer) {
      const allowed = tools.citations;
      const cited = [...new Set(answer.output.citations)].flatMap((key) => { const source = allowed.get(key); return source ? [source] : []; });
      try {
        const settled = await settleAiRun({ ...ledger, providerResponseId: answer.providerResponseId, usage,
          assistantMessage: { conversationId: run.conversationId, content: alias.restore(answer.output.answer), citations: withFoundSources(cited, allowed.values()) as unknown as Prisma.InputJsonValue, model: active.model } }, deps.now());
        charged = settled.run.chargedCredits ?? 0;
      } catch (error) {
        console.error(`[agent-run ${run.id}] settlement failed`, error instanceof Error ? error.message.slice(0, 160) : "Unknown");
        return this.fail("Körningens svar kunde inte sparas säkert. Inget drogs för omgången.", "settlement");
      }
      await this.at("settled");
      const message = await prisma.aiMessage.findUnique({ where: { runId: active.aiRunId }, select: { id: true } });
      if (message) await linkProposalsToMessage(run, message.id);
      // The answer holds the reading: later rounds have it as text, and the photo is let go.
      if (photoNeeded && this.loop.photo) { this.loop.photo = { ...this.loop.photo, read: true }; dropRunPhoto(run.organizationId, photoNeeded.messageId); }
    } else {
      // The round's calls are used up and the plan has steps left: no answer – the next round goes on.
      let settled = false;
      if (usage.inputTokens + usage.outputTokens > 0) {
        try { charged = (await settleAiRun({ ...ledger, providerResponseId: `round:${active.aiRunId}`.slice(0, 200), usage }, deps.now())).run.chargedCredits ?? 0; settled = true; } catch { settled = false; }
      }
      if (!settled) await compensateFailedAiRun({ ...ledger, failureCode: "ROUND_UNSETTLED" }, deps.now());
    }
    return this.afterRound({ answered: Boolean(answer), charged, usage, question: tools.question(), reserved: active.reservedCredits });
  }

  /** The photo for the round's model calls: from this process's memory, or read again from its work order with the person's rights. */
  private async photoData(photo: RunPhotoState): Promise<string | null> {
    const kept = runPhotoData(this.run.organizationId, photo.messageId, this.deps.now().getTime());
    if (kept || !photo.attachmentId) return kept;
    const attachmentId = photo.attachmentId;
    try { return (await runAsAi(this.person, async () => attachmentImage(await context(), attachmentId))).image.dataUrl; } catch { return null; }
  }

  private lost(): never { throw new LostRun(); }

  /** The round is over and settled: the next status from facts (lib/agent-runs/model.ts), saved with the round's end. */
  private async afterRound(input: { answered: boolean; charged: number;
    usage: { inputTokens: number | null; cachedInputTokens: number | null; outputTokens: number | null }; question: { text: string; options: string[] } | null; reserved: number }): Promise<ProcessResult> {
    const { run, deps } = this;
    const n = this.loop.round?.n ?? this.loop.rounds;
    const aiRunId = this.loop.round?.aiRunId ?? null;
    this.charged += input.charged;
    this.loop.round = null;
    // Tokens and credits are per round. Time and calls are cumulative, including resumed work.
    const roundEnd: NewRunEvent = {
      action: RUN_EVENTS.round, aiRunId,
      data: {
        round: n, phase: "end", credits: input.charged, answered: input.answered,
        inputTokens: input.usage.inputTokens, cachedInputTokens: input.usage.cachedInputTokens, outputTokens: input.usage.outputTokens,
        totalToolCalls: this.toolCalls, totalActiveMs: this.activeMs + Math.max(0, deps.now().getTime() - this.mark),
        askedPerson: Boolean(input.question), stepsLeft: planStepsLeft(this.plan).length,
      },
    };
    const base: RunPatch = { addCredits: input.charged, draftText: null, aiRunId: null, release: true };
    // Decided from facts – and decided anew when the person writes to the run at the very moment it would end or start to wait for
    // Godkänn: the write that ends the round refuses then (the run's row is locked), so what the person wrote is read by a round.
    for (let attempt = 0, note = false; ; attempt += 1) {
      const [proposals, stop] = await Promise.all([this.proposals(), stopRequested(this.claim)]);
      if (stop && !this.held()) throw new LostRun();
      note = note || (await this.freshNotes()).length > 0;
      const limit = limitReached({ toolCalls: this.toolCalls, activeMs: this.activeMs + Math.max(0, deps.now().getTime() - this.mark) });
      const next = nextAfterRound({
        stopRequested: stop, question: input.question, pendingProposalIds: proposals.pendingIds, answered: input.answered, planOpen: planOpen(this.plan), nudged: this.loop.nudged, limit,
        canAfford: this.loop.roundsLeft > 0 && (run.creditCap === null || this.charged + input.reserved <= run.creditCap), note,
      });
      // Only an end and a wait for Godkänn are held back by a new note; a third try writes whatever has come.
      const guard = !note && attempt < 2;
      if (next.status === "stopped") return (await this.end("stopped", STOPPED_TEXT, "stop", base, [roundEnd])) ?? "stopped";
      if (next.status === "done") {
        const left = planStepsLeft(this.plan).map((step) => step.title);
        const text = next.reason === "limit" ? limitText(next.limit!, left) : next.reason === "steps-left" ? `Körningen är avslutad. Kvar i planen: ${left.join("; ")}.` : "Körningen är klar.";
        const ended = await this.end("done", text, next.reason, base, [roundEnd], guard && next.reason !== "limit");
        if (ended) return ended;
        note = true;
        continue;
      }
      if (next.status === "waiting") {
        const text = next.waitingFor.kind === "credits" ? "Körningen har nått sitt tak för krediter. Välj Fortsätt för att ge den mer, eller Avsluta." : null;
        const saved = await this.save({ ...base, status: "waiting", waitingFor: next.waitingFor, loopState: this.state(), message: text, nextAttemptAt: new Date(deps.now().getTime() + RUN_WAIT_MS) },
          [roundEnd, { action: RUN_EVENTS.status, data: { status: "waiting", reason: next.waitingFor.kind } }], guard && next.waitingFor.kind === "approval");
        if (!saved) { note = true; continue; }
        // The person may have decided the last proposal while this round was ending (a decision on a run that is working only
        // writes its step): then nothing waits, and the run goes on instead of waiting for a Godkänn that already came.
        if (next.waitingFor.kind === "approval" && !(await this.proposals()).pendingIds.length
          && await personChange({ id: run.id }, ["waiting"], (row) => readWaitingFor(row.waitingFor)?.kind === "approval" ? { status: "queued", waitingFor: null, nextAttemptAt: deps.now() } : null, [], deps.now())) return "again";
        await this.tell("waiting");
        return "waiting";
      }
      this.loop.nudge = next.nudge;
      await this.save({ ...base, status: "queued", waitingFor: null, loopState: this.state(), nextAttemptAt: deps.now() }, [roundEnd]);
      return "again";
    }
  }
}
