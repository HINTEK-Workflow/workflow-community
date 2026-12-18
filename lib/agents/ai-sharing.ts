import type { AliasKind, AliasMap } from "@/lib/ai/alias";
import { ASSISTANT_READ_TOOLS, assistantToolNames } from "@/lib/ai/assistant-tools";
import { sharesWork, type AiSharingPolicy } from "@/lib/ai/sharing-policy";
import { TOOL_CATALOG, type ToolName } from "@/lib/tools/catalog";
import { agentToolAllowed } from "./tool-policy";

/**
 * Agenterna och delningsvalen (säkerhetsgranskningen 2026-11-24, G-01 och G-07): an agent sends Workflow AI only what the
 * company's choices under Workflow AI let the chat send – the same tools, the same sources and the same placeholders for names –
 * and a change the model asks for in a real run is never made by itself: it becomes a proposal that waits until the mission's
 * owner approves it (Godkänn) or turns it down (lib/agent-runs/start-from-schedule.ts). Provkör only describes. Pure: the run,
 * Kontrollera and the tests read the same rules.
 */

/** Whether the company's choices let an agent use the tool: the chat's rule for its own tools, else the choice for its kind. */
export function agentToolShared(policy: AiSharingPolicy, name: ToolName) {
  if ((ASSISTANT_READ_TOOLS as readonly string[]).includes(name)) return (assistantToolNames(policy) as string[]).includes(name);
  const scope = (TOOL_CATALOG[name] as { apiScope: string }).apiScope;
  if (scope.startsWith("customers:")) return policy.shareCustomers && sharesWork(policy);
  return sharesWork(policy);
}
export const agentToolsFor = (policy: AiSharingPolicy, tools: readonly ToolName[]) => tools.filter((name) => agentToolAllowed(name).ok && agentToolShared(policy, name));

type Row = Record<string, unknown>;
/**
 * What the rules fetched, as the company shares it: customers only with Kunder on (else their names leave the work orders too –
 * and the event's own record, lib/agent-runs/event-record.ts), and an injury's free text never – the recorded fields (severity,
 * personal injury, reportable) still rank the rows.
 */
export function shareableMaterial(policy: AiSharingPolicy, material: Row): Row {
  if (!sharesWork(policy)) return {};
  const out: Row = { ...material };
  if (!policy.shareCustomers) {
    delete out.kunder;
    if (Array.isArray(out.arbetsordrar)) out.arbetsordrar = (out.arbetsordrar as Row[]).map((row) => ({ ...row, kund: null }));
    if (out.händelse && typeof out.händelse === "object" && !Array.isArray(out.händelse) && "kund" in out.händelse) out.händelse = { ...(out.händelse as Row), kund: null };
  }
  if (Array.isArray(out.avvikelser)) out.avvikelser = (out.avvikelser as Row[]).map((row) => (row.personskada ? { ...row, beskrivning: "", orsak: "", åtgärd: "" } : row));
  return out;
}

/** The material's own fields that always name someone or something (the rules' Swedish keys). */
const MATERIAL_FIELD: Record<string, AliasKind> = { ansvarig: "Person", kund: "Kund", person: "Person", projekt: "Projekt" };
const MATERIAL_NAME: Record<string, AliasKind> = { kunder: "Kund", projekt: "Projekt" };
function walk(alias: AliasMap, value: unknown, parent: string, key: string): unknown {
  if (Array.isArray(value)) return value.map((item) => walk(alias, item, key || parent, ""));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Row).map(([field, item]) => [field, walk(alias, item, key || parent, field)]));
  if (typeof value !== "string" || !value.trim()) return value;
  const kind = key === "namn" ? MATERIAL_NAME[parent] : MATERIAL_FIELD[key];
  return kind ? alias.add(kind, value) : alias.text(value);
}
/**
 * The material with names as placeholders: a first pass registers them – from everything the rules fetched, also what is not
 * shared, so a customer's name inside a description becomes a placeholder too – and the second replaces them.
 */
export function aliasMaterial(alias: AliasMap, material: unknown, registerFrom: unknown = material) {
  walk(alias, registerFrom, "", "");
  return walk(alias, material, "", "");
}

/** The most characters of material a scheduled run sends (the same cut as before the run moved to the engine). */
export const MATERIAL_MAX_CHARS = 60_000;

/**
 * The material a scheduled run sends as data (lib/agent-runs/start-from-schedule.ts): what the company shares of what the rules
 * fetched, with names as placeholders. More than MATERIAL_MAX_CHARS characters of it is sent as its first part, as text.
 */
export function scheduledMaterial(policy: AiSharingPolicy, alias: AliasMap, material: unknown): unknown {
  const shared = material && typeof material === "object" && !Array.isArray(material) ? shareableMaterial(policy, material as Row) : material;
  const aliased = aliasMaterial(alias, shared, material);
  const text = JSON.stringify(aliased) ?? "";
  return text.length > MATERIAL_MAX_CHARS ? text.slice(0, MATERIAL_MAX_CHARS) : aliased;
}
