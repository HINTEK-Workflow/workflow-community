import type { TaskNotification } from "./task-notifications";

/**
 * "Ingen har tagit jobbet" (Grupper, 2026-12-04): a group's job whose start has come and that none of its members has taken
 * yet. The reminder goes to the group's Gruppansvarig – or to the admins when the group has none – who can hand it out within the
 * group. It is a current reminder (computed when read), never stored, and it is gone as soon as someone takes the job. Pure.
 */
export const UNTAKEN_PREFIX = "GROUP_UNTAKEN:";

const KINDS = new Set(["WORK_ORDER", "RISK_ASSESSMENT", "FORM"]);

export function untakenGroupNotifications(rows: readonly { id: string; title: string; kind: string; plannedStartDate: string; dueDate: string; assignedToName: string }[], today: string): TaskNotification[] {
  return rows.flatMap((row): TaskNotification[] => {
    if (!KINDS.has(row.kind) || !row.plannedStartDate || row.plannedStartDate > today) return [];
    const group = row.assignedToName.replace(/[\r\n*[\]()]+/g, " ").trim().slice(0, 80);
    const late = /^\d{4}-\d{2}-\d{2}$/.test(row.dueDate) && row.dueDate < today;
    return [{
      id: `${UNTAKEN_PREFIX}${row.id}`, title: row.title, kind: row.kind as TaskNotification["kind"], label: "Ingen har tagit uppgiften",
      detail: `Ingen i ${group ? `gruppen ${group}` : "gruppen"} har tagit uppgiften än. Dela ut den eller påminn gruppen.`,
      href: `/?view=workflow_task&taskId=${encodeURIComponent(row.id)}&taskType=${encodeURIComponent(row.kind)}`,
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(row.dueDate) ? row.dueDate : "", deadline: late ? "OVERDUE" : null, needsAction: true,
    }];
  });
}
