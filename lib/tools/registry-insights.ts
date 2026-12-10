import * as myDayRoute from "@/app/api/my-day/route";
import * as capacityRoute from "@/app/api/planning-capacity/route";
import * as projectStatisticsRoute from "@/app/api/project-statistics/route";
import * as portfolioRoute from "@/app/api/project-portfolio/route";
import * as taskStatisticsRoute from "@/app/api/task-statistics/route";
import * as roundFollowUpsRoute from "@/app/api/round-follow-ups/route";
import * as recordChangesRoute from "@/app/api/record-changes/route";
import * as purchasesRoute from "@/app/api/purchases/route";
import * as newsRoute from "@/app/api/news/route";
import * as boardsRoute from "@/app/api/boards/route";
import { callRoute, pick } from "@/lib/tools/call-route";
import { capacityRows, capacityWeek, type CapacityData } from "@/lib/workflow/capacity-summary";
import { swedishDayKey } from "@/lib/swedish-time";
import type { INSIGHT_TOOL_CATALOG } from "@/lib/tools/catalog-insights";

/**
 * The runners of lib/tools/catalog-insights.ts (#62 etapp 5), spread into the registry's runners. All read: each runs the app's
 * own route in the person's session, so the person's read rights, the team rule and the modules are the route's, and the answer is
 * trimmed to what a client needs, with the link to the page in Workflow (`url`).
 */
type Input = Record<string, unknown>;
type Row = Record<string, unknown>;
const q = (value: unknown) => encodeURIComponent(String(value ?? ""));
const rows = (value: unknown) => (Array.isArray(value) ? (value as Row[]) : []);
const query = (input: Record<string, unknown>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : "";
};

/** The week of a day as Planering's Kapacitet counts it: the Swedish Monday to Sunday. */
export function capacityWindow(dayKey: string | undefined, now = new Date()) {
  const anchor = dayKey ? new Date(`${dayKey}T12:00:00Z`) : now;
  const week = capacityWeek(anchor);
  return { anchor, from: swedishDayKey(week.startsAt), to: swedishDayKey(new Date(week.endsAt.getTime() - 1)) };
}

/** Kapacitet's rows for the week, from what /api/planning-capacity answers (the page's own count, lib/workflow/capacity-summary.ts). */
export function capacityAnswer(data: CapacityData, window: ReturnType<typeof capacityWindow>) {
  const counted = capacityRows({ members: data.members, absences: data.absences, activities: data.activities }, window.anchor);
  const hours = (minutes: number) => Math.round(minutes / 6) / 10;
  return {
    week: { from: window.from, to: window.to }, team: data.canViewTeam ?? false,
    people: counted.rows.map((row) => ({ userId: row.id, name: row.name, plannedHours: hours(row.plannedMinutes), availableHours: hours(row.availableMinutes), overplannedHours: hours(row.overplannedMinutes),
      conflictHours: hours(row.conflictMinutes), plannedPercent: row.plannedPercent, absences: row.absences.map((absence) => pick(absence as unknown as Row, ["label", "from", "to"])) })),
    noFixedHours: data.members.filter((member) => member.noFixedHours).map((member) => member.name),
    unassignedHours: hours(counted.unassignedMinutes),
    url: "/?view=capacity",
  };
}

export const insightRunners: Record<keyof typeof INSIGHT_TOOL_CATALOG, (input: Input) => Promise<unknown>> = {
  get_my_day: async () => ({ ...(await callRoute(myDayRoute.GET, "GET", "/api/my-day?tiles=next,overdue,deviations")), url: "/" }),
  get_planning_capacity: async ({ week }) => {
    const window = capacityWindow(typeof week === "string" ? week : undefined);
    const data = await callRoute(capacityRoute.GET, "GET", `/api/planning-capacity?from=${q(window.from)}&to=${q(window.to)}`);
    return capacityAnswer(data as unknown as CapacityData, window);
  },
  get_project_statistics: async ({ from, to, filter, page }) => ({ ...(await callRoute(projectStatisticsRoute.GET, "GET", `/api/project-statistics${query({ from, to, filter, page })}`)), url: "/?view=stats" }),
  get_project_portfolio: async ({ state }) => {
    const portfolio = await callRoute(portfolioRoute.GET, "GET", `/api/project-portfolio${query({ state })}`);
    const projects = rows(portfolio.rows);
    return {
      today: portfolio.today, total: projects.length,
      projects: projects.slice(0, 50).map((row) => ({ ...pick(row, ["id", "name", "customer", "responsible", "statusLabel", "ongoing", "overdue", "frame", "completion", "jobsDone", "jobsTotal", "budgetMinutes", "quotedMinutes", "effort", "obstacles", "lateJobs", "nextMilestone", "startDate", "endDate"]),
        url: `/?view=project&projectId=${encodeURIComponent(String(row.id))}` })),
      issues: rows(portfolio.issues).slice(0, 50).map((issue) => ({ ...pick(issue, ["projectId", "projectName", "taskId", "title", "kind", "reason", "text", "days"]),
        url: `/?view=workflow_task&taskId=${encodeURIComponent(String(issue.taskId))}&taskType=${encodeURIComponent(String(issue.taskKind ?? "WORK_ORDER"))}` })),
    };
  },
  get_task_statistics: async ({ from, to, type, mine, page }) => ({ ...(await callRoute(taskStatisticsRoute.GET, "GET", `/api/task-statistics${query({ from, to, type, mine: mine ? "1" : undefined, page })}`)), url: "/?view=stats" }),
  list_round_follow_ups: async ({ workOrderId }) => ({ ...(await callRoute(roundFollowUpsRoute.GET, "GET", `/api/round-follow-ups?workOrderId=${q(workOrderId)}`)),
    url: `/?view=workflow_task&taskId=${encodeURIComponent(String(workOrderId))}&taskType=WORK_ORDER` }),
  list_record_changes: async ({ recordType, recordId, after }) => callRoute(recordChangesRoute.GET, "GET", `/api/record-changes${query({ type: recordType, id: recordId, after })}`),
  list_purchases: async ({ query: words, filter, page }) => ({ ...(await callRoute(purchasesRoute.GET, "GET", `/api/purchases${query({ q: words, filter: filter ?? "open", page })}`)), url: "/?view=purchases" }),
  list_news: async ({ filter, query: words }) => {
    const news = await callRoute(newsRoute.GET, "GET", `/api/news${query({ filter, q: words })}`);
    return { items: rows(news.items), hasMore: Boolean(news.next), drafts: news.drafts ?? null, url: "/?view=news" };
  },
  list_boards: async () => {
    const boards = await callRoute(boardsRoute.GET, "GET", "/api/boards?part=list");
    return { boards: rows(boards.items).map((board) => pick(board, ["id", "name", "description", "updatedAt", "updatedBy", "mine", "cards", "orientation", "published"])), url: "/?view=boards" };
  },
};
