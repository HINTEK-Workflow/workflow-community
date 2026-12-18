import { allowedFilter } from "@/lib/url-filters";
import { DEVIATION_SORTS, sortDeviations, type DeviationSort } from "./deviation-list";
import {
  DEVIATION_SCOPES, DEVIATION_STATUS_FILTERS, DEVIATION_TYPE_FILTERS, deviationInScope, deviationMatches, deviationSearchMatches, deviationTypeMatches,
  type DeviationFilter, type DeviationScope, type DeviationTypeFilter, type DeviationView,
} from "./model";
import { pageOf, type PagedList, type PageRequest } from "@/lib/paged-list";

/**
 * Avvikelser a page at a time (Visa fler, 2026-12-05): the page's choices – Mina | Alla, Öppna | Förfallna | Alla, the type,
 * the search and the sort – go to the server (./deviation-page-server.ts), which chooses, counts and sorts in the database and
 * answers 25 entries at a time. The entry a link points out (`focus`) is always in the answer. Local and the demo hold the whole
 * log in their file and use the same rules here (deviationPageOf). Display only: the server checks the read rule on every page.
 */
export const DEVIATION_PAGE = 25;
export type DeviationStatusFilter = (typeof DEVIATION_STATUS_FILTERS)[number];
export type DeviationPageQuery = { status: DeviationStatusFilter; type: DeviationTypeFilter; scope: DeviationScope; q: string; sort: DeviationSort; focus: string | null };
export type DeviationPage = PagedList<DeviationView> & {
  /** Each status chip's count with the other choices (type, scope, search). */
  statusCounts: Record<DeviationStatusFilter, number>;
  /** Each type chip's count with the other choices (status, scope, search). */
  typeCounts: Record<DeviationTypeFilter, number>;
  /** The types the reader's entries have, for the type filter's choices. */
  types: { kind: string; type: string }[];
};

type Params = { get(name: string): string | null };
export function deviationPageQuery(params: Params): DeviationPageQuery {
  const focus = (params.get("focus") ?? "").trim();
  return {
    status: allowedFilter(params.get("status"), DEVIATION_STATUS_FILTERS) ?? "open",
    type: allowedFilter(params.get("type"), DEVIATION_TYPE_FILTERS) ?? "any",
    scope: allowedFilter(params.get("scope"), DEVIATION_SCOPES) ?? "all",
    q: (params.get("q") ?? "").trim().slice(0, 100),
    sort: allowedFilter(params.get("sort"), DEVIATION_SORTS) ?? "number",
    focus: focus && focus.length <= 64 ? focus : null,
  };
}

/** The address of the list's first page with every choice (the page's key; the cursor is added by usePagedList). */
export const deviationPageHref = (query: DeviationPageQuery) => `/api/self-inspection?${new URLSearchParams({ part: "deviations", status: query.status, type: query.type, scope: query.scope, sort: query.sort,
  ...(query.q ? { q: query.q } : {}), ...(query.focus ? { focus: query.focus } : {}) })}`;

/** The same page from a log held whole (Local, the demo): the same rules, counts and order as the server. */
export function deviationPageOf(entries: readonly DeviationView[], query: DeviationPageQuery, input: { meId: string; groupIds: readonly string[]; today: string }, page: PageRequest): DeviationPage {
  const matches = (item: DeviationView, choice: { status?: DeviationFilter; type?: DeviationTypeFilter }) => deviationInScope(item, query.scope, input.meId, input.groupIds)
    && deviationMatches(item, choice.status ?? query.status, { meId: input.meId, today: input.today, groupIds: input.groupIds }) && deviationTypeMatches(item, choice.type ?? query.type) && deviationSearchMatches(item, query.q);
  const statusCounts = Object.fromEntries(DEVIATION_STATUS_FILTERS.map((key) => [key, entries.filter((item) => matches(item, { status: key })).length])) as Record<DeviationStatusFilter, number>;
  const typeCounts = Object.fromEntries(DEVIATION_TYPE_FILTERS.map((key) => [key, entries.filter((item) => matches(item, { type: key })).length])) as Record<DeviationTypeFilter, number>;
  const listed = sortDeviations(entries.filter((item) => matches(item, {})), query.sort);
  const answer = pageOf(listed, page);
  const focused = page.skip === 0 && query.focus && !answer.items.some((item) => item.id === query.focus) ? entries.find((item) => item.id === query.focus) : undefined;
  return { ...answer, items: focused ? [focused, ...answer.items] : answer.items, statusCounts, typeCounts,
    types: [...new Map(entries.map((item) => [`${item.kind ?? ""}|${item.type ?? ""}`, { kind: item.kind ?? "DEVIATION", type: item.type ?? "" }])).values()] };
}
