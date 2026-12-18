// A run's notice (HINTEGO ai som agent, steg 1, 2026-12-13; docs/agent-design.md avsnitt 4). When a run is done, has failed or
// starts to wait for the person, and the panel is not looking at it, the person is told: a row in NoticeDelivery with the channel
// AGENT – the same way the missions tell their owner – which shows in the bell, and a web push through the ordinary notice sending
// (`runNoticeDelivery` with `only`, as the machine alarms do), so the person's own choices of kinds and channels decide.
//
// "Not looking": the panel has not asked for the run in twenty seconds when the run changes – or, when it had, does not ask again
// within twenty seconds after the change (a panel that was closed a moment before the run was done). The notice's key is the run
// and the state (and the round, for a wait), unique per person and channel, so the same state is never told twice.
import "server-only";
import { prisma } from "@/lib/db";
import { AI_NAME } from "@/lib/ai/assistant-name";
import { AGENT_NOTICE_CHANNEL } from "@/lib/agents/model";
import type { Context } from "@/lib/kfid/server";
import type { TaskNotification } from "@/lib/workflow/task-notifications";
import { RUN_SEEN_MS } from "./limits";
import { agentRunWorkerStarted } from "./worker";
import { readWaitingFor } from "./model";
import { panelHasRunInView, readRunNoticeKey, RUN_NOTICE_PREFIX, runNoticeKey, type RunNoticeState } from "./requests";

type NoticeRun = { id: string; organizationId: string; ownerId: string };

/** The conversation's address: the chat opens it (the panel reads `assistant` from the address). */
export const runHref = (conversationId: string) => `/?assistant=${encodeURIComponent(conversationId)}`;

/** Only in the process that works on runs (the app's own server): a test, a script and a build send nothing and leave no timer. */
const live = () => agentRunWorkerStarted();

/** The push (and the e-mail) for the person's unsent notices of the kind, by the person's own choices; the marks keep it to once. */
async function deliverNow(userId: string) {
  const { runNoticeDelivery } = await import("@/lib/workflow/notice-delivery");
  await runNoticeDelivery({ only: { kinds: ["TEAM"], userIds: [userId] } });
}

/**
 * Writes the notice when the panel does not have the run in view and the run still is in the state. `since`: the panel counts as
 * looking only when it has asked after that moment (the later check). Returns whether a notice was written now – false also when
 * it was written before.
 */
export async function noticeRunIfUnseen(run: NoticeRun, state: RunNoticeState, round: number, now: Date, options: { since?: Date; deliver?: (userId: string) => Promise<unknown> } = {}): Promise<boolean> {
  const row = await prisma.agentRun.findFirst({ where: { id: run.id, organizationId: run.organizationId, ownerId: run.ownerId, missionId: null }, select: { status: true, lastSeenAt: true } });
  if (!row || row.status !== state) return false;
  const looking = options.since ? row.lastSeenAt !== null && row.lastSeenAt.getTime() >= options.since.getTime() - 5_000 : panelHasRunInView(row.lastSeenAt, now, RUN_SEEN_MS);
  if (looking) return false;
  // Unique per person, channel and key: a second try writes nothing.
  const written = await prisma.noticeDelivery.createMany({ data: [{ organizationId: run.organizationId, userId: run.ownerId, key: runNoticeKey(run.id, state, round), channel: AGENT_NOTICE_CHANNEL }], skipDuplicates: true });
  if (!written.count) return false;
  const deliver = options.deliver ?? (live() ? deliverNow : null);
  if (deliver) void deliver(run.ownerId).catch((error) => console.warn(`[agent-run ${run.id}] notice: ${error instanceof Error ? error.name : "error"}`));
  return true;
}

/**
 * Called by the engine when a run has changed to done, failed or waiting. Tells at once when the panel has not asked in twenty
 * seconds; otherwise looks once more twenty seconds later, and tells then when the panel has not asked since the change. The
 * later look lives in this process only: after a restart the run's state still stands in the conversation.
 */
export async function noticeAfterChange(run: NoticeRun, state: RunNoticeState, round: number, now: Date): Promise<boolean> {
  if (await noticeRunIfUnseen(run, state, round, now)) return true;
  if (live()) {
    const later = setTimeout(() => { void noticeRunIfUnseen(run, state, round, new Date(), { since: now }).catch(() => undefined); }, RUN_SEEN_MS + 2_000);
    later.unref?.();
  }
  return false;
}

const firstLine = (text: string, max = 120) => { const line = text.split(/\r?\n/, 1)[0]!.replace(/\s+/g, " ").trim(); return line.length > max ? `${line.slice(0, max - 1)}…` : line; };

/** What the notice says, in the person's own bell: what the run is waiting for or how it ended, and the goal as the person wrote it. */
export function runNoticeText(state: RunNoticeState, waiting: "approval" | "question" | "credits" | null): string {
  if (state === "done") return `${AI_NAME} är klar med arbetet`;
  if (state === "failed") return `${AI_NAME} kunde inte slutföra arbetet`;
  if (waiting === "question") return `${AI_NAME} har en fråga till dig`;
  if (waiting === "credits") return `${AI_NAME} har nått taket för krediter och väntar på dig`;
  return `${AI_NAME} väntar på ditt Godkänn`;
}

/**
 * The person's notices from their own runs, for the bell (and through it the push and the e-mail): the latest fourteen days. A
 * notice that a run waits is shown only while the run still waits.
 */
export async function loadRunNotifications(ctx: Pick<Context, "organizationId" | "user">, now: Date): Promise<TaskNotification[]> {
  const rows = await prisma.noticeDelivery.findMany({
    where: { organizationId: ctx.organizationId, userId: ctx.user.id, channel: AGENT_NOTICE_CHANNEL, key: { startsWith: RUN_NOTICE_PREFIX }, createdAt: { gte: new Date(now.getTime() - 14 * 86_400_000) } },
    orderBy: { createdAt: "desc" }, take: 30, select: { key: true, createdAt: true },
  });
  const read = rows.flatMap((row) => { const key = readRunNoticeKey(row.key); return key ? [{ ...key, key: row.key, at: row.createdAt }] : []; });
  if (!read.length) return [];
  const runs = await prisma.agentRun.findMany({ where: { id: { in: [...new Set(read.map((item) => item.runId))] }, organizationId: ctx.organizationId, ownerId: ctx.user.id, missionId: null }, select: { id: true, status: true, goal: true, conversationId: true, waitingFor: true } });
  const byId = new Map(runs.map((run) => [run.id, run]));
  const shown = new Set<string>();
  return read.flatMap((item) => {
    const run = byId.get(item.runId);
    if (!run?.conversationId) return [];
    // One row per run: its latest notice. A wait that is over is no longer told.
    if (shown.has(run.id) || (item.state === "waiting" && run.status !== "waiting")) return [];
    shown.add(run.id);
    const waiting = item.state === "waiting" ? readWaitingFor(run.waitingFor)?.kind ?? "approval" : null;
    return [{ id: item.key, kind: "TEAM" as const, label: AI_NAME, title: runNoticeText(item.state, waiting), detail: firstLine(run.goal ?? ""), href: runHref(run.conversationId),
      dueDate: "", deadline: null, needsAction: item.state === "waiting", assignedAt: item.at.toISOString() }];
  });
}
