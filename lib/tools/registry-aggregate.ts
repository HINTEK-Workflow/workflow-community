import * as selfInspectionRoute from "@/app/api/self-inspection/route";
import * as taskStatisticsRoute from "@/app/api/task-statistics/route";
import * as timeRoute from "@/app/api/workflow-time/route";
import * as workItemsRoute from "@/app/api/work-items/route";
import { callRoute, ToolError } from "@/lib/tools/call-route";
import { COUNT_ROWS_MAX, defaultPeriod, GROUPS_MAX, summarizeTime, summarizeWork, type TimeGroup, type TimeRow, type WorkGroup, type WorkRow } from "@/lib/tools/aggregate";
import { DEVIATION_TYPE_FILTER_LABEL, DEVIATION_TYPE_FILTERS, type DeviationTypeFilter } from "@/lib/self-inspection/model";
import { UNASSIGNED_PERFORMER } from "@/lib/workflow/task-statistics";
import { swedishDayKey } from "@/lib/swedish-time";
import type { AGGREGATE_TOOL_CATALOG } from "@/lib/tools/catalog-aggregate";

/**
 * The runners of lib/tools/catalog-aggregate.ts (#62 etapp 4). Each reads the app's own route in the person's session – the
 * session, company, membership, role, module, Cloud and the AI principal's guards are the route's, exactly as in the lists – and
 * counts what came back (lib/tools/aggregate.ts). Nothing here reads the database itself.
 */
type Input = Record<string, unknown>;
type Row = Record<string, unknown>;
const rows = (value: unknown) => (Array.isArray(value) ? (value as Row[]) : []);
const PAGE = 48;
/** Pages read side by side when a count reads the whole list. */
const PARALLEL_PAGES = 4;

function period(input: Input) {
  const today = swedishDayKey(new Date());
  const chosen = defaultPeriod(today, input.from as string | undefined, input.to as string | undefined);
  if (chosen.to < chosen.from) throw new ToolError(400, "Slutdatumet ligger före startdatumet.");
  return chosen;
}

export const aggregateRunners: Record<keyof typeof AGGREGATE_TOOL_CATALOG, (input: Input) => Promise<unknown>> = {
  // The work list (Mina / Alla) page by page, 48 rows at a time, up to 2 000 rows: the same rows, permissions and filters as the list.
  count_work: async (input) => {
    const { filter = "open", scope = "mine", kind, origin, groupBy = "status", query = "", dueFrom, dueTo, completedFrom } = input as Record<string, string | undefined>;
    if (dueFrom && dueTo && dueTo < dueFrom) throw new ToolError(400, "Slutdatumet ligger före startdatumet.");
    const search = new URLSearchParams({ filter: filter!, scope: scope!, q: query!, limit: String(PAGE), sort: "due" });
    if (kind) search.set("kind", kind);
    if (origin) search.set("origin", origin);
    if (completedFrom) search.set("from", completedFrom);
    const page = (number: number) => callRoute(workItemsRoute.GET, "GET", `/api/work-items?${search}&page=${number}`);
    const first = await page(1);
    const listTotal = Number(first.total ?? 0);
    const read: WorkRow[] = rows(first.items) as WorkRow[];
    const pages = Math.min(Math.ceil(listTotal / PAGE), Math.ceil(COUNT_ROWS_MAX / PAGE));
    for (let next = 2; next <= pages; next += PARALLEL_PAGES) {
      const batch = await Promise.all(Array.from({ length: Math.min(PARALLEL_PAGES, pages - next + 1) }, (_, index) => page(next + index)));
      for (const answer of batch) read.push(...(rows(answer.items) as WorkRow[]));
    }
    const summary = summarizeWork(read, { groupBy: groupBy as WorkGroup, today: swedishDayKey(new Date()), dueFrom, dueTo });
    return {
      filter, scope, ...(kind ? { kind } : {}), ...summary,
      // complete: every row of the list was counted; otherwise only the first 2 000 (say so in the answer).
      listTotal, counted: read.length, complete: read.length >= listTotal,
      ...(first.counts ? { listCounts: first.counts } : {}),
      url: kind === "WORK_ORDER" ? "/?view=work_orders" : "/?view=tasks",
    };
  },

  // Översikt → Statistik's own count in PostgreSQL: created, completed and cancelled per day, week or month (the team needs Teamet).
  count_work_period: async (input) => {
    const { from, to } = period(input);
    const scope = input.scope === "all" ? "all" : "mine";
    const search = new URLSearchParams({ from, to, bucket: String(input.bucket ?? "auto"), type: String(input.type ?? "ALL"), ...(scope === "mine" ? { mine: "1" } : {}) });
    const result = await callRoute(taskStatisticsRoute.GET, "GET", `/api/task-statistics?${search}`);
    const kpis = (result.kpis ?? {}) as Row;
    const series = rows(result.series).filter((point) => Number(point.created) || Number(point.completed)).map((point) => ({ period: point.date, created: point.created, completed: point.completed }));
    return {
      from, to, scope, bucket: result.bucket, type: result.type,
      created: kpis.created ?? 0, completed: kpis.completed ?? 0, cancelled: kpis.cancelled ?? 0,
      measures: result.measures, goal: result.goal,
      // Only the periods with something in them, so a long period stays short.
      periods: series.slice(-60),
      // By the performer's name (a placeholder for the AI); nobody assigned is "".
      performers: rows(result.performers).slice(0, GROUPS_MAX).map((row) => ({ userName: row.name === UNASSIGNED_PERFORMER ? "" : row.name, created: row.created, completed: row.completed })),
      url: "/?view=stats",
    };
  },

  // Tidrapport's own read: the person's own entries, or the team's for whoever may see Teamet; summed per group here.
  count_time: async (input) => {
    const { from, to } = period(input);
    const scope = input.scope === "all" ? "all" : "mine";
    const result = await callRoute(timeRoute.GET, "GET", `/api/workflow-time?${new URLSearchParams({ ownFrom: from, teamFrom: from, teamTo: to })}`);
    const owners = new Map(rows(result.tasks).map((task) => [String(task.id), task]));
    const types = new Map(rows(result.timeTypes).map((type) => [String(type.id), String(type.name ?? "")]));
    const team = result.team as { members?: Row[]; entries?: Row[] } | null | undefined;
    const names = new Map(rows(team?.members).map((member) => [String(member.id), String(member.name ?? "")]));
    if (scope === "all" && !team) throw new ToolError(403, "Teamets tid kan bara läsas av en administratör eller den som får se Teamet. Fråga om din egen tid i stället.");
    const entries: (Row & { ownerId: string })[] = scope === "all"
      ? rows(team!.entries).map((entry) => ({ ...entry, ownerId: String(entry.taskId ?? "") }))
      : rows(result.tasks).flatMap((task) => rows(task.timeEntries).map((entry) => ({ ...entry, ownerId: String(task.id) })));
    const timeRows: TimeRow[] = entries.map((entry) => {
      const owner = owners.get(entry.ownerId) ?? {};
      const project = owner.kind === "PROJECT";
      return {
        userId: String(entry.userId ?? ""), userName: names.get(String(entry.userId ?? "")) ?? "", startedAt: String(entry.startedAt), day: swedishDayKey(new Date(String(entry.startedAt))),
        durationSec: Number(entry.durationSec ?? 0), running: !entry.endedAt, ownerId: entry.ownerId, ownerTitle: String(owner.title ?? ""), ownerKind: String(owner.kind ?? ""),
        projectId: project ? String(owner.id) : (owner.projectId as string | null | undefined) ?? null, projectName: project ? String(owner.title ?? "") : String((owner.project as Row | null | undefined)?.name ?? ""),
        timeTypeId: (entry.timeTypeId as string | null | undefined) ?? null, timeTypeName: entry.timeTypeId ? types.get(String(entry.timeTypeId)) ?? "" : "",
      };
    }).filter((row) => !input.projectId || row.projectId === input.projectId);
    return { scope, ...summarizeTime(timeRows, { groupBy: (input.groupBy ?? "project") as TimeGroup, from, to }), ...(entries.length >= 5_000 ? { possiblyIncomplete: true } : {}), url: "/?view=time" };
  },

  // Avvikelser's own counts (the read rule in the query: incidents only for whoever may see them); no entry's text is sent.
  count_deviations: async (input) => {
    const scope = input.scope === "all" ? "all" : "mine";
    const type = (input.type ?? "any") as DeviationTypeFilter;
    const ask = (status: "open" | "all") => callRoute(selfInspectionRoute.GET, "GET", `/api/self-inspection?${new URLSearchParams({ part: "deviations", status, type, scope, sort: "number", size: "5", ...(input.query ? { q: String(input.query) } : {}) })}`);
    const [open, all] = await Promise.all([ask("open"), ask("all")]);
    const status = (open.statusCounts ?? {}) as Record<string, number>;
    const openTypes = (open.typeCounts ?? {}) as Record<string, number>;
    const allTypes = (all.typeCounts ?? {}) as Record<string, number>;
    return {
      scope, open: status.open ?? 0, overdue: status.overdue ?? 0, all: status.all ?? 0,
      byType: DEVIATION_TYPE_FILTERS.filter((key) => key !== "any" && (allTypes[key] ?? 0) > 0).map((key) => ({ type: key, label: DEVIATION_TYPE_FILTER_LABEL[key], open: openTypes[key] ?? 0, all: allTypes[key] ?? 0 })),
      url: "/?view=deviations",
    };
  },
};
