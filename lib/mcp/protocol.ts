/**
 * MCP-protokollets versioner och former (#62 etapp 6, 2026-12-09). Pure, so the server (lib/api-handlers/mcp.ts) and the tests
 * read the same rules. Verified against the official specification on 2026-12-09:
 * the official MCP specification's page specification/versioning – "The current protocol version is 2026-07-28" (the link is in
 * docs/drift/MCP_OAUTH.md; no third-party address in the code, tests/local-sources.test.ts). The sections cited below are its pages.
 *
 * Workflow's server is dual-era (spec 2026-07-28, basic/versioning § "Backward Compatibility with Initialization-Based Versions"):
 * - a request with the modern per-request `_meta` (`io.modelcontextprotocol/protocolVersion`) is served statelessly by 2026-07-28;
 * - an `initialize` request, or a request without that `_meta`, is served by the negotiated older version (2025-11-25,
 *   2025-06-18, 2025-03-26) exactly as before, so older clients keep working.
 * The server was already stateless (no Mcp-Session-Id, GET/DELETE 405), which 2026-07-28 makes the rule.
 */

/** The modern revision (per-request `_meta`, no handshake). */
export const MODERN_VERSION = "2026-07-28";
/** The handshake-based revisions this server still speaks, newest first. */
export const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;
/** Every version, newest first: `server/discover`'s supportedVersions and UnsupportedProtocolVersionError's `supported`. */
export const SUPPORTED_VERSIONS: readonly string[] = [MODERN_VERSION, ...LEGACY_VERSIONS];

/** The reserved `_meta` keys of 2026-07-28 (spec basic/index § `_meta`, "Per-request protocol fields"). */
export const META = {
  protocolVersion: "io.modelcontextprotocol/protocolVersion",
  clientInfo: "io.modelcontextprotocol/clientInfo",
  clientCapabilities: "io.modelcontextprotocol/clientCapabilities",
  serverInfo: "io.modelcontextprotocol/serverInfo",
} as const;

/** Error codes (spec basic/index § Error Codes; -32020..-32099 are the specification's own). */
export const ERROR = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  headerMismatch: -32020,
  missingClientCapability: -32021,
  unsupportedVersion: -32022,
  /** Resource not found before 2026-07-28; replaced by -32602 (changelog 2026-07-28, minor change 6). */
  legacyResourceNotFound: -32002,
} as const;

export type HeaderReader = { get(name: string): string | null };
export type RpcMessage = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

/** How one request is served: by 2026-07-28 statelessly, or by an older, handshake-based version. */
export type Era = { modern: true; version: typeof MODERN_VERSION; clientCapabilities: Record<string, unknown> } | { modern: false; version: string };
type Problem = { code: number; message: string; data?: unknown; status: 400 | 404 };

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const metaOf = (message: RpcMessage) => (isObject(message.params?._meta) ? (message.params._meta as Record<string, unknown>) : null);

/** The version a request names in its `_meta`, if any (the mark of a modern request). */
export const requestedVersion = (message: RpcMessage) => {
  const value = metaOf(message)?.[META.protocolVersion];
  return typeof value === "string" ? value : null;
};

/**
 * Header values may be sent Base64-encoded as `=?base64?…?=` (spec basic/transports/streamable-http § Value Encoding); the server
 * decodes before it compares with the body. A value that is not valid Base64 is returned as null (a mismatch).
 */
export function decodeHeaderValue(value: string): string | null {
  const match = /^=\?base64\?(.*)\?=$/.exec(value);
  if (!match) return value;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(match[1]!)) return null;
  return Buffer.from(match[1]!, "base64").toString("utf8");
}

/** The methods whose `Mcp-Name` header mirrors `params.name` or `params.uri` (streamable-http § Standard Request Headers). */
const NAMED: Readonly<Record<string, "name" | "uri">> = { "tools/call": "name", "prompts/get": "name", "resources/read": "uri" };

/**
 * Which era serves the request, or why it is refused (with the HTTP status the specification asks for):
 * - modern `_meta` with a version this server does not speak: 400 UnsupportedProtocolVersionError (-32022) listing ours
 *   (basic/versioning § Protocol Version Negotiation; streamable-http § Protocol Version Header);
 * - the `MCP-Protocol-Version` header missing or not equal to the `_meta` version, `Mcp-Method` missing or not the method, or
 *   `Mcp-Name` missing or not the name: 400 HeaderMismatch (-32020) (streamable-http § Server Validation);
 * - the required `clientCapabilities` missing, or a header naming 2026-07-28 on a request without `_meta`: 400 Invalid params
 *   (-32602) (basic/index § `_meta`: "A request missing any required field is malformed").
 * An older client never sends `_meta`; its header (when present) names its negotiated version. A request without a header is
 * treated as 2025-03-26, which the specification allows (streamable-http § Protocol Version Header).
 */
export function requestEra(message: RpcMessage, headers: HeaderReader): { era: Era } | { problem: Problem } {
  const header = headers.get("mcp-protocol-version")?.trim() || null;
  const requested = requestedVersion(message);
  if (requested === null) {
    if (header === MODERN_VERSION) return { problem: { code: ERROR.invalidParams, message: `En begäran med version ${MODERN_VERSION} måste ha _meta med ${META.protocolVersion} och ${META.clientCapabilities}.`, status: 400 } };
    if (header && !(LEGACY_VERSIONS as readonly string[]).includes(header)) return { problem: unsupported(header) };
    return { era: { modern: false, version: header ?? "2025-03-26" } };
  }
  if (!SUPPORTED_VERSIONS.includes(requested)) return { problem: unsupported(requested) };
  if (header !== requested) return { problem: { code: ERROR.headerMismatch, message: header ? `Header mismatch: MCP-Protocol-Version ${header} stämmer inte med _meta (${requested}).` : "Header mismatch: MCP-Protocol-Version saknas.", status: 400 } };
  // A request that names an older version in `_meta` is served by that version (no initialize is needed: this server keeps no
  // session). Its headers and results are the older version's.
  if (requested !== MODERN_VERSION) return { era: { modern: false, version: requested } };
  const capabilities = metaOf(message)?.[META.clientCapabilities];
  if (!isObject(capabilities)) return { problem: { code: ERROR.invalidParams, message: `_meta saknar ${META.clientCapabilities}.`, status: 400 } };
  const method = headers.get("mcp-method");
  if (method !== message.method) return { problem: { code: ERROR.headerMismatch, message: method ? `Header mismatch: Mcp-Method ${method} stämmer inte med metoden.` : "Header mismatch: Mcp-Method saknas.", status: 400 } };
  const field = typeof message.method === "string" ? NAMED[message.method] : undefined;
  if (field) {
    const raw = headers.get("mcp-name");
    const expected = message.params?.[field];
    if (raw === null) return { problem: { code: ERROR.headerMismatch, message: "Header mismatch: Mcp-Name saknas.", status: 400 } };
    if (decodeHeaderValue(raw) !== (typeof expected === "string" ? expected : null)) return { problem: { code: ERROR.headerMismatch, message: "Header mismatch: Mcp-Name stämmer inte med begäran.", status: 400 } };
  }
  return { era: { modern: true, version: MODERN_VERSION, clientCapabilities: capabilities } };
}

const unsupported = (requested: string): Problem => ({ code: ERROR.unsupportedVersion, message: "Unsupported protocol version", data: { supported: [...SUPPORTED_VERSIONS], requested }, status: 400 });

/** What `initialize` answers: the client's version when we speak it, else our newest handshake version (2025-11-25 lifecycle). */
export const negotiatedLegacyVersion = (requested: unknown) =>
  typeof requested === "string" && (LEGACY_VERSIONS as readonly string[]).includes(requested) ? requested : LEGACY_VERSIONS[0];

/** The methods 2026-07-28 removed or never had here: answered 404 with -32601 (streamable-http § Protocol Version Header). */
export const MODERN_METHODS = new Set(["server/discover", "tools/list", "tools/call", "prompts/list", "prompts/get", "resources/list", "resources/templates/list", "resources/read"]);
export const LEGACY_METHODS = new Set(["initialize", "ping", "tools/list", "tools/call", "prompts/list", "prompts/get", "resources/list", "resources/templates/list", "resources/read"]);

/**
 * Freshness hints (spec server/utilities/caching): required on server/discover, the lists and resources/read in 2026-07-28. Every
 * answer here depends on the key or app (its scopes and the company's switches), so it is "private": never shared between tokens.
 */
export const CACHE = {
  discover: { ttlMs: 300_000, cacheScope: "private" as const },
  list: { ttlMs: 60_000, cacheScope: "private" as const },
  resource: { ttlMs: 300_000, cacheScope: "private" as const },
};

/**
 * A 2026-07-28 result: `resultType` "complete" (basic/index § ResultType, required), the server's identity in `_meta` (SHOULD) and
 * the caching hints where they apply. An older version's result is left as it was.
 */
export function modernResult(value: Record<string, unknown>, serverInfo: Record<string, unknown>, cache?: { ttlMs: number; cacheScope: "public" | "private" }) {
  const meta = isObject(value._meta) ? value._meta : {};
  return { resultType: "complete", ...value, ...(cache ?? {}), _meta: { ...meta, [META.serverInfo]: serverInfo } };
}

/** The tool effects of the shared catalog (lib/tools/catalog.ts). */
export type Effect = "read" | "create" | "update" | "delete";

/**
 * Writes that change nothing more when they are called again with the same input (spec schema ToolAnnotations.idempotentHint:
 * "calling the tool repeatedly with the same arguments will have no additional effect"). Setting fields, archiving, removing a
 * planned activity, Utgår and Återuppta; never a create (two calls make two records) and never report_obstacle (it tells people
 * again). Through MCP a repeated identical call finds the proposal that already waits for Godkänn (lib/mcp/approval.ts).
 */
export const IDEMPOTENT_WRITES: ReadonlySet<string> = new Set([
  "update_task", "update_place", "update_project", "update_customer", "cancel_task", "restore_task", "resolve_obstacle", "archive_project", "delete_planned_activity",
]);

/**
 * The tool's annotations from the catalog (spec schema ToolAnnotations; all are hints, never security): read tools are read-only;
 * a change that removes or overwrites what is there (update, delete) is destructive, a create only adds; idempotent as above.
 * Everything stays inside Workflow (openWorldHint false).
 */
export function toolAnnotations(name: string, title: string, effect: Effect) {
  const read = effect === "read";
  return {
    title,
    readOnlyHint: read,
    destructiveHint: effect === "update" || effect === "delete",
    idempotentHint: read || IDEMPOTENT_WRITES.has(name),
    openWorldHint: false,
  };
}
