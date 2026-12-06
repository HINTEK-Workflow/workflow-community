import { countByFilter, listSearchMatches, sortListItems, type ListSortKey } from "@/lib/list-filter";
import { pageOf, type PageRequest } from "@/lib/paged-list";
import { occurrenceHandled, roundPosition, roundWhereLabel, type ScheduleOccurrenceState, type ScheduleView } from "./form-schedule";
import { roundStartAction } from "./round-work-orders";
import type { WorkListScope } from "./work-list";

/**
 * Driftronder in the shared toppvisning (2026-10-31): Mina | Alla (a round has a responsible), chips with counts,
 * a search, the sort and Rader | Kort. Visa fler (2026-12-06): the server applies these rules to the company's readable rounds and
 * answers a page at a time (roundListPage below, app/api/form-schedules/route.ts ?list=1); Local applies the same to its file.
 */
// Alla last (Lika är rätt, 2026-11-13), as on Arbetsordrar and Inköp: right after Mina | Alla the word stood twice.
export const ROUND_FILTERS = ["attention", "today", "missed", "paused", "all"] as const;
export type RoundFilter = (typeof ROUND_FILTERS)[number];
export const ROUND_FILTER_LABEL: Record<RoundFilter, string> = { all: "Alla", attention: "Behöver åtgärd", today: "I dag", missed: "Missade", paused: "Pausade" };
export const ROUND_SORTS = ["due", "title", "updated"] as const satisfies readonly ListSortKey[];
export type RoundSort = (typeof ROUND_SORTS)[number];

/** What the rules read of a round (ScheduleView has it all). */
export type RoundListEntry = {
  id: string; title: string; active: boolean; assignedToUserId?: string | null; assignedToName?: string; templateName?: string; ruleText?: string; updatedAt?: string;
  overview: { today: Pick<ScheduleOccurrenceState, "state"> | null; missed: number; notDone?: number; openDeviations?: number; current: { date: string } | null; next: string | null };
};

/**
 * Behöver åtgärd (the dashboard's `&attention=1`, 2026-10-28): an active round with a missed or Ej utfört occasion, a fault
 * without a work order, or today's occasion not handled yet.
 */
export function roundNeedsAttention(round: RoundListEntry) {
  const { overview } = round;
  return round.active && Boolean(overview.missed || overview.notDone || overview.openDeviations || (overview.today && !occurrenceHandled(overview.today)));
}

export function roundMatches(round: RoundListEntry, filter: RoundFilter) {
  switch (filter) {
    case "all": return true;
    case "attention": return roundNeedsAttention(round);
    case "today": return round.active && Boolean(round.overview.today && !occurrenceHandled(round.overview.today));
    case "missed": return round.active && round.overview.missed > 0;
    case "paused": return !round.active;
  }
}

/** Mina: the rounds I am responsible for, and those of my groups (Grupper, 2026-12-04). */
export const isMyRound = (round: Pick<RoundListEntry, "assignedToUserId"> & { assignedGroupId?: string | null }, personId: string, groupIds: readonly string[] = []) =>
  Boolean(personId) && (round.assignedToUserId === personId || (!round.assignedToUserId && Boolean(round.assignedGroupId) && groupIds.includes(round.assignedGroupId!)));

/** The day a round is next to be done: the occasion to do now, else the next one; none for a paused or ended round. */
export const roundDueDay = (round: RoundListEntry) => round.active ? round.overview.current?.date ?? round.overview.next ?? null : null;

/**
 * The list as shown: scope, search, chips' counts (with the same scope and search) and the order – Närmaste datum (undated
 * last), Namn A–Ö or Senast ändrad; the name breaks ties.
 */
export function listRounds<T extends RoundListEntry>(rounds: readonly T[], input: { scope: WorkListScope | null; personId: string; filter: RoundFilter; q: string; sort: RoundSort; where?: (round: T) => string; groupIds?: readonly string[] }) {
  const base = rounds.filter((round) => (input.scope !== "mine" || isMyRound(round, input.personId, input.groupIds))
    && listSearchMatches(input.q, [round.title, round.templateName, round.ruleText, round.assignedToName, input.where?.(round)]));
  const counts = countByFilter(base, ROUND_FILTERS, roundMatches);
  const byName = { value: (round: T) => round.title };
  const items = sortListItems(base.filter((round) => roundMatches(round, input.filter)),
    input.sort === "title" ? [byName] : input.sort === "updated" ? [{ value: (round: T) => round.updatedAt ?? "", direction: "desc" as const }, byName] : [{ value: roundDueDay }, byName]);
  return { items, counts };
}

// ---- Visa fler (2026-12-06) -----------------------------------------------------------------------------------------------

/** Ronder per page: a round is a tall card, so fewer than a list of rows (the decision "Ronder (10)", 2026-11-02). */
export const ROUND_PAGE = 10;
export type RoundListQuery = { scope: WorkListScope | null; filter: RoundFilter; q: string; sort: RoundSort };
/** The list's choices from the address the page asks with; anything unknown is Alla, nearest date first. */
export const roundListQuery = (params: { get(name: string): string | null }): RoundListQuery => {
  const scope = params.get("scope");
  return {
    scope: scope === "mine" || scope === "all" ? scope : null,
    filter: (ROUND_FILTERS as readonly string[]).includes(params.get("filter") ?? "") ? params.get("filter") as RoundFilter : "all",
    q: (params.get("q") ?? "").trim().slice(0, 200),
    sort: (ROUND_SORTS as readonly string[]).includes(params.get("sort") ?? "") ? params.get("sort") as RoundSort : "due",
  };
};
/** The address of the list's first page. */
export const roundListHref = (query: RoundListQuery) =>
  `/api/form-schedules?${new URLSearchParams({ list: "1", filter: query.filter, sort: query.sort, ...(query.scope ? { scope: query.scope } : {}), ...(query.q.trim() ? { q: query.q.trim() } : {}) })}`;

/** Where a round is, as the search reads it: the place of the work order that holds it, its customer and project. */
export const roundWhereText = (round: Pick<ScheduleView, "holder">) => [roundWhereLabel(round.holder), round.holder?.customerName, round.holder?.projectName].filter(Boolean).join(" ");

/** The page's numbers, over every round the person may read: today's, the missed ones, Ej utfört, faults without a work order. */
export type RoundStats = { rounds: number; active: number; dueToday: number; missed: number; missedRounds: number; notDone: number; openFaults: number };
export function roundStats(rounds: readonly RoundListEntry[]): RoundStats {
  const active = rounds.filter((item) => item.active);
  return {
    rounds: rounds.length, active: active.length,
    dueToday: active.filter((item) => item.overview.today && !occurrenceHandled(item.overview.today)).length,
    missed: active.reduce((sum, item) => sum + item.overview.missed, 0),
    missedRounds: active.filter((item) => item.overview.missed > 0).length,
    // Ej utfört in the last 30 days (2026-10-28): followed up under Behöver åtgärd, never counted as missed.
    notDone: active.reduce((sum, item) => sum + (item.overview.notDone ?? 0), 0),
    openFaults: rounds.reduce((sum, item) => sum + (item.overview.openDeviations ?? 0), 0),
  };
}

/** A round on the map: where its work order is, its name, and Starta when there is an occasion to do now. */
export type RoundPin = NonNullable<ReturnType<typeof roundPosition>> & { id: string; label: string; href?: string };
export function roundPins(rounds: readonly ScheduleView[]): RoundPin[] {
  return rounds.flatMap((item) => {
    const position = roundPosition(item.holder);
    if (!position) return [];
    const action = item.overview.current ? roundStartAction(item) : null;
    return [{ id: item.id, ...position, label: `${item.title} · ${roundWhereLabel(item.holder)}`, ...(action ? { href: action.href } : {}) }];
  });
}

/**
 * One page of the list as the page shows it: the rounds of the page in the chosen order, the next page, the chips' counts (within
 * the scope and the search), the page's numbers over every readable round, and the pins of every round that matches (the map
 * shows the whole choice, not only the page). The same for the server, the demo and Local.
 */
export function roundListPage<T extends ScheduleView & { assignedGroupId?: string | null }>(rounds: readonly T[], query: RoundListQuery, page: PageRequest, who: { personId: string; groupIds: readonly string[] }) {
  const listed = listRounds(rounds, { ...query, personId: who.personId, groupIds: who.groupIds, where: roundWhereText });
  return { ...pageOf(listed.items, page), counts: listed.counts, stats: roundStats(rounds), pins: roundPins(listed.items) };
}
