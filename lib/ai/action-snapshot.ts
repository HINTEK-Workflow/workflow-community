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
  return null;
}
