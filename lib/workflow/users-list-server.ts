import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { pageAnswer, type PageRequest } from "@/lib/paged-list";
import { USER_FILTERS, userInvitationHref, userPersonHref, type UserFilter, type UserListItem, type UserListQuery, type UserStatus } from "./users-list";

/**
 * Användare a page at a time (Visa fler, 2026-12-05: "hämta inte data i onödan, ska vara snabbt och effektivt"; 2026-12-06).
 * The members and the open invitations of one company as one list, as lib/workflow/users-list.ts shows it: the chip (Alla, Aktiva,
 * Pausade, Inbjudna), the search (every word in the name, the e-mail or the role's word) and the sort (Namn, E-post, Roll with the
 * name after) are chosen in the database, and the chips are counted there over the whole list. The caller has checked that the
 * person administers the company (app/api/administration/route.ts); only that company's rows are read.
 */
export const MEMBER_SELECT = {
  id: true, role: true, canDeleteControls: true, workflowPermissions: true, isActive: true,
  user: { select: { id: true, name: true, email: true, isActive: true, lastLoginAt: true } },
} satisfies Prisma.OrganizationMemberSelect;
export const INVITATION_SELECT = {
  id: true, email: true, name: true, role: true, canDeleteControls: true, workflowPermissions: true, status: true, expiresAt: true, sentAt: true, createdAt: true,
} satisfies Prisma.OrganizationInvitationSelect;

const like = (word: string) => `%${word.replace(/[\\%_]/g, "\\$&")}%`;

export async function userListPage(organizationId: string, query: UserListQuery, page: PageRequest) {
  const rows = Prisma.sql`WITH rows AS (
    SELECT 'member'::text AS kind, u.id AS id, COALESCE(NULLIF(u.name, ''), u.email) AS name, u.email AS email, m.role::text AS role,
      (CASE WHEN NOT u."isActive" THEN 'inactive' WHEN m."isActive" THEN 'active' ELSE 'paused' END) AS status
    FROM "OrganizationMember" m JOIN "User" u ON u.id = m."userId" WHERE m."organizationId" = ${organizationId}
    UNION ALL
    SELECT 'invitation'::text, i.id, COALESCE(NULLIF(i.name, ''), i.email), i.email, i.role::text, (CASE WHEN i.status::text = 'PENDING' THEN 'sent' ELSE 'prepared' END)
    FROM "OrganizationInvitation" i WHERE i."organizationId" = ${organizationId} AND i.status::text IN ('PREPARED', 'PENDING')
  )`;
  // The role's word as userRoleLabel says it, so "admin" and "medarbetare" find the people as the list shows them.
  const roleWord = Prisma.sql`(CASE WHEN role IN ('OWNER', 'ADMIN') THEN 'Företagsadmin' WHEN role = 'MEMBER' THEN 'Medarbetare' ELSE role END)`;
  const words = query.q.toLocaleLowerCase("sv").split(/\s+/).filter(Boolean).slice(0, 8);
  const search = words.length ? Prisma.sql`AND ${Prisma.join(words.map((word) => Prisma.sql`(name || ' ' || email || ' ' || ${roleWord}) ILIKE ${like(word)}`), " AND ")}` : Prisma.empty;
  const chosen = query.filter === "invited" ? Prisma.sql`AND kind = 'invitation'` : query.filter === "active" ? Prisma.sql`AND status = 'active'`
    : query.filter === "paused" ? Prisma.sql`AND status IN ('paused', 'inactive')` : Prisma.empty;
  const order = query.sort === "email" ? Prisma.sql`lower(email) ASC, lower(name) ASC, id ASC`
    : query.sort === "role" ? Prisma.sql`(CASE WHEN role = 'MEMBER' THEN 1 ELSE 0 END) ASC, lower(name) ASC, id ASC`
      : Prisma.sql`lower(name) ASC, kind ASC, id ASC`;
  const [found, [counted]] = await Promise.all([
    prisma.$queryRaw<{ kind: string; id: string; name: string; email: string; role: string; status: string }[]>`${rows}
      SELECT kind, id, name, email, role, status FROM rows WHERE TRUE ${chosen} ${search} ORDER BY ${order} OFFSET ${page.skip} LIMIT ${page.take}`,
    // The chips count the whole list, as before: the search narrows the rows, never the chips.
    prisma.$queryRaw<{ all: bigint; active: bigint; paused: bigint; invited: bigint }[]>`${rows}
      SELECT COUNT(*) AS "all", COUNT(*) FILTER (WHERE status = 'active') AS "active", COUNT(*) FILTER (WHERE status IN ('paused', 'inactive')) AS "paused",
        COUNT(*) FILTER (WHERE kind = 'invitation') AS "invited" FROM rows`,
  ]);
  const counts = Object.fromEntries(USER_FILTERS.map((filter) => [filter, Number(counted?.[filter] ?? 0)])) as Record<UserFilter, number>;
  const items = found.map((row): UserListItem => ({
    kind: row.kind === "invitation" ? "invitation" : "member", id: row.id, name: row.name, email: row.email, role: row.role, status: row.status as UserStatus,
    href: row.kind === "invitation" ? userInvitationHref(row.id) : userPersonHref(row.id),
  }));
  // The searched total is what Visa fler counts towards; the chips stay the whole list's.
  const total = words.length ? Number((await prisma.$queryRaw<{ count: bigint }[]>`${rows} SELECT COUNT(*) AS "count" FROM rows WHERE TRUE ${chosen} ${search}`)[0]?.count ?? 0) : counts[query.filter];
  return { ...pageAnswer(items, page, total), counts };
}

/**
 * Grupper (2026-12-04) chooses among the company's active people – an active membership and an active account – by name. Only
 * their id and name, never their rights; the same people the list's Aktiva holds.
 */
export async function activePeople(organizationId: string) {
  const members = await prisma.organizationMember.findMany({ where: { organizationId, isActive: true, user: { isActive: true } }, select: { user: { select: { id: true, name: true, email: true } } } });
  return members.map((member) => ({ id: member.user.id, name: member.user.name || member.user.email })).sort((a, b) => a.name.localeCompare(b.name, "sv"));
}
