import { prisma } from "@/lib/db";
import { logProtocolFindings } from "./deviation-link-server";
import { protocolDeviationDrafts } from "./protocol-deviations";

/**
 * Brister i äldre protokoll till Avvikelser (2026-12-06: the counts must agree). Since 0.99.1 a protocol that is färdigställt
 * puts each of its brister in Avvikelser (logProtocolFindings, ärende #20). A protocol färdigställt before that has its brister on
 * Intervall's "Brister utan arbetsorder" but no entry in Avvikelser. This fill gives each such brist the entry the save would have
 * made – the same rule, source link (protocol and row), severity and work order link, reported by the person who färdigställde it,
 * dated when it was färdigställt – through the same function, in each protocol's own company and transaction.
 *
 * Idempotent: a row that already has an entry gets none (the same check under the company's lock as the save), so a run that stops
 * half-way is simply run again. It runs to the end once (the DataFill row PROTOCOL_DEVIATION_FILL), so an entry the company removes
 * afterwards is never made again. Run by the morning job rounds:reminders (scripts/rounds/run-round-reminders.ts).
 */
export const PROTOCOL_DEVIATION_FILL = "protocol-deviations-2026-12-06";
const BATCH = 200;

export type ProtocolDeviationFillResult = { protocols: number; entries: number; skipped?: "done" };

/**
 * One pass over the färdigställda protocols, a batch at a time (`organizationId`: only that company's, for a test). Returns how many
 * protocols got entries and how many entries were made.
 */
export async function fillProtocolDeviations(options: { organizationId?: string } = {}): Promise<ProtocolDeviationFillResult> {
  let after = "";
  let protocols = 0, entries = 0;
  for (;;) {
    const batch = await prisma.workflowTask.findMany({
      where: { kind: "FORM", status: "COMPLETED", id: { gt: after }, ...(options.organizationId ? { organizationId: options.organizationId } : {}) },
      orderBy: { id: "asc" }, take: BATCH,
      select: { id: true, organizationId: true, kind: true, title: true, status: true, data: true, formArea: true, completedAt: true, updatedAt: true, updatedBy: true, createdBy: true },
    });
    for (const protocol of batch) {
      // Most protocols have no brister: nothing is read or locked for them.
      if (!protocolDeviationDrafts(protocol, { hasProgram: false, logged: new Set() }).length) continue;
      const logged = await prisma.selfInspectionDeviation.findMany({ where: { organizationId: protocol.organizationId, sourceTaskId: protocol.id }, select: { sourceRowId: true }, take: 5000 });
      if (!protocolDeviationDrafts(protocol, { hasProgram: false, logged: new Set(logged.map((entry) => entry.sourceRowId).filter(Boolean)) }).length) continue;
      const by = await completedBy(protocol.organizationId, protocol.updatedBy || protocol.createdBy);
      const made = await prisma.$transaction((tx) => logProtocolFindings(tx, { organizationId: protocol.organizationId, protocol, by, now: protocol.completedAt ?? protocol.updatedAt }));
      if (made) { protocols += 1; entries += made; }
    }
    if (batch.length < BATCH) break;
    after = batch[batch.length - 1].id;
  }
  return { protocols, entries };
}

/** The person who färdigställde the protocol (a färdigställt protocol is locked, so the last to save it), by the name they have. */
async function completedBy(organizationId: string, userId: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, organizationMemberships: { some: { organizationId } } }, select: { id: true, name: true, email: true } });
  return { id: userId, name: user ? user.name?.trim() || user.email : "" };
}

/** The fill, once: skipped when it has run to the end before; marked done only after a whole pass. */
export async function fillProtocolDeviationsOnce(): Promise<ProtocolDeviationFillResult> {
  if (await prisma.dataFill.findUnique({ where: { key: PROTOCOL_DEVIATION_FILL }, select: { key: true } })) return { protocols: 0, entries: 0, skipped: "done" };
  const result = await fillProtocolDeviations();
  await prisma.dataFill.upsert({ where: { key: PROTOCOL_DEVIATION_FILL }, create: { key: PROTOCOL_DEVIATION_FILL, summary: `${result.entries} avvikelser i ${result.protocols} protokoll` }, update: {} });
  return result;
}
