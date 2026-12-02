import { randomInt } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { BETA_TRIAL_DAYS, newBetaId } from "@/lib/beta";

// Betatestare (2026-12-02): the beta switch on a company and its betaid, for the product administration, Skapa konto and the
// issue reports.

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Gives the company its betaid once and keeps it (also after the beta), so its reports can always be traced. A clash with
 * another company's id (unique in the database) is simply tried again with a new one.
 */
export async function ensureBetaId(db: Db, organizationId: string): Promise<string> {
  const current = await db.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { betaId: true } });
  if (current.betaId) return current.betaId;
  for (let attempt = 0; attempt < 8; attempt++) {
    const betaId = newBetaId(randomInt);
    if (await db.organization.findUnique({ where: { betaId }, select: { id: true } })) continue;
    try {
      await db.organization.update({ where: { id: organizationId }, data: { betaId } });
      return betaId;
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
    }
  }
  throw new Error("Betaidet kunde inte skapas.");
}

/**
 * The betaid that marks an issue report: only while the reporter's company is a beta company, and always read from the
 * company itself, never from what the form sent.
 */
export async function betaIdForReport(organizationId: string | null | undefined): Promise<string | null> {
  if (!organizationId) return null;
  const company = await prisma.organization.findUnique({ where: { id: organizationId }, select: { betaSince: true, betaId: true } });
  return company?.betaSince && company.betaId ? company.betaId : null;
}

/**
 * On: the company becomes a beta company from now and gets its betaid. Off: the beta ends now and the ordinary rules apply
 * from then on; the ordinary trial counts from the end (lib/beta.ts trialAnchor), and the owner is asked for the ordinary
 * terms at the next sign-in. Nothing is erased.
 */
export async function setCompanyBeta(input: { organizationId: string; on: boolean; actorId: string; now?: Date }) {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Organization" WHERE id=${input.organizationId} FOR UPDATE`;
    if (!rows.length) return null;
    const current = await tx.organization.findUniqueOrThrow({ where: { id: input.organizationId }, select: { betaSince: true, betaId: true } });
    if (Boolean(current.betaSince) === input.on) return { changed: false, betaSince: current.betaSince, betaId: current.betaId };
    await tx.organization.update({ where: { id: input.organizationId }, data: input.on ? { betaSince: now, betaEndedAt: null } : { betaSince: null, betaEndedAt: now } });
    const betaId = input.on ? await ensureBetaId(tx, input.organizationId) : current.betaId;
    const trialEnds = new Date(now.getTime() + BETA_TRIAL_DAYS * 86_400_000).toISOString().slice(0, 10);
    await tx.administrationEvent.create({ data: { actorId: input.actorId, organizationId: input.organizationId, action: input.on ? "customer_beta_start" : "customer_beta_end",
      detail: input.on ? `Gjorde företaget till betaföretag (${betaId}). Betan är gratis, ingen betalning krävs och betavillkoren gäller.`
        : `Avslutade betan. Vanliga villkor och priser gäller nu, med en provperiod till ${trialEnds}. Ingen data raderas.` } });
    return { changed: true, betaSince: input.on ? now : null, betaId };
  });
}
