import type { PagedList } from "@/lib/paged-list";

/**
 * Loggar (2026-12-14: "logglistan går inte fälla ihop och går inte söka i"): the one shape of a log – who did what,
 * when – between the server and the shared list (features/workflow/activity-log.tsx). The search and the filters are chosen on
 * the server over the whole log the person may see, a page at a time (lib/paged-list.ts). Pure, so the server, the demo and the
 * tests read the same.
 */
export type ActivityRow = {
  id: string;
  /** What happened, in words ("Inloggning", or the administration history's whole sentence). */
  title: string;
  /** More about it, in words; empty when the title says it all. */
  detail: string;
  /** Whom it concerns, and who did it when that is someone else. */
  person: string | null;
  actor: string | null;
  /** Browser and system ("Chrome på Windows"), where the log keeps it. */
  client: string;
  at: string;
};
export type ActivityChoice = { value: string; label: string };
/** `types` and `people`: the choices of the filters, only on the first page; null or empty = the log has no such filter. */
export type ActivityPage = PagedList<ActivityRow> & { total: number; types?: ActivityChoice[]; people?: ActivityChoice[] };

/** Days back; "" is the whole log. */
export const ACTIVITY_PERIODS = [
  { value: "", label: "Hela loggen" }, { value: "1", label: "Senaste dygnet" }, { value: "7", label: "7 dagar" }, { value: "30", label: "30 dagar" }, { value: "90", label: "90 dagar" },
] as const;
export type ActivityPeriod = (typeof ACTIVITY_PERIODS)[number]["value"];
export type ActivityQuery = { q: string; type: string; person: string; period: ActivityPeriod };
export const EMPTY_ACTIVITY_QUERY: ActivityQuery = { q: "", type: "", person: "", period: "" };
export const ACTIVITY_PAGE = 25;

type Params = { get(name: string): string | null };
export function activityQuery(params: Params): ActivityQuery {
  const period = params.get("period") ?? "";
  return {
    q: (params.get("q") ?? "").trim().slice(0, 100), type: (params.get("type") ?? "").slice(0, 100), person: (params.get("person") ?? "").slice(0, 100),
    period: ACTIVITY_PERIODS.some((item) => item.value === period) ? period as ActivityPeriod : "",
  };
}
/** The address of the log with its choices; only what is chosen is in it. */
export function activityHref(source: string, query: ActivityQuery): string {
  const params = new URLSearchParams(Object.entries(query).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));
  return params.size ? `${source}${source.includes("?") ? "&" : "?"}${params}` : source;
}
export const activityFiltered = (query: ActivityQuery) => Boolean(query.q.trim() || query.type || query.person || query.period);
/** Every word must be found (as in the other lists); at most eight. */
export const activityWords = (q: string) => q.toLocaleLowerCase("sv").split(/\s+/).filter(Boolean).slice(0, 8);
export const hasWord = (text: string, word: string) => text.toLocaleLowerCase("sv").includes(word);
export const activitySince = (period: ActivityPeriod, now = new Date()) => (period ? new Date(now.getTime() - Number(period) * 86_400_000) : null);

/** The same event several times in a row: the newest, how many, and all of them for the one who wants to see each time. */
export type ActivityGroup = { key: string; row: ActivityRow; rows: ActivityRow[] };
const sameAs = (a: ActivityRow, b: ActivityRow) => a.title === b.title && a.detail === b.detail && a.person === b.person && a.actor === b.actor && a.client === b.client;
/** Only neighbours are put together, so the order of events is never changed. The key is the oldest row's: it holds when a newer one comes. */
export function groupActivity(rows: readonly ActivityRow[]): ActivityGroup[] {
  const groups: ActivityGroup[] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last && sameAs(last.row, row)) last.rows.push(row);
    else groups.push({ key: row.id, row, rows: [row] });
  }
  return groups;
}

/**
 * Who did it, without telling more than the viewer may know: a name only for the people given, otherwise what kind it was.
 * Rows written by the system itself ("system:…") have no person.
 */
export function actorName(actorId: string | null | undefined, names: ReadonlyMap<string, string>): string | null {
  if (!actorId) return null;
  if (actorId.startsWith("operator:")) return "operatör";
  if (actorId.startsWith("system:")) return "Workflow";
  return names.get(actorId) ?? "administratör";
}
