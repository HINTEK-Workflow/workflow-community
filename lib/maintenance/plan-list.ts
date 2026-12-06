/**
 * Intervall › Underhållsplaner (ärende #25; Visa fler 2026-12-05): the list's choices, read by the server (SQL), the demo and the
 * page alike. Alla / Aktiva / Pausade, a search over the plan, the machine (and the part above it), Ansvarig and the round, and
 * the order: the nearest next job first, a plan with nothing coming last, then by name. A page at a time (lib/paged-list.ts).
 */
export const PLAN_LIST_FILTERS = ["all", "active", "paused"] as const;
export type PlanListFilter = (typeof PLAN_LIST_FILTERS)[number];
export const PLAN_LIST_FILTER_LABEL: Record<PlanListFilter, string> = { all: "Alla", active: "Aktiva", paused: "Pausade" };
export const PLAN_LIST_PAGE = 25;
/** Förfallet and De närmaste två veckorna (follow-up-server.ts followUpRows), rows per page. */
export const FOLLOW_UP_PAGE = 20;
/** A machine's Historik (follow-up-server.ts partHistory), rows per page. */
export const HISTORY_PAGE = 25;

export type PlanListRow = {
  id: string; partId: string; name: string; partPath: string[]; intervalText: string; isActive: boolean; assignedToName: string;
  /** The next job: its day (calendar time) or the hours (drifttimmar); null when nothing is coming. */
  next: string | null; nextRunHours: number | null; round: string | null; articles: number;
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
