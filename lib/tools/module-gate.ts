import { prisma } from "@/lib/db";
import { AI_NAME } from "@/lib/ai/assistant-name";
import { currentPrincipal, type IntegrationPrincipal } from "@/lib/integrations/principal";
import { ToolError } from "@/lib/tools/call-route";
import type { ToolName } from "@/lib/tools/catalog";
import { moduleOn, moduleTitle, type ModuleKey } from "@/lib/workflow/modules";

/**
 * What the assistant reads in a module that is off (2026-12-21): nothing. A person with the right still opens the history
 * through its direct link, and a key or an app the company gave access still reads it (lib/workflow/modules.ts), but the chat and the
 * agents would otherwise answer with quotes, invoice bases or machines the company has put away. Writes need no line here: every one
 * goes through its route, which refuses it. A tool that reads several modules runs while any of them is on. Not listed: tools that
 * leave out what is off themselves (search, list_notifications, list_documents), what is always on, and the customers, whose
 * register also holds the company's own places.
 */
export const READ_TOOL_MODULES: Partial<Record<ToolName, readonly ModuleKey[]>> = {
  list_quotes: ["quotes"], get_quote: ["quotes"],
  list_invoice_bases: ["invoicing"], get_invoice_basis: ["invoicing"], propose_invoice_basis: ["invoicing"], list_company_invoice_bases: ["invoicing"],
  get_invoicing_overview: ["invoicing", "quotes"],
  list_maintenance_parts: ["upkeep"], get_maintenance_part: ["upkeep"], list_maintenance_due: ["upkeep"], list_machine_alarms: ["upkeep"],
  list_maintenance_places: ["upkeep"], get_maintenance_item: ["upkeep"], list_store_items: ["upkeep"],
  list_purchases: ["purchasing"], search_articles: ["purchasing"], get_article_price_history: ["purchasing"],
  list_rounds: ["rounds"],
  list_projects: ["projects"], get_project: ["projects"], get_project_statistics: ["projects"], get_project_portfolio: ["projects"],
  list_planned_activities: ["planning"], get_planning_capacity: ["planning"],
  list_time_entries: ["time"], count_time: ["time"],
  get_self_inspection_program: ["self_inspection"],
  list_boards: ["boards"],
  list_news: ["news"],
};

/** The module that keeps a caller from a tool, or null. Pure: only the assistant (AI) and its agents (AGENT) are held back. */
export function moduleHoldingBack(name: ToolName, kind: IntegrationPrincipal["kind"] | null | undefined, disabled: readonly string[] | null | undefined): ModuleKey | null {
  const modules = READ_TOOL_MODULES[name];
  if (!modules || (kind !== "AI" && kind !== "AGENT")) return null;
  return modules.some((key) => moduleOn(disabled, key)) ? null : modules[0]!;
}

export const assistantModuleOffText = (key: ModuleKey) =>
  `${moduleTitle(key)} är avstängt för företaget, så ${AI_NAME} läser inte det som finns där. En administratör kan slå på det under Inställningar › Arbetssätt.`;

/** Before a tool runs: 409 when the assistant asks for a module that is off. The company is the principal's, never the input's. */
export async function requireToolModule(name: ToolName) {
  const principal = currentPrincipal();
  if (!principal || !READ_TOOL_MODULES[name] || (principal.kind !== "AI" && principal.kind !== "AGENT")) return;
  const organization = await prisma.organization.findUnique({ where: { id: principal.organizationId }, select: { disabledModules: true } });
  const off = moduleHoldingBack(name, principal.kind, organization?.disabledModules);
  if (off) throw new ToolError(409, assistantModuleOffText(off));
}
