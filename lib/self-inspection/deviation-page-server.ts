import { withElectrician } from "@/lib/self-inspection/electrician";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import type { Context } from "@/lib/kfid/server";
import { swedishDayKey } from "@/lib/swedish-time";
import { pageRequest, type PageRequest } from "@/lib/paged-list";
import { myWorkGroupIds } from "@/lib/workflow/work-groups-server";
import { DEVIATION_STATUS_FILTERS, DEVIATION_TYPE_FILTERS, deviationForReader, type DeviationTypeFilter, type DeviationView, type SelfInspectionView } from "./model";
import { DEVIATION_TYPE_KEYS, deviationReadWhere, OWN_TYPE_PREFIX } from "./incidents";
import { DEVIATION_PAGE, type DeviationPage, type DeviationPageQuery, type DeviationStatusFilter } from "./deviation-page";
import { withCloudDeviationOrders } from "./deviation-link-server";
import { companyPeople, DEVIATION_ENTRY_INCLUDE, deviationEntryOf, deviationViewerOf } from "./server";

/**
 * Avvikelser a page at a time in Cloud (Visa fler, 2026-12-05; the rules: ./deviation-page.ts). Every choice is a part of the
 * query – the read rule of ./incidents.ts first, then Mina | Alla, the status, the type and the search – the chips are counted in the
 * database, and only the page's entries are read in full, with their names and work orders as the view gives them.
 */
type Where = Prisma.SelfInspectionDeviationWhereInput;
const NOT_IMPROVEMENT: Where = { kind: { not: "IMPROVEMENT" } };
const OWN_TYPE: Where = { type: { startsWith: OWN_TYPE_PREFIX } };

export function deviationTypeWhere(type: DeviationTypeFilter): Where {
  if (type === "any") return {};
  if (type === "IMPROVEMENT") return { kind: "IMPROVEMENT" };
  if (type === "OWN") return { AND: [NOT_IMPROVEMENT, OWN_TYPE] };
  // Elinstallation is also what an older or unknown type reads as (incidents.ts deviationType).
  if (type === "SELF_INSPECTION") return { AND: [NOT_IMPROVEMENT, { type: { notIn: DEVIATION_TYPE_KEYS.filter((key) => key !== "SELF_INSPECTION" && key !== "OWN") } }, { NOT: OWN_TYPE }] };
  return { AND: [NOT_IMPROVEMENT, { type }] };
}

export function deviationStatusWhere(status: DeviationStatusFilter, today: string): Where {
  if (status === "open") return { status: { not: "DONE" } };
  if (status === "overdue") return { status: { not: "DONE" }, AND: [{ dueDate: { not: "" } }, { dueDate: { lt: today } }] };
  return {};
}

/** Mina: the reader's own, or an entry of the reader's group that nobody has taken (model.ts deviationIsMine). */
export const deviationScopeWhere = (scope: DeviationPageQuery["scope"], meId: string, groupIds: readonly string[]): Where => scope === "all" ? {}
  : { OR: [{ responsibleUserId: meId }, ...(groupIds.length ? [{ responsibleUserId: null, responsibleGroupId: { in: [...groupIds] } }] : [])] };

/** Every word in the number, the heading, the text, the action or Ansvarig (a person's name or the group's). */
export function deviationSearchWhere(q: string, people: readonly { id: string; name: string }[]): Where {
  const words = q.toLocaleLowerCase("sv").split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length) return {};
  return { AND: words.map((word): Where => {
    const named = people.filter((person) => person.name.toLocaleLowerCase("sv").includes(word)).map((person) => person.id).slice(0, 500);
    return { OR: [
      { title: { contains: word, mode: "insensitive" } }, { description: { contains: word, mode: "insensitive" } }, { action: { contains: word, mode: "insensitive" } },
      { responsibleUserId: null, responsibleGroup: { is: { name: { contains: word, mode: "insensitive" } } } },
      ...(named.length ? [{ responsibleUserId: { in: named } }] : []),
      ...(/^\d{1,9}$/.test(word) ? [{ number: Number(word) }] : []),
    ] };
  }) };
}

const ORDER: Record<Exclude<DeviationPageQuery["sort"], "due">, Prisma.SelfInspectionDeviationOrderByWithRelationInput[]> = {
  number: [{ number: "desc" }],
  updated: [{ updatedAt: "desc" }, { number: "desc" }],
  title: [{ title: "asc" }, { number: "desc" }],
};

/** The entries as the reader sees them: names, Mina, may handle, and the work order (title and status only with the right). */
async function readerViews(ctx: Context, rows: Prisma.SelfInspectionDeviationGetPayload<{ include: typeof DEVIATION_ENTRY_INCLUDE }>[], people: readonly { id: string; name: string }[]): Promise<DeviationView[]> {
  const viewer = (await withElectrician(deviationViewerOf(ctx), ctx.organizationId));
  const reader = { ...viewer, team: viewer.admin || viewer.team };
  const names = new Map(people.map((person) => [person.id, person.name]));
  const nameOf = (personId: string | null, fallback = "") => (personId && names.get(personId)) || fallback || "";
  const deviations = rows.map((row) => deviationForReader(deviationEntryOf(row), reader, nameOf));
  // The view's own enrichment (deviation-link-server.ts), given only the entries.
  const withOrders = await withCloudDeviationOrders(ctx, { deviations, hasProgram: false } as unknown as SelfInspectionView);
  return withOrders.deviations;
}

/** Entries by id as the reader may read them (Exportera): the read rule is part of the query. */
export async function cloudDeviationsById(ctx: Context, ids: readonly string[]): Promise<DeviationView[]> {
  if (!ids.length) return [];
  const viewer = (await withElectrician(deviationViewerOf(ctx), ctx.organizationId));
  const [rows, people] = await Promise.all([
    prisma.selfInspectionDeviation.findMany({ where: { organizationId: ctx.organizationId, id: { in: [...ids] }, AND: [deviationReadWhere(viewer)] }, orderBy: { number: "desc" }, include: DEVIATION_ENTRY_INCLUDE }),
    companyPeople(ctx.organizationId),
  ]);
  return readerViews(ctx, rows, people.all);
}

export async function cloudDeviationPage(ctx: Context, query: DeviationPageQuery, page: PageRequest = pageRequest(null, DEVIATION_PAGE), now = new Date()): Promise<DeviationPage> {
  const organizationId = ctx.organizationId;
  const viewer = (await withElectrician(deviationViewerOf(ctx), ctx.organizationId));
  const today = swedishDayKey(now);
  const [people, groupIds] = await Promise.all([companyPeople(organizationId), query.scope === "mine" ? myWorkGroupIds(organizationId, ctx.user.id) : Promise.resolve([] as string[])]);
  const base: Where[] = [{ organizationId }, deviationReadWhere(viewer), deviationScopeWhere(query.scope, ctx.user.id, groupIds), deviationSearchWhere(query.q, people.all)];
  const where = (parts: Where[]): Where => ({ AND: parts });
  const listed = where([...base, deviationStatusWhere(query.status, today), deviationTypeWhere(query.type)]);
  const count = (extra: Where[]) => prisma.selfInspectionDeviation.count({ where: where([...base, ...extra]) });
  const [statusCounts, typeCounts, types] = await Promise.all([
    Promise.all(DEVIATION_STATUS_FILTERS.map(async (key) => [key, await count([deviationStatusWhere(key, today), deviationTypeWhere(query.type)])] as const)),
    Promise.all(DEVIATION_TYPE_FILTERS.map(async (key) => [key, await count([deviationStatusWhere(query.status, today), deviationTypeWhere(key)])] as const)),
    prisma.selfInspectionDeviation.groupBy({ by: ["kind", "type"], where: where([{ organizationId }, deviationReadWhere(viewer)]) }),
  ]);
  const total = Object.fromEntries(statusCounts)[query.status] ?? 0;
  let rows: Prisma.SelfInspectionDeviationGetPayload<{ include: typeof DEVIATION_ENTRY_INCLUDE }>[];
  if (query.sort === "due") {
    // Närmaste datum: dated entries first, the nearest first, the undated ones last (deviation-list.ts sortDeviations).
    const dated = where([listed, { dueDate: { not: "" } }]);
    const datedCount = await prisma.selfInspectionDeviation.count({ where: dated });
    const fromDated = page.skip < datedCount ? await prisma.selfInspectionDeviation.findMany({ where: dated, orderBy: [{ dueDate: "asc" }, { number: "desc" }], skip: page.skip, take: page.take, include: DEVIATION_ENTRY_INCLUDE }) : [];
    const rest = page.take - fromDated.length;
    const fromUndated = rest > 0 ? await prisma.selfInspectionDeviation.findMany({ where: where([listed, { dueDate: "" }]), orderBy: [{ number: "desc" }], skip: Math.max(0, page.skip - datedCount), take: rest, include: DEVIATION_ENTRY_INCLUDE }) : [];
    rows = [...fromDated, ...fromUndated];
  } else {
    rows = await prisma.selfInspectionDeviation.findMany({ where: listed, orderBy: ORDER[query.sort], skip: page.skip, take: page.take, include: DEVIATION_ENTRY_INCLUDE });
  }
  const shown = rows.slice(0, page.size);
  // The entry a link points out is in the answer even when the choices leave it out (the read rule still applies).
  if (page.skip === 0 && query.focus && !shown.some((row) => row.id === query.focus)) {
    const focused = await prisma.selfInspectionDeviation.findFirst({ where: { organizationId, id: query.focus, AND: [deviationReadWhere(viewer)] }, include: DEVIATION_ENTRY_INCLUDE });
    if (focused) shown.unshift(focused);
  }
  return {
    items: await readerViews(ctx, shown, people.all),
    next: rows.length > page.size ? String(page.skip + page.size) : null,
    total,
    statusCounts: Object.fromEntries(statusCounts) as Record<DeviationStatusFilter, number>,
    typeCounts: Object.fromEntries(typeCounts) as Record<DeviationTypeFilter, number>,
    types: types.map((row) => ({ kind: row.kind, type: row.type })),
  };
}
