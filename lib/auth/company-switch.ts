import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/kfid/errors";
import { activeAdminSupportGrant, companiesAskingForSupport } from "@/lib/security/support-access";

/**
 * Byt företag (2026-12-18): a person in more than one company chooses which one Workflow shows. Any active member may
 * switch – a Medarbetare too, or someone working as an electrician in a customer's company could never get back to their own.
 * The one rule for the profile menu (app/api/security/companies) and Inställningar › Företag (app/api/administration).
 */
export type CompanyChoice = { id: string; name: string; paused: boolean; /** Set for a company that asked for support: until when support may open it. */ supportUntil?: string };

export const NOT_A_MEMBER_TEXT = "Du måste vara medlem i företaget för att öppna arbetsytan.";

/** The companies the person is an active member of, by name; a paused company opens in read mode. */
export async function companiesOf(userId: string): Promise<CompanyChoice[]> {
  const rows = await prisma.organizationMember.findMany({
    where: { userId, isActive: true },
    select: { organization: { select: { id: true, name: true, isActive: true } } },
    orderBy: { organization: { name: "asc" } },
  });
  return rows.map(({ organization }) => ({ id: organization.id, name: organization.name, paused: !organization.isActive }));
}

/**
 * The superadmin's choices (2026-12-19): their own companies, and every company whose admin has asked for support right
 * now – opened as that company's admin until the request runs out (lib/kfid/server.ts). Nobody else sees support companies.
 */
export async function choicesOf(user: { id: string; role: string }): Promise<CompanyChoice[]> {
  const own = await companiesOf(user.id);
  if (user.role !== "SUPERADMIN") return own;
  const asking = (await companiesAskingForSupport()).filter((company) => !own.some((mine) => mine.id === company.id));
  return [...own, ...asking];
}

/**
 * Makes `organizationId` the person's active company: where they are an active member, or – for a superadmin – where the
 * company's admin has asked for support right now.
 */
export async function switchCompany(userId: string, organizationId: string, role?: string) {
  const member = await prisma.organizationMember.findFirst({ where: { organizationId, userId, isActive: true }, select: { id: true } });
  const support = !member && role === "SUPERADMIN" ? await activeAdminSupportGrant(organizationId) : null;
  if (!member && !support) throw new ApiError(403, NOT_A_MEMBER_TEXT);
  await prisma.user.update({ where: { id: userId }, data: { activeOrganizationId: organizationId } });
}
