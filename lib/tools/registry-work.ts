import * as tasksRoute from "@/app/api/workflow-tasks/route";
import * as inspectionRoute from "@/app/api/self-inspection/route";
import * as timeRoute from "@/app/api/workflow-time/route";
import * as planningRoute from "@/app/api/planned-activities/route";
import * as capacityRoute from "@/app/api/planning-capacity/route";
import * as roundsRoute from "@/app/api/form-schedules/route";
import { callRoute, pick, ToolError } from "@/lib/tools/call-route";
import type { WORK_TOOL_CATALOG } from "@/lib/tools/catalog-work";

/**
 * The runners of lib/tools/catalog-work.ts (#62 etapp 5), spread into the registry's runners. Each runs the app's own route and
 * action in the person's session – workflow-tasks (timer, reopen, DELETE), workflow-time (delete), planned-activities (save with
 * id) and form-schedules (save, start_round, mark_not_done, delete) – so the rights, the levels, the risk step, the time periods
 * and the round planning rules are the route's. A save reads the record first and sends it back with only the given fields.
 */
type Input = Record<string, unknown>;
type Row = Record<string, unknown>;
const q = (value: unknown) => encodeURIComponent(String(value ?? ""));
const rows = (value: unknown) => (Array.isArray(value) ? (value as Row[]) : []);
const given = (input: Input, keys: readonly string[]) => Object.fromEntries(keys.filter((key) => input[key] !== undefined).map((key) => [key, input[key]]));
const taskUrl = (id: unknown) => `/?view=workflow_task&taskId=${encodeURIComponent(String(id))}`;
const ROUNDS_URL = "/?view=rounds";

const RULE_KEYS = ["frequency", "interval", "weekdays", "startDate", "endDate", "time", "durationMinutes", "anyDay"] as const;

/** A booking as the planned-activities route saves it: what it has – also every booked person and their share – with the given fields. */
export function activitySaveBody(activity: Row, input: Input) {
  const people = (activity.assignedToUserIds as string[] | undefined) ?? (activity.assignedToUserId ? [String(activity.assignedToUserId)] : []);
  const assignments = (activity.assignments as Row[] | undefined) ?? [];
  // A person given takes the first place; the others stay booked as they were.
  const chosen = typeof input.assignedToUserId === "string" ? input.assignedToUserId : null;
  const ids = chosen ? [chosen, ...people.filter((person) => person !== chosen && person !== people[0])] : people;
  return {
    id: activity.id, version: activity.version, title: activity.title, description: activity.description ?? "", kind: activity.kind, status: activity.status,
    startsAt: activity.startsAt, endsAt: activity.endsAt, projectId: activity.projectId ?? null, workflowTaskId: activity.workflowTaskId ?? null,
    assignedToUserId: ids[0] ?? null, assignedToUserIds: ids, assignedToName: "",
    assignments: assignments.filter((row) => ids.includes(String(row.userId))),
    ...given(input, ["title", "description", "startsAt", "endsAt", "kind", "status"]),
  };
}

/**
 * A round as the form-schedules route saves it: what it has – the rule's other parts, the reminders, the group – with the given
 * fields. A person given takes the place of a group (Ansvarig is a person or a group); `name` is that person's name.
 */
export function roundSaveBody(round: Row, input: Input, name: string) {
  const person = input.assignedToUserId !== undefined;
  return {
    id: round.id, version: round.version, title: input.title ?? round.title, templateId: input.templateId ?? round.templateId,
    assignedToUserId: person ? input.assignedToUserId : round.assignedToUserId ?? null,
    assignedToName: person ? (input.assignedToUserId ? name : "") : round.assignedToName ?? "",
    ...(person ? { assignedGroupId: null } : round.assignedGroupId !== undefined ? { assignedGroupId: round.assignedGroupId } : {}),
    active: input.active ?? round.active ?? true,
    rule: { ...((round.rule as Row | undefined) ?? {}), ...given(input, RULE_KEYS) },
    reminders: round.reminders ?? { bell: true, email: false },
  };
}

/** A new round as the form-schedules route takes it, without a work order (start_round makes it for an occurrence). */
export function newRoundBody(input: Input, name: string) {
  return {
    title: input.title, templateId: input.templateId, assignedToUserId: input.assignedToUserId ?? null, assignedToName: input.assignedToUserId ? name : "",
    active: input.active ?? true, rule: { frequency: "DAILY", interval: 1, weekdays: [], endDate: "", ...given(input, RULE_KEYS) },
  };
}

/** A member's name as Planering shows it (whoever sees the team gets everyone, others themselves); "" when not found. */
async function memberName(userId: unknown) {
  if (typeof userId !== "string" || !userId) return "";
  const capacity = await callRoute(capacityRoute.GET, "GET", "/api/planning-capacity?from=2000-01-01&to=2000-01-01").catch(() => null);
  return String(rows(capacity?.members).find((member) => member.id === userId)?.name ?? "");
}

const timer = (taskId: unknown, command: "START" | "PAUSE") => callRoute(tasksRoute.POST, "POST", "/api/workflow-tasks", { action: "timer", id: taskId, command });
const rounds = (body: Row) => callRoute(roundsRoute.POST, "POST", "/api/form-schedules", body);

export const workRunners: Record<keyof typeof WORK_TOOL_CATALOG, (input: Input) => Promise<unknown>> = {
  // ---------- the jobs ----------
  start_task_timer: async ({ taskId }) => {
    const result = await timer(taskId, "START");
    return { id: taskId, running: true, pausedElsewhere: Array.isArray(result.stopped) ? result.stopped.length : 0, url: taskUrl(taskId) };
  },
  stop_task_timer: async ({ taskId }) => {
    await timer(taskId, "PAUSE");
    return { id: taskId, running: false, url: taskUrl(taskId) };
  },
  reopen_task: async ({ taskId }) => {
    await callRoute(tasksRoute.POST, "POST", "/api/workflow-tasks", { action: "reopen", id: taskId });
    return { id: taskId, url: taskUrl(taskId) };
  },
  delete_task: async ({ taskId }) => callRoute(tasksRoute.DELETE, "DELETE", `/api/workflow-tasks?id=${q(taskId)}`),

  // ---------- time and bookings ----------
  create_deviation: async ({ title, description, category }) => {
    const saved = await callRoute(inspectionRoute.POST, "POST", "/api/self-inspection", {
      action: "save_deviation", deviation: { title, description, category, kind: "DEVIATION", status: "OPEN" },
    });
    return { id: saved.createdDeviationId };
  },
  correct_time_entry: async ({ timeEntryId, startedAt, endedAt, reason }) => {
    const own = await callRoute(timeRoute.GET, "GET", "/api/workflow-time");
    for (const task of rows(own.tasks)) {
      const current = rows(task.timeEntries).find((entry) => entry.id === timeEntryId && entry.userId === own.currentUserId);
      if (!current) continue;
      if (!current.endedAt) throw new ToolError(409, "Pausa tiden innan du rättar den.");
      const owner = task.kind === "PROJECT" ? { projectId: task.id } : { taskId: task.id };
      return callRoute(timeRoute.POST, "POST", "/api/workflow-time", {
        action: "save", reason, entry: { ...owner, id: timeEntryId, startedAt, endedAt, note: current.note },
      });
    }
    throw new ToolError(404, "Tidposten finns inte bland dina senaste egna tider.");
  },
  delete_time_entry: async ({ timeEntryId, reason }) => callRoute(timeRoute.POST, "POST", "/api/workflow-time", { action: "delete", id: timeEntryId, reason: reason ?? "" }),
  update_planned_activity: async (input) => {
    const result = await callRoute(planningRoute.GET, "GET", `/api/planned-activities?id=${q(input.activityId)}`);
    const activity = rows(result.activities).find((item) => item.id === input.activityId && !item.deletedAt);
    if (!activity) throw new ToolError(404, "Planeringen hittades inte.");
    const saved = await callRoute(planningRoute.POST, "POST", "/api/planned-activities", { action: "save", activity: activitySaveBody(activity, input) });
    return { id: saved.id, version: saved.version, ...(saved.warning ? { warning: saved.warning } : {}), url: "/?view=planning" };
  },

  // ---------- rounds ----------
  list_rounds: async ({ query, filter, scope, page }) => {
    const skip = (Math.max(1, Number(page ?? 1)) - 1) * 10;
    const search = new URLSearchParams({ list: "1", filter: String(filter ?? "all"), sort: "due", ...(scope ? { scope: String(scope) } : {}), ...(query ? { q: String(query) } : {}), ...(skip ? { cursor: String(skip) } : {}) });
    const result = await callRoute(roundsRoute.GET, "GET", `/api/form-schedules?${search}`);
    if (result.canRead === false) throw new ToolError(403, "Du saknar behörighet att läsa driftronder.");
    return {
      total: result.total, hasMore: Boolean(result.next), counts: result.counts,
      rounds: rows(result.items).map((round) => {
        const overview = (round.overview ?? {}) as Row;
        return {
          ...pick(round, ["id", "title", "templateId", "templateName", "assignedToUserId", "assignedToName", "active", "ruleText", "canEdit"]),
          today: overview.today ?? null, next: overview.next ?? null, missed: overview.missed ?? 0, notDone: overview.notDone ?? 0, openDeviations: overview.openDeviations ?? 0,
          url: ROUNDS_URL,
        };
      }),
      url: ROUNDS_URL,
    };
  },
  create_round: async (input) => {
    const created = await rounds({ action: "save", schedule: newRoundBody(input, await memberName(input.assignedToUserId)) });
    return { id: created.id, url: ROUNDS_URL };
  },
  update_round: async (input) => {
    const result = await callRoute(roundsRoute.GET, "GET", `/api/form-schedules?round=${q(input.scheduleId)}`);
    const round = result.schedule as Row | null;
    if (!round?.id) throw new ToolError(404, "Ronden hittades inte.");
    await rounds({ action: "save", schedule: roundSaveBody(round, input, await memberName(input.assignedToUserId)) });
    return { id: round.id, url: ROUNDS_URL };
  },
  start_round: async ({ scheduleId, occurrence }) => {
    const started = await rounds({ action: "start_round", scheduleId, occurrence });
    return { id: started.workOrderId, created: started.created ?? false, url: typeof started.href === "string" ? started.href : ROUNDS_URL };
  },
  mark_round_not_done: async ({ scheduleId, occurrence, reason }) => {
    const result = await rounds({ action: "mark_not_done", scheduleId, occurrence, reason });
    return { scheduleId, occurrence, outcome: result.outcome ?? null, url: ROUNDS_URL };
  },
  delete_round: async ({ scheduleId }) => rounds({ action: "delete", id: scheduleId }),
};
