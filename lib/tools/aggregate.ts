/**
 * Räkneverktygen (#62 etapp 4, 2026-12-09, alternativ A): the counting and grouping behind count_work and count_time. The
 * rows come from the app's own routes in the person's session (lib/tools/registry-aggregate.ts), so nothing here decides what the
 * person may see; this only counts what the route already gave. Pure, so the tests and the registry read the same rules.
 *
 * The group rows name their key by the field the AI's placeholders know (customerName, responsibleName, projectName, placeName,
 * userName), so a name becomes "[Kund 1]" before anything reaches the AI provider. An empty name is "" (no customer, nobody).
 */

/** How many groups an answer lists; the rest are summed in `rest`. */
export const GROUPS_MAX = 20;
/** The most work rows a count reads through the list route (48 a page). */
export const COUNT_ROWS_MAX = 2_000;

const pad = (value: number) => String(value).padStart(2, "0");

/** The ISO week of a day (ÅÅÅÅ-MM-DD) as "2026-v49" – Swedish weeks are ISO weeks. Not a day: "". */
export function isoWeekKey(day: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(day)) return "";
  const date = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "";
  const weekday = (date.getUTCDay() + 6) % 7; // 0 = Monday
  const thursday = new Date(date.getTime() + (3 - weekday) * 86_400_000);
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const week = 1 + Math.floor((thursday.getTime() - yearStart) / (7 * 86_400_000));
  return `${thursday.getUTCFullYear()}-v${pad(week)}`;
}
/** The month of a day as "2026-12". Not a day: "". */
export const monthKey = (day: string) => (/^\d{4}-\d{2}/.test(day) ? day.slice(0, 7) : "");

// ---------- count_work ----------
export const WORK_GROUPS = ["status", "customer", "responsible", "project", "kind", "place", "priority", "due_week", "due_month"] as const;
export type WorkGroup = (typeof WORK_GROUPS)[number];

/** A row of the work list (/api/work-items) as the count reads it. */
export type WorkRow = {
  id?: string; kind?: string; status?: string; dueDate?: string | null; customerName?: string | null; responsibleName?: string | null;
  projectId?: string | null; projectName?: string | null; placeName?: string | null; maintenance?: { priority?: string | null } | null;
};

export const STATUS_LABEL: Record<string, string> = { PLANNED: "Planerad", IN_PROGRESS: "Pågår", PAUSED: "Pausad", NEEDS_ACTION: "Behöver åtgärdas", COMPLETED: "Färdigställd", CANCELLED: "Utgått" };
export const KIND_LABEL: Record<string, string> = { WORK_ORDER: "Arbetsorder", FORM: "Protokoll", RISK_ASSESSMENT: "Riskbedömning", KFID: "Kontroll" };
const PRIORITY_LABEL: Record<string, string> = { URGENT: "Akut", HIGH: "Hög", NORMAL: "Normal", LOW: "Låg", PLANNED: "Planerad" };
const isOpen = (status: string | undefined) => status !== "COMPLETED" && status !== "CANCELLED";

/** Whether an open row is förfallen: a Klart senast before today (the same rule as the lists' Förfallna). */
export const isLateRow = (row: WorkRow, today: string) => isOpen(row.status) && Boolean(row.dueDate) && String(row.dueDate) < today;

/** The group's own fields for a row: the key and, where it helps, a Swedish label. */
function workGroupOf(row: WorkRow, by: WorkGroup): Record<string, string> {
  const due = String(row.dueDate ?? "");
  switch (by) {
    case "status": return { status: row.status ?? "", label: STATUS_LABEL[row.status ?? ""] ?? row.status ?? "" };
    case "customer": return { customerName: row.customerName ?? "" };
    case "responsible": return { responsibleName: row.responsibleName ?? "" };
    case "project": return { projectId: row.projectId ?? "", projectName: row.projectName ?? "" };
    case "kind": return { kind: row.kind ?? "", label: KIND_LABEL[row.kind ?? ""] ?? row.kind ?? "" };
    case "place": return { placeName: row.placeName ?? "" };
    case "priority": { const priority = row.maintenance?.priority ?? ""; return { priority, label: PRIORITY_LABEL[priority] ?? (priority || "Ingen") }; }
    case "due_week": return { week: isoWeekKey(due) };
    case "due_month": return { month: monthKey(due) };
  }
}

type Group = Record<string, string | number>;
/** Groups sorted by size (then key, so the answer is the same every time), the first GROUPS_MAX listed and the rest summed. */
function topGroups(groups: Map<string, Group>, sortKey: string, max = GROUPS_MAX, byKey = false) {
  const sorted = [...groups.entries()].sort(([a, left], [b, right]) => byKey ? a.localeCompare(b) : Number(right[sortKey]) - Number(left[sortKey]) || a.localeCompare(b, "sv")).map(([, group]) => group);
  const shown = sorted.slice(0, max);
  const hidden = sorted.slice(max);
  return { groups: shown, ...(hidden.length ? { rest: { groups: hidden.length, [sortKey]: Math.round(hidden.reduce((sum, group) => sum + Number(group[sortKey]), 0) * 100) / 100 } } : {}) };
}

/**
 * The work rows counted and grouped: how many, how many are förfallna, and per group (largest first, weeks and months in order).
 * `dueFrom`/`dueTo` keep only rows whose Klart senast is in the period (a row without one is left out then).
 */
export function summarizeWork(rows: readonly WorkRow[], options: { groupBy: WorkGroup; today: string; dueFrom?: string; dueTo?: string }) {
  const inPeriod = (row: WorkRow) => {
    if (!options.dueFrom && !options.dueTo) return true;
    const due = String(row.dueDate ?? "");
    return Boolean(due) && (!options.dueFrom || due >= options.dueFrom) && (!options.dueTo || due <= options.dueTo);
  };
  const counted = rows.filter(inPeriod);
  const groups = new Map<string, Group>();
  for (const row of counted) {
    const fields = workGroupOf(row, options.groupBy);
    const key = JSON.stringify(fields);
    const group = groups.get(key) ?? { ...fields, count: 0, late: 0 };
    group.count = Number(group.count) + 1;
    if (isLateRow(row, options.today)) group.late = Number(group.late) + 1;
    groups.set(key, group);
  }
  const byTime = options.groupBy === "due_week" || options.groupBy === "due_month";
  return { total: counted.length, late: counted.filter((row) => isLateRow(row, options.today)).length, groupBy: options.groupBy, ...topGroups(groups, "count", GROUPS_MAX, byTime) };
}

// ---------- count_time ----------
export const TIME_GROUPS = ["person", "project", "work_order", "time_type", "day", "week", "month"] as const;
export type TimeGroup = (typeof TIME_GROUPS)[number];

/** A finished time entry as the count reads it; `ownerTitle` is the work order's or the project's name. */
export type TimeRow = {
  userId: string; userName?: string; startedAt: string; day: string; durationSec: number; running?: boolean;
  ownerId: string; ownerTitle?: string; ownerKind?: string; projectId?: string | null; projectName?: string | null; timeTypeId?: string | null; timeTypeName?: string;
};

function timeGroupOf(row: TimeRow, by: TimeGroup): Record<string, string> {
  switch (by) {
    case "person": return { userName: row.userName ?? "" };
    case "project": return { projectId: row.projectId ?? "", projectName: row.projectName ?? "" };
    case "work_order": return row.ownerKind === "PROJECT" ? { taskId: "", projectName: row.ownerTitle ?? "", title: "Projekttid" } : { taskId: row.ownerId, title: row.ownerTitle ?? "" };
    case "time_type": return { timeType: row.timeTypeName ?? "" };
    case "day": return { day: row.day };
    case "week": return { week: isoWeekKey(row.day) };
    case "month": return { month: monthKey(row.day) };
  }
}

const hoursOf = (seconds: number) => Math.round((seconds / 3600) * 100) / 100;
/** "7 h 30 min" – the chat's way to write a time. */
export function durationText(seconds: number) {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? (rest ? `${hours} h ${rest} min` : `${hours} h`) : `${rest} min`;
}

/** Time entries in the period summed and grouped: hours per group, largest first (days, weeks and months in order). Running timers are counted apart. */
export function summarizeTime(rows: readonly TimeRow[], options: { groupBy: TimeGroup; from: string; to: string }) {
  const inPeriod = rows.filter((row) => row.day >= options.from && row.day <= options.to);
  const running = inPeriod.filter((row) => row.running).length;
  const finished = inPeriod.filter((row) => !row.running);
  const groups = new Map<string, Group>();
  for (const row of finished) {
    const fields = timeGroupOf(row, options.groupBy);
    const key = JSON.stringify(fields);
    const group = groups.get(key) ?? { ...fields, seconds: 0, entries: 0 };
    group.seconds = Number(group.seconds) + Math.max(0, row.durationSec);
    group.entries = Number(group.entries) + 1;
    groups.set(key, group);
  }
  for (const group of groups.values()) { group.hours = hoursOf(Number(group.seconds)); group.time = durationText(Number(group.seconds)); delete group.seconds; }
  const totalSeconds = finished.reduce((sum, row) => sum + Math.max(0, row.durationSec), 0);
  const byTime = options.groupBy === "day" || options.groupBy === "week" || options.groupBy === "month";
  return { from: options.from, to: options.to, totalHours: hoursOf(totalSeconds), total: durationText(totalSeconds), entries: finished.length, running, groupBy: options.groupBy, ...topGroups(groups, "hours", GROUPS_MAX, byTime) };
}

/** A period's default: the last 30 days up to today. A period with the end before the start is refused by the caller. */
export function defaultPeriod(today: string, from?: string, to?: string, days = 30) {
  const end = to ?? today;
  const start = from ?? new Date(Date.parse(`${end}T00:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  return { from: start, to: end };
}
