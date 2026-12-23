// A mission's contract with its owner, as the run's tool runner asks it (agenten steg 4, 2026-12-13; lib/agent-runs/tools.ts `own`).
// The model gets only the read tools the owner may use and the write tools the mission names, as far as the company's choices
// under the AI allow them (lib/agents/ai-sharing.ts). A read runs as the owner and its answer goes back as the model may read it
// (names as placeholders, no purchase prices, only shared kinds). A write is NEVER run: in Provkör it is described, in a real run
// it is handed to `lay`, which saves it as a proposal for the owner's Godkänn (lib/agent-runs/start-from-schedule.ts). Pure: no
// database and no provider – the entrance gives what reads and saves, and the tests give their own.
import type { AliasMap } from "@/lib/ai/alias";
import { ASSISTANT_READ_TOOLS, toolAnswerForModel, toolArgumentsFrom, TOOL_OUTPUT_MAX_CHARS } from "@/lib/ai/assistant-tools";
import { isPlanTool, planWordingProblem } from "@/lib/ai/chat-card";
import type { AiSharingPolicy } from "@/lib/ai/sharing-policy";
import { agentToolsFor } from "@/lib/agents/ai-sharing";
import { toolTitle } from "@/lib/agents/tool-policy";
import { TOOL_CATALOG, type ToolName } from "@/lib/tools/catalog";
import { actionLines, type ActionLine } from "@/lib/tools/field-labels";

type Row = Record<string, unknown>;

/** A change the model asked for: described (Provkör) or laid as a proposal that waits for the owner (a real run); never made here. */
export type ScheduledChange = { tool: ToolName; title: string; lines: string[]; removes: boolean; proposalId: string | null };
/** What `lay` saves: the same shape as the chat's propose_action (kind ACTION), with the step's key. */
export type ChangeToLay = { tool: ToolName; input: Row; title: string; lines: ActionLine[]; removes: boolean; stepKey: string };

export const NO_PERSON_TEXT = "Ingen följer en schemalagd körning, så det finns ingen att fråga. Skriv i texten vad som behöver avgöras, så gör uppdragets ägare det.";
export const NOT_IN_MISSION_TEXT = "Uppdraget använder inte det verktyget.";
export const PREVIEW_NOTE = "Provkörning: inget ändrades.";
export const WAITING_NOTE = "Ändringen väntar på att uppdragets ägare godkänner den. Inget är ändrat ännu.";
export const BLOCKED_NOTE = "Uppdragets ägare har spärrat den här sortens ändring i sina inställningar. Inget förslag är lagt.";

const refusal = (text: string) => JSON.stringify({ error: text });
const ASSISTANT_READS = new Set<string>(ASSISTANT_READ_TOOLS);
/** A proposal's lines as the mission's page shows them: "Fält: värde", with what it was where the server could read it. */
export const changeLineTexts = (lines: readonly ActionLine[]) => lines.slice(0, 8).map((line) => (line.from ? `${line.label}: ${line.from} → ${line.to}` : `${line.label}: ${line.to}`).slice(0, 200));

export function createMissionTools(options: {
  policy: AiSharingPolicy;
  alias: AliasMap;
  /** The read tools the owner may use and the write tools the mission names. */
  tools: readonly ToolName[];
  dryRun: boolean;
  /** The tool layer (`runTool`), already as the owner. Only ever called for a read. */
  run: (name: ToolName, input: unknown) => Promise<unknown>;
  /** The owner's own Blockera for the tool (lib/agent-runs/permissions.ts). */
  blocked?: (tool: ToolName) => Promise<boolean>;
  /** What the fields are now, read with the owner's rights, for the page's "före → efter". */
  before?: (tool: ToolName, input: Row) => Promise<Row | null>;
  /** A real run: saves the change as a proposal and gives its id. The same step twice gives the same proposal. */
  lay?: (change: ChangeToLay) => Promise<string>;
}) {
  // The deny list and the company's sharing choices; what is left is all the model may ask for.
  const allowed = agentToolsFor(options.policy, options.tools);
  const names = new Set<string>(allowed);
  const changes: ScheduledChange[] = [];
  const restore = (text: string) => options.alias.restore(text);

  /** A write the model asked for: checked as the chat's propose_action checks it, then described or laid as a proposal. */
  async function propose(name: ToolName, argumentsJson: string, stepKey: string): Promise<string> {
    const definition = TOOL_CATALOG[name];
    let args: Row;
    // Nulls and fields that are only empty left out, and placeholders restored, at every level.
    try { args = toolArgumentsFrom(argumentsJson, restore, definition.input); } catch { return refusal("Indata gick inte att läsa."); }
    const parsed = definition.input.safeParse(args);
    if (!parsed.success) return refusal(parsed.error.issues[0]?.message ?? "Indata stämmer inte för verktyget.");
    const input = parsed.data as Row;
    // Intervall ur allmän kunskap (#69): never leaning on a manufacturer or a manual.
    const wording = isPlanTool(name) ? planWordingProblem(input) : null;
    if (wording) return refusal(wording);
    // The owner's own Blockera: nothing is laid, and Provkör describes nothing.
    if (await options.blocked?.(name)) return JSON.stringify({ status: "blocked", note: BLOCKED_NOTE });
    const title = toolTitle(name);
    const removes = definition.effect === "delete";
    const before = options.before ? await options.before(name, input).catch(() => null) : null;
    const lines = actionLines(input, before);
    const shown = changeLineTexts(lines);
    if (options.dryRun) {
      changes.push({ tool: name, title, lines: shown, removes, proposalId: null });
      return JSON.stringify({ preview: true, note: PREVIEW_NOTE });
    }
    if (!options.lay) return refusal("Ändringen kunde inte läggas som förslag i den här körningen.");
    const proposalId = await options.lay({ tool: name, input, title, lines, removes, stepKey });
    if (!changes.some((change) => change.proposalId === proposalId)) changes.push({ tool: name, title, lines: shown, removes, proposalId });
    return JSON.stringify({ status: "pending", proposed: true, note: WAITING_NOTE });
  }

  /** Asked first for every catalog tool. A text is the call's answer; null hands a chat read tool on to the chat's own runner. */
  async function own(name: ToolName, argumentsJson: string, step: { stepKey: string }): Promise<string | null> {
    if (!names.has(name)) return refusal(NOT_IN_MISSION_TEXT);
    if (TOOL_CATALOG[name].effect !== "read") return propose(name, argumentsJson, step.stepKey);
    // The chat's own read tools are the chat runner's: the same cut, the same source keys.
    if (ASSISTANT_READS.has(name)) return null;
    let args: Row;
    try { args = toolArgumentsFrom(argumentsJson, restore, TOOL_CATALOG[name].input); } catch { return refusal("Indata gick inte att läsa."); }
    try {
      const text = JSON.stringify(toolAnswerForModel(options.policy, options.alias, name, await options.run(name, args)));
      return text.length > TOOL_OUTPUT_MAX_CHARS ? `${text.slice(0, TOOL_OUTPUT_MAX_CHARS)}…(avkortat)` : text;
    } catch (error) {
      const status = (error as { status?: unknown }).status;
      return refusal(typeof status === "number" && error instanceof Error ? error.message.slice(0, 200) : "Verktyget kunde inte köras.");
    }
  }

  return { allowed, own, changes };
}
