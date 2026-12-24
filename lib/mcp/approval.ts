import { TOOL_CATALOG, type ToolName } from "@/lib/tools/catalog";
import { actionLines, type ActionLine } from "@/lib/tools/field-labels";
import type { IntegrationPrincipal } from "@/lib/integrations/principal";
import { MCP_APPROVAL_PATH } from "@/lib/mcp/approval-link";
import { AI_NAME } from "@/lib/ai/assistant-name";

/**
 * Godkänn för MCP (#62 etapp 6, 2026-12-09): "Skriv via MCP (skapa, ändra, ta bort) väntar på att personen trycker Godkänn;
 * API-nycklar skriver direkt inom sin nyckels omfång som i dag." A write tool called through MCP is never run. The server checks
 * the key's scope and the input, saves the same pending ACTION proposal as the chat's propose_action (tool, input, title, the
 * lines in Workflow's own words, whether it removes something) for the person the key or app acts for, and answers the client
 * "Väntar på Godkänn i Workflow" with the link to where the person approves it: the Workflow AI chat, where it waits among the
 * offers with Godkänn and Avvisa (features/ai/mcp-approvals.tsx). Godkänn runs it in the person's own session through the ordinary
 * tool (lib/api-handlers/ai-proposals.ts applyProposal), and the record's history says "via MCP"; the spärrlista
 * (lib/tools/blocked.ts) stops what is blocked there too.
 *
 * The specification asks for the same: "there SHOULD always be a human in the loop with the ability to deny tool invocations"
 * (MCP specification 2026-07-28, server/tools § User Interaction Model). An elicitation in the client
 * (2026-07-28: an InputRequiredResult, basic/patterns/mrtr) would only be a second question in the client's own window; it is not
 * the person in Workflow, so it is not used as approval.
 *
 * The orchestration is here with its database steps passed in, so the tests can show that nothing is run.
 */

/** The proposal's `resourceType`: a proposal from a key or an app over MCP (its `resourceId` is the key's or the app's id). */
export const MCP_PROPOSAL_RESOURCE = "MCP";
/** As long as a proposal can be approved (the same day as every proposal: applyProposal's FRESH_MS). */
export const MCP_PROPOSAL_FRESH_MS = 24 * 60 * 60 * 1000;
/** At most this many MCP proposals wait for one person at a time; a client that sends more is told to wait. */
export const MCP_PENDING_MAX = 50;
export { MCP_APPROVAL_PATH } from "@/lib/mcp/approval-link";

type Row = Record<string, unknown>;

/** The proposal as the chat's ACTION (lib/ai/chat-proposals-server.ts), marked as made over MCP and by whom. */
/** `keyId`/`keyKind`: the key or connected app that proposed it – revoked before Godkänn, the proposal can no longer be approved. */
export type McpActionPayload = { tool: string; input: Row; title: string; lines: ActionLine[]; removes: boolean; via: "MCP"; source: string; keyId?: string; keyKind?: "key" | "oauth" };

/** "MCP-nyckeln ”Namn”" or "Den anslutna appen ”Namn”", as the administration history already names them. */
export const mcpSourceName = (principal: Pick<IntegrationPrincipal, "keyName" | "via">) =>
  principal.via === "oauth" ? `Den anslutna appen ”${principal.keyName}”` : `MCP-nyckeln ”${principal.keyName}”`;

/** Whether a saved proposal was made over MCP (then Godkänn runs it via MCP, not via Workflow AI). */
export const isMcpPayload = (payload: unknown): payload is McpActionPayload =>
  Boolean(payload) && typeof payload === "object" && (payload as Row).via === "MCP" && typeof (payload as Row).tool === "string";

export function mcpActionPayload(principal: Pick<IntegrationPrincipal, "keyName" | "via"> & Partial<Pick<IntegrationPrincipal, "keyId">>, name: ToolName, input: Row, before: Row | null, card?: McpCard | null): McpActionPayload {
  const definition = TOOL_CATALOG[name];
  return { tool: name, input, title: definition.title, lines: card?.lines ?? actionLines(input, before), removes: card?.removes ?? definition.effect === "delete", via: "MCP", source: mcpSourceName(principal),
    ...(principal.keyId ? { keyId: principal.keyId, keyKind: principal.via === "oauth" ? "oauth" as const : "key" as const } : {}) };
}

/** The structured answer for a write through MCP (the tools' outputSchema below describes it). */
export type McpPendingAnswer = {
  status: "pending_approval"; proposalId: string; tool: string; title: string; removes: boolean; approveUrl: string; expiresAt: string; reused: boolean; message: string;
};

export function mcpPendingAnswer(proposal: { id: string; createdAt: Date }, payload: Pick<McpActionPayload, "tool" | "title" | "removes">, origin: string, reused: boolean): McpPendingAnswer {
  const approveUrl = `${origin}${MCP_APPROVAL_PATH}`;
  const expiresAt = new Date(proposal.createdAt.getTime() + MCP_PROPOSAL_FRESH_MS).toISOString();
  const what = payload.removes ? "Borttagningen" : "Ändringen";
  return {
    status: "pending_approval", proposalId: proposal.id, tool: payload.tool, title: payload.title, removes: payload.removes, approveUrl, expiresAt, reused,
    message: `Väntar på Godkänn i Workflow. ${what} (${payload.title}) är inte gjord än. Personen godkänner eller avvisar den i ${AI_NAME} i Workflow: ${approveUrl}. `
      + `${reused ? "Samma förslag väntade redan, så inget nytt skapades. " : ""}Förslaget gäller i 24 timmar. Skicka inte samma ändring igen, och säg till personen att godkänna den i Workflow.`,
  };
}

/** outputSchema for the write tools over MCP (spec 2026-07-28 server/tools § Output Schema: the structured result conforms). */
export const MCP_PENDING_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    status: { type: "string", const: "pending_approval", description: "Ändringen väntar på att personen trycker Godkänn i Workflow." },
    proposalId: { type: "string" },
    tool: { type: "string" },
    title: { type: "string" },
    removes: { type: "boolean", description: "Ändringen tar bort något." },
    approveUrl: { type: "string", description: "Där personen godkänner eller avvisar ändringen." },
    expiresAt: { type: "string", description: "Förslaget kan godkännas till och med denna tid (ISO 8601)." },
    reused: { type: "boolean", description: "Samma förslag väntade redan; inget nytt skapades." },
    message: { type: "string" },
    warnings: { type: "array", items: { type: "string" } },
  },
  required: ["status", "proposalId", "tool", "title", "approveUrl", "expiresAt", "message"],
} as const;

/** What the card says when the tool's own fields do not tell it: a change through a connection (lib/tools/connector-proposals.ts). */
export type McpCard = { lines: ActionLine[]; removes: boolean };

/** The database and reading steps, passed in by lib/tools/dispatch.ts (the tests pass their own). Nothing here runs a tool. */
export type McpWriteSteps = {
  /** This person's pending MCP proposals from the last day, newest first. */
  pending(): Promise<{ id: string; createdAt: Date; payload: unknown }[]>;
  /** The fields as they are now, read with the person's rights (lib/ai/action-snapshot.ts); null when there is nothing to compare. */
  snapshot(input: Row): Promise<Row | null>;
  save(payload: McpActionPayload): Promise<{ id: string; createdAt: Date }>;
  log(detail: string): Promise<void>;
  origin: string;
  /** The card's own lines, and whether it removes something, already worked out by the caller (sluttestet 2026-12-23). */
  card?: McpCard | null;
};

/** JSON with every object's keys sorted, so two equal values give the same text whatever order their keys came in. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value as Row).sort().map((key) => `${JSON.stringify(key)}:${stableJson((value as Row)[key])}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

export type McpWriteOutcome = { answer: McpPendingAnswer } | { refusal: { status: number; message: string } };

/**
 * A write tool called over MCP: its input checked by the tool's own schema, an identical proposal that already waits reused (a client
 * that retries makes no second one), at most MCP_PENDING_MAX waiting, then the proposal saved and the call noted in the company's
 * administration history (the key and the tool, never the content). The key's scope and the rate limit are checked before this.
 */
export async function proposeMcpWrite(principal: Pick<IntegrationPrincipal, "keyName" | "via"> & Partial<Pick<IntegrationPrincipal, "keyId">>, name: ToolName, raw: unknown, steps: McpWriteSteps): Promise<McpWriteOutcome> {
  const definition = TOOL_CATALOG[name];
  if (definition.effect === "read") return { refusal: { status: 400, message: "Läsverktyg körs direkt och väntar inte på Godkänn." } };
  const parsed = definition.input.safeParse(raw ?? {});
  if (!parsed.success) return { refusal: { status: 400, message: parsed.error.issues[0]?.message ?? "Indata stämmer inte för verktyget." } };
  const input = parsed.data as Row;
  const waiting = await steps.pending();
  // Compared without regard to the fields' order: the database (jsonb) keeps an object's keys in its own order, not the call's.
  const same = waiting.find((item) => isMcpPayload(item.payload) && item.payload.tool === name && stableJson(item.payload.input) === stableJson(input));
  if (same) return { answer: mcpPendingAnswer(same, same.payload as McpActionPayload, steps.origin, true) };
  if (waiting.length >= MCP_PENDING_MAX) return { refusal: { status: 429, message: `${MCP_PENDING_MAX} ändringar väntar redan på Godkänn i Workflow. Be personen godkänna eller avvisa dem först.` } };
  const before = await steps.snapshot(input).catch(() => null);
  const payload = mcpActionPayload(principal, name, input, before, steps.card);
  const saved = await steps.save(payload);
  await steps.log(`${payload.source} föreslog ${payload.title.toLowerCase()} (${name}). Det väntar på Godkänn.`);
  return { answer: mcpPendingAnswer(saved, payload, steps.origin, false) };
}
