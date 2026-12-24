import { prisma } from "@/lib/db";
import { authenticateIntegrationKey, integrationKeyRefusal, keyRefusalMessage } from "@/lib/integrations/authenticate";
import { authenticateOAuthAccessToken } from "@/lib/oauth/server";
import { isOAuthAccessToken } from "@/lib/oauth/rules";
import { refreshRegistrationGate } from "@/lib/auth/registration";
import { runAsPrincipal, type IntegrationPrincipal } from "@/lib/integrations/principal";
import { hitRateLimit, RATE_RULES } from "@/lib/security/rate-limit";
import { ToolError } from "@/lib/tools/call-route";
import { KEY_SCOPES } from "@/lib/integrations/key-catalog";
import { isToolName, keyMayRun, toolFieldNames, toolScope, TOOL_CATALOG, TOOL_NAMES, type ToolName } from "@/lib/tools/catalog";
import { MCP_PENDING_MAX, MCP_PROPOSAL_FRESH_MS, MCP_PROPOSAL_RESOURCE, proposeMcpWrite, type McpCard } from "@/lib/mcp/approval";
import { snapshotBefore } from "@/lib/ai/action-snapshot";
import { origin as appOrigin } from "@/lib/oauth/server";
import { unknownFields, unknownFieldWarnings } from "@/lib/tools/field-help";
import { runTool } from "@/lib/tools/registry";
import { aiMay, getAiSharingPolicy } from "@/lib/ai/sharing-policy";
import { companyAllowsMcp, MCP_OFF_REASON } from "@/lib/integrations/mcp-access";
import { connectorProposal, isConnectorProposalTool } from "@/lib/tools/connector-proposals";
import { CONNECTOR_REGISTER_TOOLS } from "@/lib/tools/catalog-connectors";
import { appsHaveConnections } from "@/lib/integrations/engine/register-server";
import { context } from "@/lib/kfid/server";

/**
 * Calls per key (or connected app) and minute; enough for an AI client working in several steps, not for bulk scraping.
 * Counted in PostgreSQL (`RATE_RULES.integrationCall`, 2026-10-08), so the limit holds across app processes and
 * restarts; while the database cannot count, the in-process reserve in lib/security/rate-limit.ts keeps the same limit
 * per process instead of letting every call through.
 */
export const CALLS_PER_MINUTE = RATE_RULES.integrationCall.limit;
const REGISTER_TOOLS: ReadonlySet<string> = new Set(CONNECTOR_REGISTER_TOOLS);

async function rateLimit(keyId: string) {
  const hit = await hitRateLimit(RATE_RULES.integrationCall, keyId);
  if (!hit.allowed) throw new ToolError(429, `För många anrop – högst ${CALLS_PER_MINUTE} per minut och nyckel. Försök igen om ${hit.retryAfterSeconds} s.`, hit.retryAfterSeconds);
}

/** The bearer token of a request, if any (never logged). */
export function bearerToken(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match ? match[1] : null;
}

export async function principalFor(request: Request, kind: "API" | "MCP") {
  await refreshRegistrationGate();
  const token = bearerToken(request);
  // The MCP server also takes an OAuth access token from an approved app (2026-10-02); the API does not.
  const principal = !token ? null : kind === "MCP" && isOAuthAccessToken(token) ? await authenticateOAuthAccessToken(token) : await authenticateIntegrationKey(token, kind);
  if (!principal) {
    if (!token) throw new ToolError(401, kind === "MCP" ? "Anslutningen kräver inloggning i Workflow via OAuth: starta anslutningen i appen och godkänn den i Workflow. (Klienter utan OAuth kan i stället använda en MCP-nyckel.)" : "Ange en API-nyckel (Authorization: Bearer hwf_api_…).");
    // An OAuth access token that no longer works is told apart from a key: the app is to be connected again.
    if (kind === "MCP" && isOAuthAccessToken(token)) throw new ToolError(401, "Anslutningen har gått ut eller är bortkopplad. Anslut appen igen i Workflow.");
    throw new ToolError(401, keyRefusalMessage(await integrationKeyRefusal(token, kind), kind));
  }
  // Tillåt egna AI-appar (MCP) (2026-11-21): the company's admin decides, for keys and approved apps alike.
  if (kind === "MCP" && !(await companyAllowsMcp(principal.organizationId))) throw new ToolError(403, MCP_OFF_REASON);
  return principal;
}

/** The tools a key may run, with their input schemas. */
export function toolsFor(principal: IntegrationPrincipal) {
  return TOOL_NAMES.filter((name) => keyMayRun(principal.kind, principal.scopes, name));
}

/**
 * The tools a key may run that the company also allows (2026-10-09, AI-beslut 3): Lagöversikt is listed only
 * while the company admin's switch is on; a call is refused by the tool itself when it is off.
 */
export async function toolsAvailableTo(principal: IntegrationPrincipal) {
  let names = toolsFor(principal);
  // Kopplingarnas funktioner (Del 2, 2026-12-20): listed for an app only while the company's admin has switched at least one
  // connection on for apps; a call is refused by the tool itself otherwise.
  if (names.includes("list_connector_functions") && !(await appsHaveConnections(principal.organizationId))) names = names.filter((name) => !REGISTER_TOOLS.has(name));
  if (!names.includes("list_team_work") || aiMay(await getAiSharingPolicy(principal.organizationId), "teamOverview")) return names;
  return names.filter((name) => name !== "list_team_work");
}

/**
 * One tool call for a verified key: the key's scope for the tool, a rate limit, then the tool inside the key's
 * principal (so the route sees the acting member). Changes are logged in the company's administration history with
 * the key and the tool name – never the content. Over MCP a change is not run but saved as a proposal that waits for the
 * person's Godkänn (#62 etapp 6); that is logged as "föreslog", and Godkänn as "körde … efter Godkänn".
 */
export async function dispatchTool(principal: IntegrationPrincipal, name: string, input: unknown) {
  if (!isToolName(name)) throw new ToolError(404, `Verktyget ${name} finns inte.`);
  if (!keyMayRun(principal.kind, principal.scopes, name)) { const needed = toolScope(principal.kind, name); throw new ToolError(403, `Nyckeln saknar behörigheten ”${[...KEY_SCOPES.API, ...KEY_SCOPES.MCP].find((item) => item.key === needed)?.label ?? needed}” (${needed}).`); }
  await rateLimit(principal.keyId);
  const effect = TOOL_CATALOG[name].effect;
  // Godkänn för MCP (#62 etapp 6, 2026-12-09): a write over MCP is never run here; it waits as a proposal for the person the
  // key or app acts for (lib/mcp/approval.ts). API keys write directly within their scope, as before.
  const result = principal.kind === "MCP" && effect !== "read"
    ? await proposeMcpWriteFor(principal, name, input)
    : await runAsPrincipal(principal, () => runTool(name, input));
  if (effect !== "read" && principal.kind !== "MCP")
    await prisma.administrationEvent.create({ data: {
      actorId: principal.actingUserId, organizationId: principal.organizationId, action: "integration_call",
      detail: `${principal.via === "oauth" ? "Den anslutna appen" : "API-nyckeln"} ”${principal.keyName}” körde ${TOOL_CATALOG[name].title.toLowerCase()} (${name}).`,
    } });
  // An unknown field is ignored as before; the answer only gets a warning (2026-10-18, API-12).
  const warnings = unknownFieldWarnings(unknownFields(toolFieldNames(name), input));
  if (!warnings.length) return result;
  return result && typeof result === "object" && !Array.isArray(result) ? { ...result, warnings } : { value: result, warnings };
}

/** The pending proposal for a write over MCP, with the database steps; the tool itself is not run (lib/mcp/approval.ts). */
async function proposeMcpWriteFor(principal: IntegrationPrincipal, name: ToolName, input: unknown) {
  // Kopplingarnas verktyg (HINTEGO ai Del 1): what could never be approved – the wrong person, a definition that breaks the rules, a
  // key in it – is refused now, with the reason, instead of waiting as a proposal that fails at Godkänn.
  // Its lines are what the card shows: the connection, the function, every value and whether something is removed (sluttestet 2026-12-23).
  let card: McpCard | null = null;
  if (isConnectorProposalTool(name)) {
    const checked = await runAsPrincipal(principal, async () => connectorProposal(await context(), name, TOOL_CATALOG[name].input.safeParse(input ?? {}).data ?? {}));
    if ("problem" in checked) throw new ToolError(checked.status ?? 400, checked.problem);
    card = { lines: checked.lines, removes: checked.removes };
  }
  const since = new Date(Date.now() - MCP_PROPOSAL_FRESH_MS);
  const person = { organizationId: principal.organizationId, createdById: principal.actingUserId };
  const outcome = await proposeMcpWrite(principal, name, input, {
    pending: () => prisma.aiProposal.findMany({
      where: { ...person, resourceType: MCP_PROPOSAL_RESOURCE, status: "PENDING", createdAt: { gte: since } },
      orderBy: { createdAt: "desc" }, take: MCP_PENDING_MAX, select: { id: true, createdAt: true, payload: true },
    }),
    // What the fields are now, read with the person's rights inside the key's principal, for the card's "före → efter".
    snapshot: (parsed) => runAsPrincipal(principal, () => snapshotBefore(name, parsed)),
    save: (payload) => prisma.aiProposal.create({
      data: { ...person, moduleId: "workflow", kind: "ACTION", resourceType: MCP_PROPOSAL_RESOURCE, resourceId: principal.keyId, payload: payload as never },
      select: { id: true, createdAt: true },
    }),
    log: async (detail) => { await prisma.administrationEvent.create({ data: { actorId: principal.actingUserId, organizationId: principal.organizationId, action: "integration_call", detail } }); },
    origin: appOrigin(),
    card,
  });
  if ("refusal" in outcome) throw new ToolError(outcome.refusal.status, outcome.refusal.message);
  return outcome.answer;
}
