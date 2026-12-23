import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { DeviationViewer } from "./incidents";

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Rollen Elinstallatör (2026-12-18/19): the person who stands as Elinstallatör för regelefterlevnad in the company's
 * egenkontrollprogram (EKP) – an active member in a role marked ERE. Besides an admin only this person changes the EKP, the
 * settings of Kontroll före idrifttagning and closes an Elinstallation entry. The programme's roles never give any other right.
 */
export async function isComplianceElectrician(db: Db, organizationId: string, userId: string): Promise<boolean> {
  const found = await db.selfInspectionRoleMember.findFirst({
    where: { organizationId, userId, member: { isActive: true }, role: { isEre: true, program: { scopeKey: "company" } } },
    select: { id: true },
  });
  return Boolean(found);
}

/** Whether the company has an egenkontrollprogram; the electrician's locks apply only with one. */
export async function hasCompanyProgram(db: Db, organizationId: string): Promise<boolean> {
  return Boolean(await db.selfInspectionProgram.findUnique({ where: { organizationId_scopeKey: { organizationId, scopeKey: "company" } }, select: { id: true } }));
}

/** Who may keep the EKP and its locked settings: an admin, or the company's Elinstallatör för regelefterlevnad. */
export async function mayKeepProgram(ctx: { admin: boolean; organizationId: string; user: { id: string } }): Promise<boolean> {
  return ctx.admin || isComplianceElectrician(prisma, ctx.organizationId, ctx.user.id);
}

/** The log's viewer with the electrician's right to every Elinstallation entry (./incidents.ts). */
export async function withElectrician(viewer: DeviationViewer, organizationId: string): Promise<DeviationViewer> {
  if (viewer.admin) return viewer;
  return { ...viewer, ere: await isComplianceElectrician(prisma, organizationId, viewer.id) };
}
