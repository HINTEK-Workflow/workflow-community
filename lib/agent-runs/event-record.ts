// The event's own record in an event run (agenten steg 6, 2026-12-13; lib/agent-runs/start-from-event.ts). Pure: which events the
// owner may be told about at all, which read tool fetches the record – as the owner, so the route decides the right and the record –
// and what of the tool's answer becomes `händelse` in the run's data. The fields carry the rules' own Swedish keys
// (lib/agents/runners.ts), so the names in them become placeholders and the company's choices cut them exactly like the rest of
// the material (lib/agents/ai-sharing.ts). Never a price, a material row or a link.
import { EVENT_NEEDS, type AgentEventKey } from "@/lib/agents/model";
import type { ToolName } from "@/lib/tools/catalog";

type Row = Record<string, unknown>;

/** The event of a run, as the queue saved it (lib/agents/events.ts) or as Provkör's example. */
export type RunEvent = { key: string; recordId: string; title: string };

export const EVENT_OWNER_TEXT = "Du har inte längre rätt att läsa det händelsen gäller.";
export const EVENT_UPKEEP_OFF_TEXT = "Underhåll är avstängt för företaget.";
export const EVENT_RECORD_GONE_TEXT = "Det händelsen gäller finns inte längre, eller så får du inte läsa det.";

/** What the owner is and may do right now, as the run's own context says it. */
export type EventOwner = { admin: boolean; can: (right: string) => boolean; moduleOn: (module: string) => boolean };
/**
 * Why nothing is read for the event: `owner` – the role, right or part of Workflow the event's record needs is not the owner's any
 * more (lib/agents/model.ts EVENT_NEEDS; the mission pauses with the reason) – or `module` – a machine alarm with Underhåll off
 * (passes by itself, as in the template Maskinlarm → notis). Null: the record may be asked for, and the route decides the rest.
 */
export function eventRefusal(owner: EventOwner, key: string): { stop: "owner" | "module"; reason: string } | null {
  const needs = EVENT_NEEDS[key as AgentEventKey];
  const lacks = Boolean(needs) && ((needs!.admin && !owner.admin) || (needs!.modules ?? []).some((module) => !owner.moduleOn(module)) || (needs!.rights ?? []).some((right) => !owner.admin && !owner.can(right)));
  if (lacks) return { stop: "owner", reason: EVENT_OWNER_TEXT };
  if (key === "machine_alarm" && !owner.moduleOn("upkeep")) return { stop: "module", reason: EVENT_UPKEEP_OFF_TEXT };
  return null;
}

const WORK_ORDER_EVENTS = new Set<string>(["work_order_created", "work_order_completed", "work_order_overdue"]);
/** The owner's own read tool for the event's record; null for an event whose record has none (its words stand, as before steg 6). */
export function eventReadTool(event: RunEvent): { tool: ToolName; input: Row } | null {
  if (WORK_ORDER_EVENTS.has(event.key)) return { tool: "get_task", input: { taskId: event.recordId } };
  // Maskinanalys: the tool is the company's choice shareMachines as well (lib/ai/assistant-tools.ts), which the entrance asks for.
  if (event.key === "machine_alarm") return { tool: "list_machine_alarms", input: {} };
  return null;
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
const nameOf = (value: unknown) => text((value as { name?: unknown } | null)?.name, 160) || null;
const rows = (value: unknown) => (Array.isArray(value) ? (value as Row[]).filter((row) => row && typeof row === "object") : []);
/** How many of the machine's other events go along with an alarm. */
const ALARM_HISTORY_MAX = 20;

/** A work order as get_task answered: the fields the rules' own rows have, with start; never its rows of material or its prices. */
function workOrderFields(task: Row): Row {
  return { rubrik: text(task.title, 200), beskrivning: text(task.description, 600), status: text(task.status, 40) || null, start: text(task.plannedStartDate, 10) || null, klartSenast: text(task.dueDate, 10) || null,
    ansvarig: text(task.assignedToName, 160) || null, kund: nameOf(task.customer), projekt: nameOf(task.project) };
}

const alarmRow = (row: Row): Row => ({ kod: text(row.code, 60), text: text(row.text, 300), nivå: text(row.severity, 40), läge: text(row.state, 40) || null, tid: text(row.occurredAt, 30) });
/**
 * A machine alarm out of list_machine_alarms' answer, with the same machine's other latest events. An alarm that is not among the
 * latest the tool shows (a burst of alarms, or Provkör's older example) keeps the event's own words: the route has just let the
 * owner read every alarm of the company.
 */
function alarmFields(answer: Row, event: RunEvent): Row {
  const seen = new Set<string>();
  const all = [...rows(answer.recent), ...rows(answer.raised)].filter((row) => { const id = String(row.id ?? ""); if (!id || seen.has(id)) return false; seen.add(id); return true; });
  const alarm = all.find((row) => row.id === event.recordId);
  if (!alarm) return { rubrik: text(event.title, 200) };
  const same = all.filter((row) => row !== alarm && (alarm.partId ? row.partId === alarm.partId : row.sourceName === alarm.sourceName)).slice(0, ALARM_HISTORY_MAX);
  return { rubrik: text(alarm.text, 200) || text(alarm.code, 60), ...alarmRow(alarm), källa: text(alarm.sourceName, 160) || null, del: text(alarm.partPath, 300) || null, senaste: same.map(alarmRow) };
}

/**
 * `händelse` in the run's data: the kind, the record's id and its fields as the owner's read tool answered. Null: the record is not
 * there for the owner – then nothing of the event is told, its title neither.
 */
export function eventRecord(event: RunEvent, answer: unknown): Row | null {
  const base = { slag: event.key, id: event.recordId };
  const read = eventReadTool(event);
  // A new customer's name is a customer's name: under the key that makes it a placeholder and follows the company's choice Kunder.
  if (!read) return event.key === "customer_created" ? { ...base, kund: text(event.title, 200) } : { ...base, rubrik: text(event.title, 200) };
  if (!answer || typeof answer !== "object" || Array.isArray(answer)) return null;
  if (read.tool === "list_machine_alarms") return { ...base, ...alarmFields(answer as Row, event) };
  const task = answer as Row;
  return task.id === event.recordId && task.kind === "WORK_ORDER" ? { ...base, ...workOrderFields(task) } : null;
}
