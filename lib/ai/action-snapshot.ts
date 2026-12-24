import * as maintenanceRoute from "@/app/api/maintenance/route";
import * as timeRoute from "@/app/api/workflow-time/route";
import { callRoute } from "@/lib/tools/call-route";
import { readWholeTask, runTool } from "@/lib/tools/registry";

type Row = Record<string, unknown>;

/**
 * The fields a change will set, as they are now (#62 Godkänn-kortet and Ångra): read with the person's own rights through the ordinary
 * tools, so the card can show "före → efter" and Ångra can put them back. Null: nothing to compare for this tool.
 */
export async function snapshotBefore(name: string, input: Row): Promise<Row | null> {
  const keys = Object.keys(input).filter((key) => !/Id$/.test(key) || key === "assignedToUserId" || key === "workOrderId" || key === "responsibleUserId");
  const pickOf = (row: Row) => Object.fromEntries(keys.filter((key) => key in row).map((key) => [key, row[key] ?? null]));
  if (name === "update_task" && typeof input.taskId === "string") return pickOf(await readWholeTask(String(input.taskId)));
  if (name === "update_project" && typeof input.projectId === "string") return pickOf(await runTool("get_project", { projectId: input.projectId }) as Row);
  if (name === "update_customer" && typeof input.customerId === "string") return pickOf(await runTool("get_customer", { customerId: input.customerId }) as Row);
  if (name === "update_maintenance_plan" && typeof input.planId === "string") {
    // The plan as its own page reads it (the same read as the tool's save). The interval is two fields read as one ("var 3:e månad"),
    // so both are kept when either changes: the card then says "Var 3:e månad → Var 6:e månad", never "Intervall: 6".
    const plan = (await callRoute(maintenanceRoute.GET, "GET", `/api/maintenance?part=plan_form&id=${encodeURIComponent(input.planId)}`)).plan as Row | null | undefined;
    if (!plan?.id) return null;
    return { ...pickOf(plan), ...("every" in input || "unit" in input ? { every: plan.every ?? null, unit: plan.unit ?? null } : {}) };
  }
  if ((name === "correct_time_entry" || name === "delete_time_entry") && typeof input.timeEntryId === "string") {
    // The person's own entry as the tool itself finds it: its times as they are now, and the job it is on – so the card says which
    // time is changed (2026-12-23: a correction was proposed on another job's entry, and the card did not show it).
    const own = await callRoute(timeRoute.GET, "GET", "/api/workflow-time");
    for (const task of Array.isArray(own.tasks) ? own.tasks as Row[] : []) {
      const entry = (Array.isArray(task.timeEntries) ? task.timeEntries as Row[] : []).find((item) => item.id === input.timeEntryId && item.userId === own.currentUserId);
      if (entry) return { startedAt: entry.startedAt ?? null, endedAt: entry.endedAt ?? null, job: task.title ?? null };
    }
  }
  return null;
}
