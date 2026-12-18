import type { ListSortKey } from "@/lib/list-filter";

/**
 * Intervall › Underhållsplaner (ärende #25; Visa fler 2026-12-05): the list's choices, read by the server (SQL), the demo and the
 * page alike. Alla / Aktiva / Pausade, a search over the plan, the machine (and the part above it), Ansvarig and the round, and
 * the order: the nearest next job first, a plan with nothing coming last, then by name. A page at a time (lib/paged-list.ts).
 */
export const PLAN_LIST_FILTERS = ["all", "active", "paused"] as const;
export type PlanListFilter = (typeof PLAN_LIST_FILTERS)[number];
export const PLAN_LIST_FILTER_LABEL: Record<PlanListFilter, string> = { all: "Alla", active: "Aktiva", paused: "Pausade" };
/**
 * Mina | Alla (Enhetlighet 2026-12-08, as Driftronder): Mina is the plans I am Ansvarig for, and those of my groups where no person
 * is named – the same rule as a round's (lib/workflow/round-list.ts isMyRound). Alla when the address says nothing else.
 */
export const PLAN_LIST_SCOPES = ["mine", "all"] as const;
export type PlanListScope = (typeof PLAN_LIST_SCOPES)[number];
export const planListScope = (raw: string | null | undefined): PlanListScope => raw === "mine" ? "mine" : "all";
export const isMyPlan = (plan: { assignedToUserId?: string | null; assignedGroupId?: string | null }, personId: string, groupIds: readonly string[] = []) =>
  Boolean(personId) && (plan.assignedToUserId === personId || (!plan.assignedToUserId && Boolean(plan.assignedGroupId) && groupIds.includes(plan.assignedGroupId!)));
/**
 * Sortera (Enhetlighet, släpp C, 2026-12-07: "Sortera och Rader/Kort som på Arbetsordrar"): Närmaste datum stays the first
 * choice (the nearest next job, as before), Senast ändrad and Namn A–Ö beside it; the drop-down shows them in the shared order.
 */
export const PLAN_LIST_SORTS = ["due", "updated", "title"] as const satisfies readonly ListSortKey[];
export type PlanListSort = (typeof PLAN_LIST_SORTS)[number];
export const planListSort = (raw: string | null | undefined): PlanListSort => (PLAN_LIST_SORTS as readonly string[]).includes(raw ?? "") ? raw as PlanListSort : "due";
export const PLAN_LIST_PAGE = 25;
/** Förfallet and De närmaste två veckorna (follow-up-server.ts followUpRows), rows per page. */
export const FOLLOW_UP_PAGE = 20;
/** A machine's Historik (follow-up-server.ts partHistory), rows per page. */
export const HISTORY_PAGE = 25;

export type PlanListRow = {
  id: string; partId: string; name: string; partPath: string[]; intervalText: string; isActive: boolean; assignedToName: string;
  /** The next job: its day (calendar time) or the hours (drifttimmar); null when nothing is coming. */
  next: string | null; nextRunHours: number | null; round: string | null; articles: number;
  /** When the plan was last changed (ISO), for Senast ändrad; "" where it is not known (the demo). */
  updatedAt?: string;
};

export const planListFilter = (raw: string | null | undefined): PlanListFilter => (PLAN_LIST_FILTERS as readonly string[]).includes(raw ?? "") ? raw as PlanListFilter : "all";
export const planListQuery = (raw: string | null | undefined) => (raw ?? "").trim().slice(0, 100);
export const planMatchesFilter = (row: { isActive: boolean }, filter: PlanListFilter) => filter === "all" || (filter === "active" ? row.isActive : !row.isActive);
export const planMatchesQuery = (row: Pick<PlanListRow, "name" | "partPath" | "assignedToName" | "round">, query: string) => {
  const needle = query.trim().toLocaleLowerCase("sv-SE");
  return !needle || [row.name, ...row.partPath, row.assignedToName, row.round ?? ""].some((text) => text.toLocaleLowerCase("sv-SE").includes(needle));
};
/** Nearest next job first; a plan with nothing coming last; then by name. */
export const comparePlanRows = (a: Pick<PlanListRow, "next" | "name" | "id">, b: Pick<PlanListRow, "next" | "name" | "id">) =>
  (a.next ?? "9999").localeCompare(b.next ?? "9999") || a.name.localeCompare(b.name, "sv") || a.id.localeCompare(b.id);
type SortablePlan = Pick<PlanListRow, "next" | "name" | "id" | "updatedAt">;
const comparePlanNames = (a: SortablePlan, b: SortablePlan) => a.name.localeCompare(b.name, "sv") || a.id.localeCompare(b.id);
/** The same order as the server for each sort: Närmaste datum (above), Senast ändrad (newest first, then by name) or Namn A–Ö. */
export function comparePlanRowsBy(sort: PlanListSort): (a: SortablePlan, b: SortablePlan) => number {
  if (sort === "title") return comparePlanNames;
  if (sort === "updated") return (a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || comparePlanNames(a, b);
  return comparePlanRows;
}
