// Tillåt alltid, Fråga, Blockera (HINTEGO ai som agent, steg 3, 2026-12-13; docs/agent-design.md avsnitt 7). Pure: the ONE list of
// what a person may put on Tillåt alltid, the person's setting as it is read, and the rule that decides whether a proposal may be
// carried out without Godkänn. Everything else in the code asks here; nothing else holds a list of its own.
//
// "Sort" is the proposal's kind for the proposal tools of their own (a work order, a time entry …), and the tool's name for
// propose_action and for the steps of a card. Tillåt alltid is only for what Ångra takes back (UNDOABLE_TOOLS in
// lib/agents/tool-policy.ts, and the proposal kinds below). Never: anything that removes something, an agent mission, a change of
// the memory, a notice to a colleague, hazards for a risk assessment, and anything Ångra cannot take back – they are simply not in
// the list, so a new kind or tool asks until someone puts it here.
import { agentToolAllowed, isUndoableTool, toolTitle, WRITE_TOOLS } from "@/lib/agents/tool-policy";
import { isToolName, TOOL_CATALOG } from "@/lib/tools/catalog";

export const RUN_CHOICES = ["always", "ask", "block"] as const;
export type RunChoice = (typeof RUN_CHOICES)[number];
export const RUN_CHOICE_LABEL: Record<RunChoice, string> = { always: "Tillåt alltid", ask: "Fråga", block: "Blockera" };
/** What applies when the person has chosen nothing. */
export const DEFAULT_RUN_CHOICE: RunChoice = "ask";

/** The proposal kinds that may stand on Tillåt alltid: each has an Ångra of its own (lib/api-handlers/ai-proposals.ts, undoProposal). */
export const ALWAYS_KINDS = ["WORK_ORDER", "WORK_ORDER_FILL", "TIME_ENTRY", "PROJECT_PLANNING", "QUOTE", "POST_DRAFT", "PLACE_NAMEPLATE"] as const;
/** The proposal kinds that always ask (or are blocked), with the reason the person reads. */
export const ASK_ONLY_KINDS: Readonly<Record<string, string>> = {
  RISK_HAZARDS: "Rör säkerheten i arbetet och frågar därför alltid.",
  AGENT_MISSION: "En agent arbetar sedan på egen hand och frågar därför alltid.",
  // Steg 5 (2026-12-13): what is remembered goes with every later question, and a notice reaches another person.
  MEMORY: "Det som sparas i minnet följer med i senare frågor och frågar därför alltid.",
  NOTICE: "Går till en annan person i ditt namn och frågar därför alltid.",
};
/** The kinds that are carried by their tools instead: one change with a tool of the catalog, and a card with several. */
const TOOL_KINDS = new Set(["ACTION", "CARD"]);

const KIND_LABEL: Record<string, string> = {
  WORK_ORDER: "Ny arbetsorder", WORK_ORDER_FILL: "Fylla i en arbetsorder", TIME_ENTRY: "Tidpost", PROJECT_PLANNING: "Planering", QUOTE: "Offertutkast",
  POST_DRAFT: "Utkast till inlägg", PLACE_NAMEPLATE: "Märkskylt till objektet", RISK_HAZARDS: "Faror och skyddsåtgärder", AGENT_MISSION: "Ny agent",
  MEMORY: "Rad i minnet", NOTICE: "Notis till en kollega",
};

/**
 * Tools Ångra takes back that still always ask (säkerhetsgranskningen 2026-11-24, F-03): a customer's details (e-post, telefon,
 * adress) – a text the model read could ask for them to be changed.
 */
const ALWAYS_WAITS: ReadonlySet<string> = new Set(["update_customer"]);
const WAITS_REASON = "Kundens uppgifter ändras aldrig utan att du har sett dem och frågar därför alltid.";
const REMOVES_REASON = "Tar bort något och frågar därför alltid.";
const NO_UNDO_REASON = "Går inte att ångra automatiskt och frågar därför alltid.";

export const kindMayBeAlways = (kind: string) => (ALWAYS_KINDS as readonly string[]).includes(kind);

/** Whether the tool may stand on Tillåt alltid: Ångra takes it back, it removes nothing, and an agent may use it at all. */
export function toolMayBeAlways(tool: string): boolean {
  if (!isToolName(tool) || !isUndoableTool(tool) || ALWAYS_WAITS.has(tool)) return false;
  const effect = TOOL_CATALOG[tool].effect;
  return effect !== "delete" && effect !== "read" && agentToolAllowed(tool).ok;
}

/** Why a tool can never stand on Tillåt alltid, in the person's words; null when it can. */
export function toolAskReason(tool: string): string | null {
  if (toolMayBeAlways(tool)) return null;
  if (isToolName(tool) && TOOL_CATALOG[tool].effect === "delete") return REMOVES_REASON;
  return ALWAYS_WAITS.has(tool) ? WAITS_REASON : NO_UNDO_REASON;
}

/** One row of the setting: a proposal kind or a tool, what it is called, and whether Tillåt alltid can be chosen for it. */
export type RunPermissionRow = { type: "kind" | "tool"; key: string; label: string; always: boolean; reason: string | null };

/** Every row a person can set, in a fixed order: the proposal kinds first, then the catalog's writing tools an agent may use. */
export function runPermissionRows(): RunPermissionRow[] {
  return [
    ...[...ALWAYS_KINDS, ...Object.keys(ASK_ONLY_KINDS)].map((key) => ({ type: "kind" as const, key, label: KIND_LABEL[key] ?? key, always: kindMayBeAlways(key), reason: ASK_ONLY_KINDS[key] ?? null })),
    ...WRITE_TOOLS.map((key) => ({ type: "tool" as const, key: key as string, label: toolTitle(key), always: toolMayBeAlways(key), reason: toolAskReason(key) })),
  ];
}
export const runPermissionRow = (type: "kind" | "tool", key: string) => runPermissionRows().find((row) => row.type === type && row.key === key) ?? null;

/** The person's setting: one value per kind and per tool. A value that is missing is Fråga. */
export type RunPermissions = { kinds: Record<string, RunChoice>; tools: Record<string, RunChoice> };
export const noRunPermissions = (): RunPermissions => ({ kinds: {}, tools: {} });

const isChoice = (value: unknown): value is RunChoice => (RUN_CHOICES as readonly unknown[]).includes(value);

/**
 * The setting as it applies, whatever is saved: only known kinds and tools, only the three values – and "always" on something that
 * is not in the list reads as Fråga. So nothing outside the list can be Tillåt alltid, not even when the saved row says so.
 */
export function readRunPermissions(saved: unknown): RunPermissions {
  const row = saved && typeof saved === "object" && !Array.isArray(saved) ? saved as Record<string, unknown> : {};
  const part = (value: unknown, type: "kind" | "tool") => {
    const out: Record<string, RunChoice> = {};
    if (!value || typeof value !== "object" || Array.isArray(value)) return out;
    const known = new Map(runPermissionRows().filter((item) => item.type === type).map((item) => [item.key, item]));
    for (const [key, choice] of Object.entries(value as Record<string, unknown>)) {
      const item = known.get(key);
      if (!item || !isChoice(choice) || choice === DEFAULT_RUN_CHOICE) continue;
      if (choice === "always" && !item.always) continue;
      out[key] = choice;
    }
    return out;
  };
  return { kinds: part(row.kinds, "kind"), tools: part(row.tools, "tool") };
}

/** The setting with one value changed; null when the row does not exist or Tillåt alltid cannot be chosen for it. */
export function withRunChoice(permissions: RunPermissions, change: { type: "kind" | "tool"; key: string; choice: RunChoice }): RunPermissions | null {
  const row = runPermissionRow(change.type, change.key);
  if (!row || (change.choice === "always" && !row.always)) return null;
  const part = change.type === "kind" ? "kinds" : "tools";
  const next = { ...permissions[part] };
  if (change.choice === DEFAULT_RUN_CHOICE) delete next[change.key]; else next[change.key] = change.choice;
  return readRunPermissions({ ...permissions, [part]: next });
}

export const kindChoice = (permissions: RunPermissions, kind: string): RunChoice => readRunPermissions(permissions).kinds[kind] ?? DEFAULT_RUN_CHOICE;
export const toolChoice = (permissions: RunPermissions, tool: string): RunChoice => readRunPermissions(permissions).tools[tool] ?? DEFAULT_RUN_CHOICE;

type Row = Record<string, unknown>;
/** What a proposal is judged by: its kind, or – for one change and for a card – the tool of every step. Null: nothing known. */
export function proposalTools(kind: string, payload: unknown): string[] | null {
  if (!TOOL_KINDS.has(kind)) return null;
  const data = payload && typeof payload === "object" ? payload as Row : {};
  if (kind === "ACTION") return typeof data.tool === "string" ? [data.tool] : [];
  return Array.isArray(data.steps) ? (data.steps as Row[]).map((step) => (typeof step?.tool === "string" ? step.tool : "")) : [];
}

/**
 * The person's choice for a proposal. A card is blocked when any of its steps is, and Tillåt alltid only when EVERY step is – and
 * only for what is in the list.
 */
export function proposalChoice(permissions: RunPermissions, kind: string, payload: unknown): RunChoice {
  const tools = proposalTools(kind, payload);
  if (!tools) {
    const choice = kindChoice(permissions, kind);
    return choice === "always" && !kindMayBeAlways(kind) ? DEFAULT_RUN_CHOICE : choice;
  }
  if (!tools.length) return DEFAULT_RUN_CHOICE;
  if (tools.some((tool) => toolChoice(permissions, tool) === "block")) return "block";
  // A photo needs the person's choice in the browser, even for an otherwise reversible card.
  if (kind === "CARD" && payload && typeof payload === "object" && "photo" in payload && payload.photo) return DEFAULT_RUN_CHOICE;
  return tools.every((tool) => toolMayBeAlways(tool) && toolChoice(permissions, tool) === "always") ? "always" : DEFAULT_RUN_CHOICE;
}

/** Whether the proposal is in the list at all: its kind, or every one of its tools. */
export function proposalInAlwaysList(kind: string, payload: unknown): boolean {
  const tools = proposalTools(kind, payload);
  return tools ? tools.length > 0 && tools.every(toolMayBeAlways) : kindMayBeAlways(kind);
}

/** How many changes a proposal makes, for the run's limit: a card's steps, the rows of a planning, otherwise one. */
export function proposalChanges(kind: string, payload: unknown): number {
  const data = payload && typeof payload === "object" ? payload as Row : {};
  if (kind === "CARD") return Math.max(1, Array.isArray(data.steps) ? data.steps.length : 1);
  if (kind === "PROJECT_PLANNING") return Math.max(1, Array.isArray(data.activities) ? data.activities.length : 1);
  return 1;
}

export type AlwaysRefusal = "trigger" | "company" | "choice" | "list" | "limit";

/**
 * The narrow way's rule (docs/agent-design.md avsnitt 7, villkor 2–6; villkor 1 – whose proposal and whose run – is the server's,
 * lib/agent-runs/always.ts). Every fact is read anew by the caller at the moment the proposal would be carried out.
 */
export function mayApplyAlways(facts: {
  /** How the run was started; only the person's own message may carry anything out. */
  trigger: string;
  /** The company's ceiling: the ability `allowAlways`. */
  companyAllows: boolean;
  permissions: RunPermissions;
  kind: string;
  payload: unknown;
  /** Changes already made under Tillåt alltid in the run, and the run's limit. */
  changesSoFar: number;
  limit: number;
}): { ok: true } | { ok: false; why: AlwaysRefusal } {
  if (facts.trigger !== "message") return { ok: false, why: "trigger" };
  if (!facts.companyAllows) return { ok: false, why: "company" };
  if (!proposalInAlwaysList(facts.kind, facts.payload)) return { ok: false, why: "list" };
  if (proposalChoice(facts.permissions, facts.kind, facts.payload) !== "always") return { ok: false, why: "choice" };
  if (facts.changesSoFar + proposalChanges(facts.kind, facts.payload) > facts.limit) return { ok: false, why: "limit" };
  return { ok: true };
}
