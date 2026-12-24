import { seesServerKeys } from "@/lib/integrations/server-keys-access";
import { assistantDraftCheck } from "@/lib/integrations/engine/assist";
import { changeProblem } from "@/lib/integrations/engine/register-server";
import { currentPrincipal, currentVia } from "@/lib/integrations/principal";
import type { Context } from "@/lib/kfid/server";
import { hasWorkflowPermission, type WorkflowPermissionAction, type WorkflowPermissionSubject } from "@/lib/workflow/permissions";
import { PROPOSED_ALONE_TOOLS } from "@/lib/agents/tool-policy";
import type { ActionLine } from "@/lib/tools/field-labels";

/**
 * Kopplingarnas två förslag (HINTEGO ai Del 1, 2026-12-20): a draft in Kopplingsbiblioteket and a change through one of the company's
 * connections. Both wait for Godkänn like every other change. This is what is checked when the proposal is LAID – in the chat
 * (lib/ai/chat-proposals-server.ts) and for an AI app over MCP (lib/tools/dispatch.ts) – so a person is never shown a card that can
 * only fail, and the card says in Workflow's own words what it will do. The tools check everything again at Godkänn
 * (lib/tools/registry-connectors.ts). Nothing here knows any one connection.
 */
export const isConnectorProposalTool = (tool: string) => PROPOSED_ALONE_TOOLS.has(tool);

const EFFECT_WORD: Record<string, string> = { read: "läser", create: "skapar", update: "ändrar", delete: "tar bort" };
const AUTH_WORD: Record<string, string> = { none: "Ingen", bearer: "Nyckel", header: "Nyckel i ett huvud", basic: "Användarnamn och lösenord", oauth2: "OAuth 2" };
const short = (value: string, max = 140) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

export type ConnectorProposal = { problem: string; status?: number } | { lines: ActionLine[]; removes: boolean };

export async function connectorProposal(ctx: Context, tool: string, input: Record<string, unknown>): Promise<ConnectorProposal> {
  if (tool === "save_connector_draft") {
    if (!seesServerKeys(ctx)) return { problem: "Kopplingsbiblioteket sköts bara av installationens superadmin.", status: 403 };
    let definition: unknown;
    try { definition = JSON.parse(String(input.definition ?? "")); } catch { return { problem: "Definitionen är inte giltig JSON." }; }
    const checked = await assistantDraftCheck({ key: String(input.key ?? ""), name: input.name as string | undefined, category: input.category as string | undefined, description: input.description as string | undefined, definition });
    if ("problem" in checked) return checked;
    const d = checked.definition;
    const needsKey = d.auth.type !== "none" || d.fields.length > 0;
    return { removes: false, lines: [
      { label: "Koppling", to: `${short(checked.name, 80)} (${String(input.key)})` },
      { label: "Gör", to: checked.created ? "Ny koppling med ett första utkast" : "Nytt utkast till en koppling som finns" },
      { label: "Adress", to: short(d.baseUrl) },
      // A search asked with POST is said outright on the card, so the person who approves sees which calls read that way.
      { label: "Anrop", to: short(d.operations.map((op) => `${op.name} (${EFFECT_WORD[op.effect ?? "read"]}${op.readOnly ? " med POST" : ""})`).join(", "), 300) },
      { label: "Inloggning", to: AUTH_WORD[d.auth.type] },
      { label: "Nyckel", to: needsKey ? "Krävs – företaget fyller i den i sitt eget fält" : "Krävs inte" },
      { label: "Kontrollera", to: needsKey ? "En person provar i Kopplingsbiblioteket" : "Provas med ett anrop som läser när utkastet är sparat" },
      { label: "Publiceras", to: "Nej. En person publicerar i Kopplingsbiblioteket" },
    ] };
  }
  if (tool === "run_connector_change") {
    if (ctx.organization.storageMode !== "HINTEK_CLOUD") return { problem: "Kopplingar till andra system finns bara med serverlagring.", status: 409 };
    if (ctx.support) return { problem: "Kopplingarnas funktioner används inte under supportåtkomst.", status: 403 };
    const rows = Array.isArray(input.input) ? input.input as { id?: unknown; value?: unknown }[] : [];
    const values = Object.fromEntries(rows.map((row) => [String(row.id ?? ""), String(row.value ?? "")]));
    // The permission that is read follows the way the proposal comes: the person's own AI app over MCP has its own (Del 2).
    const via = (currentPrincipal()?.kind ?? currentVia()) === "MCP" ? "mcp" as const : "ai" as const;
    const person = { organizationId: ctx.organizationId, userId: ctx.user.id, via, admin: ctx.admin, can: (subject: string, action: string) => hasWorkflowPermission(ctx.workflowPermissions, subject as WorkflowPermissionSubject, action as WorkflowPermissionAction) };
    const checked = await changeProblem(person, String(input.function ?? ""), values);
    if ("problem" in checked) return checked;
    const labels = checked.entry.input.properties;
    return { removes: checked.entry.effect === "delete", lines: [
      { label: "Koppling", to: short(checked.entry.connectorName, 80) },
      { label: "Funktion", to: short(checked.entry.title, 80) },
      { label: "Gör", to: `${EFFECT_WORD[checked.entry.effect][0]!.toUpperCase()}${EFFECT_WORD[checked.entry.effect].slice(1)} i det andra systemet. Går inte att ångra från Workflow` },
      // Every field and the whole value: the person approves what is sent, so nothing is left out or cut (sluttestet 2026-12-23).
      ...Object.entries(checked.input).map(([id, value]) => ({ label: short((labels[id]?.description ?? id).split(":")[0]!, 60), to: value, whole: true as const })),
    ] };
  }
  return { problem: "Verktyget är inget förslag för kopplingar." };
}
