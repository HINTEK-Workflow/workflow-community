// MCP 2026-07-28 beside the older versions (#62 etapp 6, verified against https://modelcontextprotocol.io/specification/versioning
// on 2026-12-09): each request is served by the version it names, the headers must match the body, the tools carry their
// annotations from the catalog, and the server answers as the specification asks. Pure rules and the source; the database and
// the HTTP route are tried in tests/mcp-api.browser.cjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  CACHE, decodeHeaderValue, ERROR, IDEMPOTENT_WRITES, LEGACY_VERSIONS, META, MODERN_METHODS, MODERN_VERSION, modernResult, negotiatedLegacyVersion, requestEra,
  SUPPORTED_VERSIONS, toolAnnotations,
} from "../lib/mcp/protocol";
import { TOOL_CATALOG, TOOL_NAMES } from "../lib/tools/catalog";

const headers = (values: Record<string, string>) => ({ get: (name: string) => values[name.toLowerCase()] ?? null });
const modern = (method: string, params: Record<string, unknown> = {}, meta: Record<string, unknown> = {}) =>
  ({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: { [META.protocolVersion]: MODERN_VERSION, [META.clientCapabilities]: {}, ...meta } } });
const modernHeaders = (method: string, extra: Record<string, string> = {}) => headers({ "mcp-protocol-version": MODERN_VERSION, "mcp-method": method, ...extra });

test("the versions: 2026-07-28 first, the three older ones kept", () => {
  assert.equal(MODERN_VERSION, "2026-07-28");
  assert.deepEqual([...LEGACY_VERSIONS], ["2025-11-25", "2025-06-18", "2025-03-26"]);
  assert.deepEqual(SUPPORTED_VERSIONS, ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"]);
  // initialize keeps the old handshake: the client's version when we speak it, else our newest handshake version.
  assert.equal(negotiatedLegacyVersion("2025-06-18"), "2025-06-18");
  assert.equal(negotiatedLegacyVersion("2025-03-26"), "2025-03-26");
  assert.equal(negotiatedLegacyVersion("2026-07-28"), "2025-11-25", "2026-07-28 has no initialize");
  assert.equal(negotiatedLegacyVersion("1900-01-01"), "2025-11-25");
  assert.equal(negotiatedLegacyVersion(undefined), "2025-11-25");
});

test("an older client is served as before: no _meta, its header or none", () => {
  const legacy = { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} };
  assert.deepEqual(requestEra(legacy, headers({})), { era: { modern: false, version: "2025-03-26" } }, "no header: 2025-03-26 (allowed by the transport)");
  assert.deepEqual(requestEra(legacy, headers({ "mcp-protocol-version": "2025-11-25" })), { era: { modern: false, version: "2025-11-25" } });
  assert.deepEqual(requestEra(legacy, headers({ "mcp-protocol-version": "2025-06-18" })), { era: { modern: false, version: "2025-06-18" } });
  const unknown = requestEra(legacy, headers({ "mcp-protocol-version": "2024-01-01" }));
  assert.ok("problem" in unknown && unknown.problem.code === ERROR.unsupportedVersion && unknown.problem.status === 400);
  // A header naming 2026-07-28 on a request without the required _meta is malformed: 400 and -32602.
  const missing = requestEra(legacy, headers({ "mcp-protocol-version": MODERN_VERSION }));
  assert.ok("problem" in missing && missing.problem.code === ERROR.invalidParams && missing.problem.status === 400);
});

test("a 2026-07-28 request: version in _meta and header, client capabilities, Mcp-Method and Mcp-Name", () => {
  const ok = requestEra(modern("tools/list"), modernHeaders("tools/list"));
  assert.ok("era" in ok && ok.era.modern && ok.era.version === MODERN_VERSION);
  const call = modern("tools/call", { name: "search", arguments: { query: "ab" } });
  assert.ok("era" in requestEra(call, modernHeaders("tools/call", { "mcp-name": "search" })));
  // Base64 sentinel for a name outside the safe set (streamable-http § Value Encoding).
  assert.ok("era" in requestEra(call, modernHeaders("tools/call", { "mcp-name": `=?base64?${Buffer.from("search").toString("base64")}?=` })));
  const read = modern("resources/read", { uri: "workflow://kunskap/kunskapspaket" });
  assert.ok("era" in requestEra(read, modernHeaders("resources/read", { "mcp-name": "workflow://kunskap/kunskapspaket" })));

  const problem = (message: ReturnType<typeof modern>, values: Record<string, string>) => { const out = requestEra(message, headers(values)); assert.ok("problem" in out, JSON.stringify(values)); return out.problem; };
  // UnsupportedProtocolVersionError: 400, -32022, our versions listed (basic/versioning § Protocol Version Negotiation).
  const unsupported = problem(modern("tools/list", {}, { [META.protocolVersion]: "1900-01-01" }), { "mcp-protocol-version": "1900-01-01", "mcp-method": "tools/list" });
  assert.equal(unsupported.code, -32022);
  assert.equal(unsupported.status, 400);
  assert.deepEqual(unsupported.data, { supported: [...SUPPORTED_VERSIONS], requested: "1900-01-01" });
  // HeaderMismatch (-32020): the header missing or not the body's.
  assert.equal(problem(modern("tools/list"), { "mcp-method": "tools/list" }).code, -32020);
  assert.equal(problem(modern("tools/list"), { "mcp-protocol-version": "2025-11-25", "mcp-method": "tools/list" }).code, -32020);
  assert.equal(problem(modern("tools/list"), { "mcp-protocol-version": MODERN_VERSION }).code, -32020, "Mcp-Method missing");
  assert.equal(problem(modern("tools/list"), { "mcp-protocol-version": MODERN_VERSION, "mcp-method": "tools/call" }).code, -32020);
  assert.equal(problem(call, { "mcp-protocol-version": MODERN_VERSION, "mcp-method": "tools/call" }).code, -32020, "Mcp-Name missing");
  assert.equal(problem(call, { "mcp-protocol-version": MODERN_VERSION, "mcp-method": "tools/call", "mcp-name": "get_task" }).code, -32020, "Mcp-Name not the body's");
  // clientCapabilities is required: 400 and -32602 (basic/index § _meta).
  const noCapabilities = { jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { [META.protocolVersion]: MODERN_VERSION } } };
  const missing = requestEra(noCapabilities, modernHeaders("tools/list"));
  assert.ok("problem" in missing && missing.problem.code === -32602 && missing.problem.status === 400);
  // An older version named in _meta is served by that version.
  const older = { jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { [META.protocolVersion]: "2025-11-25" } } };
  assert.deepEqual(requestEra(older, headers({ "mcp-protocol-version": "2025-11-25" })), { era: { modern: false, version: "2025-11-25" } });
});

test("header values: Base64 sentinel decoded, a broken one is a mismatch", () => {
  assert.equal(decodeHeaderValue("get_task"), "get_task");
  assert.equal(decodeHeaderValue(`=?base64?${Buffer.from("Hej, världen").toString("base64")}?=`), "Hej, världen");
  assert.equal(decodeHeaderValue("=?base64?***?="), null);
});

test("2026-07-28 results: resultType, the server's identity in _meta, and private caching hints on the lists", () => {
  const server = { name: "hintek-workflow", version: "1.1.0" };
  const listed = modernResult({ tools: [] }, server, CACHE.list);
  assert.equal(listed.resultType, "complete");
  assert.deepEqual(listed._meta, { [META.serverInfo]: server });
  assert.equal(listed.cacheScope, "private", "the tool list depends on the key: never shared between tokens");
  assert.ok((listed.ttlMs ?? -1) >= 0);
  const called = modernResult({ content: [], isError: false }, server);
  assert.equal("ttlMs" in called, false, "tools/call is not cacheable");
  for (const hint of Object.values(CACHE)) assert.equal(hint.cacheScope, "private");
  assert.ok(MODERN_METHODS.has("server/discover"));
  assert.equal(MODERN_METHODS.has("ping"), false, "2026-07-28 removed ping");
  assert.equal(MODERN_METHODS.has("initialize"), false);
  assert.equal(ERROR.legacyResourceNotFound, -32002);
});

test("annotations from the catalog: read-only for reads, destructive for update and delete, idempotent where true", () => {
  for (const name of TOOL_NAMES) {
    const tool = TOOL_CATALOG[name];
    const notes = toolAnnotations(name, tool.title, tool.effect);
    assert.equal(notes.readOnlyHint, tool.effect === "read", name);
    assert.equal(notes.destructiveHint, tool.effect === "update" || tool.effect === "delete", name);
    assert.equal(notes.openWorldHint, false, name);
    assert.equal(notes.title, tool.title);
    if (tool.effect === "create") assert.equal(notes.idempotentHint, false, `${name}: two calls make two records`);
  }
  assert.equal(toolAnnotations("archive_project", "Arkivera projekt", "delete").idempotentHint, true);
  assert.equal(toolAnnotations("update_task", "Ändra uppgift", "update").idempotentHint, true);
  assert.equal(toolAnnotations("report_obstacle", "Rapportera hinder", "update").idempotentHint, false, "it tells people again");
  for (const name of IDEMPOTENT_WRITES) assert.ok(name in TOOL_CATALOG && TOOL_CATALOG[name as keyof typeof TOOL_CATALOG].effect !== "read", name);
});

test("the server: discover, the dual era, 404 for an unknown 2026-07-28 method, no batch in 2026-07-28, -32602 for a missing resource", () => {
  const source = readFileSync("lib/api-handlers/mcp.ts", "utf8");
  assert.match(source, /case "server\/discover":\s+return ok\(\{ supportedVersions: \[\.\.\.SUPPORTED_VERSIONS\], capabilities: capabilities\(\), instructions: instructions\(\) \}, CACHE\.discover\)/);
  assert.match(source, /if \(message\.method === "initialize"\)/, "initialize keeps the older handshake");
  assert.match(source, /status: era\.modern \? 404 : undefined/);
  assert.match(source, /era\.modern \? ERROR\.invalidParams : ERROR\.legacyResourceNotFound/);
  assert.match(source, /tar ett meddelande per anrop, inte en sats/);
  assert.match(source, /Mcp-Method, Mcp-Name/, "the new headers are allowed from a browser client");
  assert.match(source, /outputSchema: MCP_PENDING_OUTPUT_SCHEMA/);
  assert.match(source, /annotations: toolAnnotations\(name, tool\.title, tool\.effect\)/);
});
