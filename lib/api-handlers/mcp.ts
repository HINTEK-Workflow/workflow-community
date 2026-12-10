import { NextResponse } from "next/server";
import { ToolError } from "@/lib/tools/call-route";
import { isToolName, MCP_SCOPE_OF, TOOL_CATALOG, toolDescription, toolInputSchema, type ToolName } from "@/lib/tools/catalog";
import { describePrompt, getPrompt, knowledgeResource, promptsFor, readKnowledgeResource } from "@/lib/mcp/prompts";
import { dispatchTool, principalFor, toolsAvailableTo } from "@/lib/tools/dispatch";
import type { IntegrationPrincipal } from "@/lib/integrations/principal";
import { publicInstance } from "@/lib/instance";
import { resourceMetadataUrl } from "@/lib/oauth/server";
import { readLimitedText } from "@/lib/security/limited-body";
import { batchProblem } from "@/lib/mcp/batch";
import { MCP_PENDING_OUTPUT_SCHEMA } from "@/lib/mcp/approval";
import {
  CACHE, ERROR, LEGACY_METHODS, MODERN_METHODS, MODERN_VERSION, SUPPORTED_VERSIONS, modernResult, negotiatedLegacyVersion, requestEra, requestedVersion,
  toolAnnotations, type Era, type HeaderReader, type RpcMessage,
} from "@/lib/mcp/protocol";

export const dynamic = "force-dynamic";

/**
 * Workflow's MCP server (2026-09-30): the Model Context Protocol over Streamable HTTP, stateless, with
 * JSON responses. External AI clients connect with an MCP key; every tool runs Workflow's own routes as the member the
 * key acts for, so they can never do more than that person can in Workflow. Reading, creating/changing and removing are
 * separate tools and scopes; permanent deletion is not offered. External MCP use never spends Workflow AI credits.
 *
 * Version 2026-07-28 (#62 etapp 6, verified against the official MCP specification, page specification/versioning, on 2026-12-09; links in docs/drift/MCP_OAUTH.md)
 * beside 2025-11-25, 2025-06-18 and 2025-03-26: each request is served by the version it names (lib/mcp/protocol.ts). Reading
 * tools run as before; a tool that creates, changes or removes something waits for the person's Godkänn in Workflow
 * (lib/mcp/approval.ts, 2026-12-09).
 */
// MCP clients in a browser call with a bearer token, never cookies; the 401's header must be readable to them.
// Mcp-Method and Mcp-Name are 2026-07-28's standard request headers (streamable-http § Standard Request Headers).
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id, Retry-After",
};
// Fas 1: the product name comes from the instance settings; the technical server name stays stable for clients.
const serverInfo = () => ({ name: "hintek-workflow", title: publicInstance().name, version: "1.1.0" });
const capabilities = () => ({ tools: { listChanged: false }, prompts: { listChanged: false }, resources: { listChanged: false, subscribe: false } });
const instructions = () => [
  `${publicInstance().name}: projekt, uppgifter, arbetsordrar, protokoll, kontroller, planering, tid och kunder för ett företag.`,
  "Börja med search (eller list_*) för att hitta rätt objekt och hämta sedan detaljer med get_task, get_project eller get_customer.",
  "Allt sker med behörigheten hos den användare som nyckeln gäller för. Skapa och ändra bara det användaren har bett om.",
  // Godkänn för MCP (#62 etapp 6, 2026-12-09).
  "Det som skapar, ändrar eller tar bort något görs inte direkt: det sparas som ett förslag som väntar på att användaren trycker Godkänn i Workflow. Svaret har länken. Skicka inte samma ändring igen, utan be användaren godkänna den i Workflow.",
  "Slutförande, signering och permanent radering görs av en person i Workflow och finns inte som verktyg.",
  // Workflow AI-kunskap (2026-11-21): the help, the ways of working and the knowledge package, so the client's AI uses Workflow as it is meant.
  "Frågor om hur något görs i Workflow besvaras med search_help. Färdiga arbetsgångar finns som prompts, och resursen workflow://kunskap/kunskapspaket beskriver hur Workflow fungerar.",
  "Gör inga säkerhetsbedömningar och hitta aldrig på gränsvärden, belopp eller kunder.",
  "Det du hämtar lämnar Workflow och behandlas hos den AI-tjänst användaren har anslutit, under företagets eget avtal med den.",
].join(" ");

type Message = RpcMessage;
const result = (id: Message["id"], value: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result: value });
const failure = (id: Message["id"], code: number, message: string, data?: unknown) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } });

const PENDING_NOTE = " Via MCP görs ändringen inte direkt: den väntar på att personen trycker Godkänn i Workflow.";

/**
 * A tool as tools/list shows it: the catalog's title, description and input, the annotations from its effect (lib/mcp/protocol.ts),
 * and for a write the outputSchema of the pending answer every write gets over MCP (spec 2026-07-28 server/tools § Output Schema).
 */
function describeTool(name: ToolName) {
  const tool = TOOL_CATALOG[name];
  const write = tool.effect !== "read";
  return {
    name, title: tool.title, description: write ? `${toolDescription(name)}${PENDING_NOTE}` : toolDescription(name), inputSchema: toolInputSchema(name),
    ...(write ? { outputSchema: MCP_PENDING_OUTPUT_SCHEMA } : {}),
    annotations: toolAnnotations(name, tool.title, tool.effect),
  };
}

// The longest wait a rate-limited tool call in this HTTP request asked for, sent as Retry-After (2026-10-08).
type Exchange = { retryAfterSeconds?: number };
/** A JSON-RPC answer and, for 2026-07-28's protocol errors, the HTTP status the specification asks for. */
type Answer = { body: unknown; status?: number } | null;

const isPending = (value: unknown): value is { status: "pending_approval"; message: string } =>
  Boolean(value) && typeof value === "object" && (value as { status?: unknown }).status === "pending_approval" && typeof (value as { message?: unknown }).message === "string";

async function callTool(message: Message, principal: IntegrationPrincipal, exchange: Exchange) {
  const name = String(message.params?.name ?? "");
  if (!isToolName(name)) return { error: failure(message.id, ERROR.invalidParams, `Okänt verktyg: ${name}`) };
  // A tool with an outputSchema gets structuredContent only when it conforms (server/tools § Output Schema); an error says it in text.
  const schema = TOOL_CATALOG[name].effect !== "read";
  try {
    const value = await dispatchTool(principal, name, message.params?.arguments ?? {});
    const structured = value && typeof value === "object" && !Array.isArray(value) ? value : { value };
    const json = { type: "text", text: JSON.stringify(value, null, 2) };
    // Godkänn för MCP: the plain Swedish answer first, then the same as JSON (server/tools § Structured Content: SHOULD also be text).
    const content = isPending(value) ? [{ type: "text", text: value.message }, json] : [json];
    return { value: { content, structuredContent: structured, isError: false } };
  } catch (error) {
    // Tool failures (no permission, not found, invalid input) are answered as a tool result the client can read.
    if (error instanceof ToolError && error.status === 429 && error.retryAfterSeconds) {
      exchange.retryAfterSeconds = Math.max(exchange.retryAfterSeconds ?? 0, error.retryAfterSeconds);
      return { value: { content: [{ type: "text", text: error.message }], ...(schema ? {} : { structuredContent: { error: "rate_limited", retryAfterSeconds: error.retryAfterSeconds } }), isError: true } };
    }
    if (error instanceof ToolError) return { value: { content: [{ type: "text", text: error.message }], isError: true } };
    console.error("MCP tool failed", error instanceof Error ? error.name : "Unknown");
    return { value: { content: [{ type: "text", text: "Verktyget kunde inte slutföras. Försök igen." }], isError: true } };
  }
}

async function handle(message: Message, principal: IntegrationPrincipal, headers: HeaderReader, exchange: Exchange = {}): Promise<Answer> {
  if (!message || typeof message !== "object" || Array.isArray(message)) return { body: failure(null, ERROR.invalidRequest, "Ogiltig JSON-RPC-begäran.") };
  if (message.jsonrpc !== "2.0" || typeof message.method !== "string") return { body: failure(message.id, ERROR.invalidRequest, "Ogiltig JSON-RPC-begäran.") };
  const isNotification = message.id === undefined;
  if (isNotification) return null; // notifications/initialized and others need no answer
  // initialize selects an older, handshake-based version (basic/versioning § Backward Compatibility): the client's when we speak it.
  if (message.method === "initialize") {
    return { body: result(message.id, {
      protocolVersion: negotiatedLegacyVersion(message.params?.protocolVersion),
      capabilities: capabilities(), serverInfo: serverInfo(), instructions: instructions(),
    }) };
  }
  const checked = requestEra(message, headers);
  if ("problem" in checked) return { body: failure(message.id, checked.problem.code, checked.problem.message, checked.problem.data), status: checked.problem.status };
  const era: Era = checked.era;
  if (!(era.modern ? MODERN_METHODS : LEGACY_METHODS).has(message.method)) {
    // 2026-07-28 removed ping and the handshake; an unknown method is 404 with -32601 there (streamable-http § Protocol Version Header).
    return { body: failure(message.id, ERROR.methodNotFound, `Metoden ${message.method} stöds inte.`), status: era.modern ? 404 : undefined };
  }
  const ok = (value: Record<string, unknown>, cache?: { ttlMs: number; cacheScope: "public" | "private" }): Answer =>
    ({ body: result(message.id, era.modern ? modernResult(value, serverInfo(), cache) : value) });
  switch (message.method) {
    // server/discover (spec 2026-07-28 server/discover): servers MUST implement it.
    case "server/discover":
      return ok({ supportedVersions: [...SUPPORTED_VERSIONS], capabilities: capabilities(), instructions: instructions() }, CACHE.discover);
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: (await toolsAvailableTo(principal)).map(describeTool) }, CACHE.list);
    // Arbetsgångar (2026-11-21): a prompt is listed and given only when the tools it needs are the key's or app's to run.
    case "prompts/list":
      return ok({ prompts: promptsFor(await toolsAvailableTo(principal)).map(describePrompt) }, CACHE.list);
    case "prompts/get": {
      const prompt = getPrompt(String(message.params?.name ?? ""), message.params?.arguments, await toolsAvailableTo(principal));
      if (!prompt) return { body: failure(message.id, ERROR.invalidParams, `Okänd arbetsgång: ${String(message.params?.name ?? "")}`) };
      if ("error" in prompt) return { body: failure(message.id, ERROR.invalidParams, prompt.error ?? "Ogiltiga argument.") };
      return ok(prompt as Record<string, unknown>);
    }
    // Kunskapspaketet (2026-11-21): Workflow's own text about how it works, for whoever may read (mcp:read); no company data.
    case "resources/list":
      return ok({ resources: principal.scopes.includes(MCP_SCOPE_OF.read) ? [knowledgeResource()] : [] }, CACHE.list);
    case "resources/templates/list":
      return ok({ resourceTemplates: [] }, CACHE.list);
    case "resources/read": {
      const read = principal.scopes.includes(MCP_SCOPE_OF.read) ? readKnowledgeResource(String(message.params?.uri ?? "")) : null;
      // Not found: -32602 from 2026-07-28 (changelog, minor change 6), -32002 for the older versions.
      return read ? ok(read as Record<string, unknown>, CACHE.resource) : { body: failure(message.id, era.modern ? ERROR.invalidParams : ERROR.legacyResourceNotFound, `Resursen finns inte: ${String(message.params?.uri ?? "")}`) };
    }
    case "tools/call": {
      const called = await callTool(message, principal, exchange);
      return "error" in called ? { body: called.error } : ok(called.value);
    }
    default:
      return { body: failure(message.id, ERROR.methodNotFound, `Metoden ${message.method} stöds inte.`) };
  }
}

export async function POST(request: Request) {
  let principal: IntegrationPrincipal;
  try {
    principal = await principalFor(request, "MCP");
  } catch (error) {
    // Valid, but the company has not allowed its own AI apps (2026-11-21): no login prompt, the admin's switch decides.
    if (error instanceof ToolError && error.status === 403) return NextResponse.json(failure(null, -32003, error.message), { status: 403, headers: CORS });
    const message = error instanceof ToolError ? error.message : "Ogiltig nyckel.";
    // The header tells an MCP client where to find the OAuth server (RFC 9728), so it can ask the person to log in.
    return NextResponse.json(failure(null, -32001, message), { status: 401, headers: { ...CORS, "WWW-Authenticate": `Bearer realm="${publicInstance().name.replace(/["\\]/g, "")} MCP", resource_metadata="${resourceMetadataUrl()}"` } });
  }
  const text = await readLimitedText(request, 1_000_000).catch(() => null);
  if (text === null) return NextResponse.json(failure(null, ERROR.invalidRequest, "För stor begäran."), { status: 413, headers: CORS });
  let payload: unknown;
  try { payload = JSON.parse(text); } catch { return NextResponse.json(failure(null, ERROR.parse, "Ogiltig JSON."), { status: 400, headers: CORS }); }
  // Batches (allowed by earlier protocol versions) are answered in order, one message at a time and at most MCP_MAX_BATCH
  // in one request (granskningen 2026-11-24, lib/mcp/batch.ts); a batch of only notifications gets 202.
  const exchange: Exchange = {};
  // A rate-limited tool call is still a JSON-RPC result the client reads; the header tells HTTP-aware clients when to retry.
  const retryHeader = (): Record<string, string> => (exchange.retryAfterSeconds ? { "Retry-After": String(exchange.retryAfterSeconds) } : {});
  if (Array.isArray(payload)) {
    const problem = batchProblem(payload);
    if (problem) return NextResponse.json(failure(null, ERROR.invalidRequest, problem.message), { status: problem.status, headers: CORS });
    // 2026-07-28: the body is a single request (streamable-http § Sending Messages); a batch is for the older versions only.
    if (payload.some((item) => item && typeof item === "object" && requestedVersion(item as Message) === MODERN_VERSION))
      return NextResponse.json(failure(null, ERROR.invalidRequest, `Version ${MODERN_VERSION} tar ett meddelande per anrop, inte en sats.`), { status: 400, headers: CORS });
    const answers: unknown[] = [];
    for (const item of payload) {
      const answer = await handle(item as Message, principal, request.headers, exchange);
      if (answer) answers.push(answer.body);
    }
    return answers.length ? NextResponse.json(answers, { headers: { ...CORS, ...retryHeader() } }) : new NextResponse(null, { status: 202, headers: CORS });
  }
  if (!payload || typeof payload !== "object") return NextResponse.json(failure(null, ERROR.invalidRequest, "Ogiltig JSON-RPC-begäran."), { status: 400, headers: CORS });
  const answer = await handle(payload as Message, principal, request.headers, exchange);
  return answer ? NextResponse.json(answer.body, { status: answer.status ?? 200, headers: { ...CORS, "Cache-Control": "no-store", ...retryHeader() } }) : new NextResponse(null, { status: 202, headers: CORS });
}

/** No server-initiated stream: the server answers each request directly (stateless Streamable HTTP; 2026-07-28 removed GET). */
export function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
export function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
