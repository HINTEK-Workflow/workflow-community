import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { pageAnswer, type PageRequest } from "@/lib/paged-list";
import { administrationKind, administrationKinds, administrationNeedles, administrationText } from "./administration-words";
import { activitySince, activityWords, actorName, hasWord, type ActivityPage, type ActivityQuery } from "./model";

/**
 * Administrationshistorik a page at a time, searched and filtered over the whole log. The caller has checked that the person
 * administers the company (app/api/administration/route.ts); the company always stands beside the choices (AND), so no choice
 * can reach another company's rows. Names only of the company's own people.
 */
export async function administrationLog(organizationId: string, query: ActivityQuery, page: PageRequest): Promise<ActivityPage> {
  const [members, actions] = await Promise.all([
    prisma.organizationMember.findMany({ where: { organizationId }, select: { userId: true, user: { select: { name: true, email: true } } } }),
    prisma.administrationEvent.groupBy({ by: ["action"], where: { organizationId } }).then((rows) => rows.map((row) => row.action)),
  ]);
  const names = new Map(members.map((member) => [member.userId, member.user.name || member.user.email] as const));
  const since = activitySince(query.period);
  const filters: Prisma.AdministrationEventWhereInput[] = [{ organizationId }];
  if (query.type) filters.push({ action: { in: actions.filter((action) => administrationKind(action).value === query.type) } });
  if (query.person) filters.push({ actorId: names.has(query.person) ? query.person : { in: [] } });
  if (since) filters.push({ createdAt: { gte: since } });
  for (const word of activityWords(query.q)) {
    const needles = administrationNeedles(word);
    filters.push({ OR: [
      ...needles.contains.map((contains) => ({ detail: { contains, mode: "insensitive" as const } })),
      { action: { in: needles.actions } },
      { actorId: { in: [...names].filter(([, name]) => hasWord(name, word)).map(([id]) => id) } },
    ] });
  }
  const where = { AND: filters } satisfies Prisma.AdministrationEventWhereInput;
  const [rows, total] = await Promise.all([
    prisma.administrationEvent.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: page.skip, take: page.take, select: { id: true, action: true, detail: true, actorId: true, createdAt: true } }),
    prisma.administrationEvent.count({ where }),
  ]);
  const items = rows.map((row) => ({ id: row.id, title: administrationText(row.action, row.detail), detail: "", person: null, actor: actorName(row.actorId, names), client: "", at: row.createdAt.toISOString() }));
  return { ...pageAnswer(items, page), total, ...(page.skip ? {} : { types: administrationKinds(actions), people: choices(names) }) };
}

const choices = (names: ReadonlyMap<string, string>) => [...names].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "sv"));
