import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/kfid/errors";
import { ACTIVE_STATUSES } from "./labels";
import { DEFAULT_RHYTHM, normalizeRhythm, rhythmProblem, rhythmText, SLOT_GAP_MS, type Rhythm } from "./rhythm";
import type { Actor } from "./server";

/**
 * Återkommande (2026-11-12) on the server: the company's publishing rhythm (the suggestion for a post outside a group) and the
 * times other posts are planned for, so a new post never shares their slot. A group has its own rhythm (lib/schedule/groups-server.ts).
 */
export async function getRhythm(organizationId: string): Promise<Rhythm> {
  const row = await prisma.postingRhythm.findUnique({ where: { organizationId }, select: { weekdays: true, time: true } });
  return row && !rhythmProblem(row) ? normalizeRhythm(row) : DEFAULT_RHYTHM;
}

export async function setRhythm(actor: Actor, input: Rhythm): Promise<Rhythm> {
  const problem = rhythmProblem(input);
  if (problem) throw new ApiError(400, problem);
  const rhythm = normalizeRhythm(input);
  await prisma.postingRhythm.upsert({ where: { organizationId: actor.organizationId }, create: { organizationId: actor.organizationId, ...rhythm, updatedById: actor.userId }, update: { ...rhythm, updatedById: actor.userId } });
  await prisma.administrationEvent.create({ data: { actorId: actor.userId, organizationId: actor.organizationId, action: "schedule_rhythm", detail: `Ändrade publiceringsrytmen till ${rhythmText(rhythm)}.` } });
  return rhythm;
}

/**
 * The times other posts are planned for (scheduled, waiting for approval or publishing now): a new post never shares their slot.
 * `except`: posts whose own times do not count (the ones being planned again).
 */
export async function takenPostTimes(organizationId: string, except: readonly string[] = []): Promise<Date[]> {
  const rows = await prisma.scheduledPublish.findMany({
    where: { organizationId, kind: "post", status: { in: [...ACTIVE_STATUSES] }, runAt: { gte: new Date(Date.now() - SLOT_GAP_MS) }, ...(except.length ? { targetId: { notIn: [...except] } } : {}) },
    select: { runAt: true }, orderBy: { runAt: "asc" }, take: 500,
  });
  return rows.map((row) => row.runAt);
}
