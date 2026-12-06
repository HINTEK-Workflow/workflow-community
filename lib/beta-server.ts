import { randomInt } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { betaModulePlan, newBetaId } from "@/lib/beta";
import { moduleChangeDetail } from "@/lib/workflow/modules";
import type { TaskNotification } from "@/lib/workflow/task-notifications";
import { serverExtensions } from "@/lib/extensions/server";
import type { BetaRules, CompanyInviteMatch } from "@/lib/extensions/types";
import { swedishDayKey } from "@/lib/swedish-time";

/**
 * Provperiodens slut (0.99.3): the trial end a company gets when it is created now, or when its beta ends now – from the trial
 * length in the product administration, for a Cloud company only. Null without ee/ (no trial, never locked) and outside Cloud.
 */
export async function trialEndForNewCompany(storageMode: string, now: Date): Promise<Date | null> {
  return serverExtensions.newTrialEnd ? serverExtensions.newTrialEnd({ storageMode, now }) : null;
}

// Betatestare (2026-12-02): the beta switch on a company and its betaid, for the product administration, Skapa konto and the
// issue reports. Bjud in kundföretag (0.98.0): the invitations and the beta rules live in ee/ (Cloud only); the core asks them
// only through serverExtensions.companyInvites, and without ee/ nobody is invited and the rules are as they always were.

type Db = Prisma.TransactionClient | typeof prisma;

/** The rules a beta company has had from the start; without ee/ they cannot be switched. */
const RULES_WITHOUT_EE: BetaRules = { free: true, betaTerms: true, orgNumberOptional: true, betaIdOnReports: true, earlyModules: [], endsOn: null };

const invites = async () => (serverExtensions.companyInvites ? serverExtensions.companyInvites() : null);

/** The beta rules now (each basic rule's switch). */
export async function betaRulesNow(): Promise<BetaRules> {
  const extension = await invites();
  return extension ? extension.rules() : RULES_WITHOUT_EE;
}

/**
 * Whether a beta company accepts the beta terms instead of the terms: only asked for a beta company, so every other request
 * costs nothing.
 */
export async function betaTermsApply(betaSince: Date | null | undefined) {
  return Boolean(betaSince) && (await betaRulesNow()).betaTerms;
}

/** The open invitation for the address (Skapa konto), or null; always null without ee/. */
export async function companyInvite(email: string): Promise<CompanyInviteMatch | null> {
  const extension = await invites();
  return extension ? extension.find(email) : null;
}

/** Whether any invitation is open, so Skapa konto is shown although new accounts are closed. */
export async function anyCompanyInviteOpen() {
  const extension = await invites();
  return extension ? extension.anyOpen() : false;
}

/** The addresses the invitations let in whatever "Vem får logga in" says; empty without ee/, null when unreadable. */
export async function companyInviteSignInEmails(): Promise<string[] | null> {
  const extension = await invites();
  return extension ? extension.signInEmails().catch(() => null) : [];
}

/**
 * Förvarning före betaslut (0.98.0): the bell's notice for a beta company's owners and admins, seven days before and the day before
 * the beta's last day (each its own notice, read once); null otherwise and without ee/.
 */
export async function betaEndNotification(organizationId: string, now = new Date()): Promise<TaskNotification | null> {
  const extension = await invites();
  return extension ? extension.endNotice(organizationId, now).catch(() => null) : null;
}

/** In the sign-up's transaction: the invitation becomes used. false when it is no longer open (or without ee/). */
export async function useCompanyInvite(tx: Prisma.TransactionClient, input: { email: string; organizationId: string; userId: string; now: Date }) {
  const extension = await invites();
  return extension ? extension.accepted(tx, input) : false;
}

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

/** Whether the company is a beta company right now (read from the company, never from what a form sent). */
export async function isBetaCompany(organizationId: string | null | undefined): Promise<boolean> {
  if (!organizationId) return false;
  const company = await prisma.organization.findUnique({ where: { id: organizationId }, select: { betaSince: true } });
  return Boolean(company?.betaSince);
}

/**
 * The betaid that marks an issue report: only while the reporter's company is a beta company, and always read from the
 * company itself, never from what the form sent.
 */
export async function betaIdForReport(organizationId: string | null | undefined): Promise<string | null> {
  if (!organizationId) return null;
  // Betaid på felrapporter (0.98.0): one of the beta rules' switches.
  if (!(await betaRulesNow()).betaIdOnReports) return null;
  const company = await prisma.organization.findUnique({ where: { id: organizationId }, select: { betaSince: true, betaId: true } });
  return company?.betaSince && company.betaId ? company.betaId : null;
}

/**
 * Tidiga funktioner (0.98.0): the beta rule's early modules on one beta company (lib/beta.ts betaModulePlan) – what the rule wants
 * is turned on, what it turned on before and no longer wants is turned off, and the company's own choices are left alone. Run in a
 * transaction that holds the company's row; `early` is empty when the beta ends. Written with its line in the history.
 */
export async function syncBetaModules(tx: Prisma.TransactionClient, input: { organizationId: string; early: readonly string[]; actorId: string }) {
  const company = await tx.organization.findUnique({ where: { id: input.organizationId }, select: { disabledModules: true, betaModulesOn: true } });
  if (!company) return null;
  const plan = betaModulePlan({ disabled: company.disabledModules, applied: company.betaModulesOn, early: input.early });
  const sameApplied = [...company.betaModulesOn].sort().join() === [...plan.applied].sort().join();
  if (!plan.turnedOn.length && !plan.turnedOff.length && sameApplied) return plan;
  await tx.organization.update({ where: { id: input.organizationId }, data: { disabledModules: plan.disabled, betaModulesOn: plan.applied } });
  if (plan.turnedOn.length || plan.turnedOff.length)
    await tx.administrationEvent.create({ data: { actorId: input.actorId, organizationId: input.organizationId, action: "customer_beta_modules",
      detail: `Tidiga funktioner för betaföretag. ${moduleChangeDetail({ turnedOn: plan.turnedOn, turnedOff: plan.turnedOff })}` } });
  return plan;
}

/**
 * On: the company becomes a beta company from now and gets its betaid and the early modules. Off: the beta ends now and the
 * ordinary rules apply from then on; the ordinary trial counts from the end (lib/beta.ts trialAnchor), the owner is asked for the
 * ordinary terms at the next sign-in, and what the beta rule turned on goes off again. Nothing is erased.
 *
 * Safe when several processes try at once (0.98.0): the company's row is locked, `onlyIf` is asked about the row as it is then
 * (the end-date job: is the last day still passed?), and the change itself is a conditional update, so a beta ends once and is
 * logged once. `reason` is added to the history line.
 */
export async function setCompanyBeta(input: { organizationId: string; on: boolean; actorId: string; now?: Date; reason?: string;
  onlyIf?: (current: { betaSince: Date | null; betaEndsAt: Date | null }) => boolean }) {
  const now = input.now ?? new Date();
  const early = input.on ? (await betaRulesNow()).earlyModules : [];
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Organization" WHERE id=${input.organizationId} FOR UPDATE`;
    if (!rows.length) return null;
    const current = await tx.organization.findUniqueOrThrow({ where: { id: input.organizationId }, select: { betaSince: true, betaId: true, betaEndsAt: true, storageMode: true } });
    if (Boolean(current.betaSince) === input.on) return { changed: false, betaSince: current.betaSince, betaId: current.betaId };
    if (input.onlyIf && !input.onlyIf({ betaSince: current.betaSince, betaEndsAt: current.betaEndsAt })) return { changed: false, betaSince: current.betaSince, betaId: current.betaId };
    // The company's own end date (betaEndsAt, 0.98.0) and own early functions (2026-12-05) belong to the beta that ends: never
    // carried into a new one, so a new beta starts by following the beta rules.
    const own = { betaEndsAt: null, betaEarlyOwn: false, betaEarlyModules: [] };
    // Provperiodens slut (2026-12-06, 0.99.3): when the beta ends the company gets a new trial from today, with the trial
    // length in force and the same reminders; while it is a beta company the trial end never locks it.
    const trialEndsAt = input.on ? undefined : await trialEndForNewCompany(current.storageMode, now);
    const updated = await tx.organization.updateMany({ where: { id: input.organizationId, betaSince: input.on ? null : { not: null } },
      data: input.on ? { betaSince: now, betaEndedAt: null, ...own } : { betaSince: null, betaEndedAt: now, ...own, ...(trialEndsAt ? { trialEndsAt } : {}) } });
    if (!updated.count) return { changed: false, betaSince: current.betaSince, betaId: current.betaId };
    const betaId = input.on ? await ensureBetaId(tx, input.organizationId) : current.betaId;
    const trialLine = trialEndsAt ? `, med en provperiod till och med ${swedishDayKey(new Date(trialEndsAt.getTime() - 1))}` : "";
    await tx.administrationEvent.create({ data: { actorId: input.actorId, organizationId: input.organizationId, action: input.on ? "customer_beta_start" : "customer_beta_end",
      detail: `${input.reason ? `${input.reason} ` : ""}${input.on ? `Gjorde företaget till betaföretag (${betaId}). Betareglerna gäller.`
        : `Avslutade betan. Vanliga villkor och priser gäller nu${trialLine}. Ingen data raderas.`}` } });
    await syncBetaModules(tx, { organizationId: input.organizationId, early, actorId: input.actorId });
    return { changed: true, betaSince: input.on ? now : null, betaId };
  });
}
