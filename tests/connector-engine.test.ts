// Integrationsmotorn (#77, 2026-12-19, "Grunden"): the definition of a connection is validated data, the engine calls only https to
// public addresses (also after the DNS lookup, never following a redirect), with time and size limits, and a secret never leaves the
// sign-in: not in an address, a log line, an error or a preview. Everything here runs without a network or a database; the network
// checks use a stand-in resolver, never a real site.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  buildRequest, ConnectorRequestError, EXAMPLE_DEFINITION, missingFields, parseDefinition, parseSecretChanges, parseSettings, redact, secretForms,
  type ConnectorDefinition,
} from "../lib/integrations/engine/definition";
import { runOperation, type RunTransport } from "../lib/integrations/engine/run";
import { siteRequest, WpError } from "../lib/website/net";
import { libraryAreaStatus } from "../lib/integrations/connection-areas";
import { blockedCall } from "../lib/tools/blocked";
import { ROUTE_GROUPS } from "../lib/tools/route-register";

const root = join(__dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const SECRET = "sk-test-0123456789abcdef";

const base: ConnectorDefinition = {
  schemaVersion: 1,
  baseUrl: "https://api.example.com/v2",
  auth: { type: "bearer", secret: "apiKey" },
  fields: [
    { id: "apiKey", label: "API-nyckel", kind: "secret", required: true },
    { id: "account", label: "Kundnummer", kind: "text", required: true },
  ],
  operations: [
    { id: "check", name: "Kontrollera", method: "GET", path: "/status" },
    { id: "customer", name: "Hämta kund", method: "GET", path: "/accounts/{{settings.account}}/customers/{{input.id}}", query: { lang: "sv" }, inputs: [{ id: "id", label: "Kund", required: true }] },
    { id: "create", name: "Skapa", method: "POST", path: "/orders", headers: { "X-Account": "{{settings.account}}" }, body: { account: "{{settings.account}}", note: "Order {{input.ref}}", lines: [{ qty: 1 }] }, inputs: [{ id: "ref", label: "Referens", required: true }] },
  ],
  testOperation: "check",
};
const values = { settings: { account: "A-17" }, secrets: { apiKey: SECRET } };
const problemsOf = (change: (definition: ConnectorDefinition) => void) => {
  const definition = clone(base);
  change(definition);
  const parsed = parseDefinition(definition);
  return parsed.ok ? [] : parsed.problems;
};

test("a valid definition passes, the generic example too, and it names no real service", () => {
  assert.equal(parseDefinition(base).ok, true);
  assert.equal(parseDefinition(EXAMPLE_DEFINITION).ok, true);
  assert.match(EXAMPLE_DEFINITION.baseUrl, /example\.com/);
});

test("the base address: only https on 443 to a public host, no sign-in, query or fragment", () => {
  for (const address of [
    "http://api.example.com", "https://api.example.com:8443", "https://user:pass@api.example.com", "https://localhost/api", "https://intranet/api",
    "https://printer.local", "https://db.internal", "https://127.0.0.1", "https://10.0.0.5", "https://169.254.169.254/latest", "https://[::1]",
    "https://[::ffff:127.0.0.1]", "https://100.100.100.200", "ftp://api.example.com", "file:///etc/passwd", "https://api.example.com/v1?x=1", "https://api.example.com/#a", "javascript:alert(1)",
  ]) assert.ok(problemsOf((definition) => { definition.baseUrl = address; }).length, address);
});

test("secrets only in the sign-in: never in a path, a query, a header or a body", () => {
  assert.ok(problemsOf((definition) => { definition.operations[0].path = "/status/{{settings.apiKey}}"; }).some((problem) => /hemligt fält/.test(problem)));
  assert.ok(problemsOf((definition) => { definition.operations[0].query = { key: "{{settings.apiKey}}" }; }).some((problem) => /hemligt fält/.test(problem)));
  assert.ok(problemsOf((definition) => { definition.operations[0].headers = { "X-Key": "{{settings.apiKey}}" }; }).some((problem) => /hemligt fält/.test(problem)));
  assert.ok(problemsOf((definition) => { definition.operations[2].body = { token: "{{settings.apiKey}}" }; }).some((problem) => /hemligt fält/.test(problem)));
  assert.ok(problemsOf((definition) => { definition.operations[2].body = { "{{settings.apiKey}}": 1 }; }).some((problem) => /hemligt fält/.test(problem)), "also as a key in the body");
  assert.ok(problemsOf((definition) => { definition.fields.push({ id: "spare", label: "Extra", kind: "secret", required: false }); }).some((problem) => /bara i auth/.test(problem)), "a secret field that auth does not use");
  assert.ok(problemsOf((definition) => { definition.auth = { type: "bearer", secret: "account" }; }).some((problem) => /secret/.test(problem)), "bearer must name a secret field");
  assert.ok(problemsOf((definition) => { definition.operations[0].path = "/x/{{secrets.apiKey}}"; }).some((problem) => /okänt/.test(problem)));
  assert.ok(problemsOf((definition) => { definition.operations[0].path = "/x/{{input.nothing}}"; }).some((problem) => /finns inte/.test(problem)));
});

test("headers that reroute or smuggle a request, paths that walk away, bodies on GET and changing tests are refused", () => {
  for (const name of ["Host", "authorization", "Cookie", "X-Forwarded-For", "Transfer-Encoding", "Content-Length", "X-HTTP-Method-Override"])
    assert.ok(problemsOf((definition) => { definition.operations[0].headers = { [name]: "x" }; }).length, name);
  assert.ok(problemsOf((definition) => { definition.auth = { type: "header", header: "Host", secret: "apiKey" }; }).length);
  assert.ok(problemsOf((definition) => { definition.operations[0].headers = { "X-Note": "a\r\nHost: inner" }; }).length, "no line breaks in a header");
  for (const path of ["status", "//evil.example/x", "/a/../../admin", "/a/%2e%2e/admin", "/a%2fb", "/a?b=1", "/a#b", "/a b", "/a\\b"])
    assert.ok(problemsOf((definition) => { definition.operations[0].path = path; }).length, path);
  assert.ok(problemsOf((definition) => { definition.operations[0].body = { a: 1 }; }).length, "GET has no body");
  assert.ok(problemsOf((definition) => { definition.testOperation = "create"; }).some((problem) => /GET/.test(problem)), "Kontrollera only reads");
  assert.ok(problemsOf((definition) => { definition.testOperation = "customer"; }).some((problem) => /indata/.test(problem)), "Kontrollera needs no input");
  assert.ok(problemsOf((definition) => { definition.testOperation = "missing"; }).length);
  assert.ok(problemsOf((definition) => { definition.operations.push(clone(definition.operations[0])); }).some((problem) => /samma id/.test(problem)));
  assert.ok(problemsOf((definition) => { (definition as unknown as Record<string, unknown>).script = "process.exit()"; }).length, "a closed structure: no extra keys");
  assert.ok(problemsOf((definition) => { (definition.operations[0] as unknown as Record<string, unknown>).transform = "x => x"; }).length);
  assert.ok(problemsOf((definition) => { definition.timeoutMs = 120_000; }).length, "at most 30 seconds");
  assert.ok(problemsOf((definition) => { definition.maxResponseBytes = 50_000_000; }).length, "at most 2 MB");
  assert.equal(parseDefinition({ ...clone(base), fields: [...base.fields, { id: "x".repeat(10), label: "y".repeat(70_000), kind: "text", required: false }] }).ok, false, "too big");
});

test("the request: values encoded, the sign-in from the secret, and never another origin or path", () => {
  const check = buildRequest(base, "check", values);
  assert.equal(check.url.href, "https://api.example.com/v2/status");
  assert.equal(check.headers.authorization, `Bearer ${SECRET}`);
  const customer = buildRequest(base, "customer", { ...values, input: { id: "a/b?c#d" } });
  assert.equal(customer.url.href, "https://api.example.com/v2/accounts/A-17/customers/a%2Fb%3Fc%23d?lang=sv");
  for (const id of ["..", "."]) assert.throws(() => buildRequest(base, "customer", { ...values, input: { id } }), ConnectorRequestError, id);
  assert.throws(() => buildRequest(base, "customer", { ...values, input: {} }), ConnectorRequestError, "a missing input");
  assert.throws(() => buildRequest(base, "customer", { ...values, input: { id: "x\r\nHost: inner" } }), ConnectorRequestError, "no control characters");
  assert.throws(() => buildRequest(base, "check", { settings: values.settings, secrets: {} }), ConnectorRequestError, "a missing key");
  const create = buildRequest(base, "create", { ...values, input: { ref: "\"quoted\"" } });
  assert.equal(create.method, "POST");
  assert.equal(create.headers["x-account"], "A-17");
  assert.equal(create.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(create.body!), { account: "A-17", note: "Order \"quoted\"", lines: [{ qty: 1 }] }, "a value cannot break out of its JSON string");
  const header = clone(base); header.auth = { type: "header", header: "X-Api-Key", secret: "apiKey" };
  assert.equal(buildRequest(header, "check", values).headers["x-api-key"], SECRET);
  assert.equal(buildRequest(header, "check", values).headers.authorization, undefined);
  const basic = clone(base); basic.auth = { type: "basic", username: "account", password: "apiKey" };
  assert.equal(buildRequest(basic, "check", values).headers.authorization, `Basic ${Buffer.from(`A-17:${SECRET}`).toString("base64")}`);
  assert.ok(secretForms(basic, values).includes(Buffer.from(`A-17:${SECRET}`).toString("base64")), "the Basic form is redacted too");
});

test("redaction: every form of a secret is replaced, short values are left alone", () => {
  assert.equal(redact(`echo ${SECRET} and ${SECRET}`, [SECRET]), "echo •••• and ••••");
  assert.equal(redact("abc", ["ab"]), "abc");
});

const answer = (status: number, body: string, headers: Record<string, string> = { "content-type": "application/json" }): RunTransport => async () => ({ status, headers, body: Buffer.from(body) });

test("a run: the status, a short redacted preview, never the request's headers; the limits and the Cloud rule are passed on", async () => {
  let seen: Parameters<RunTransport> | null = null;
  const ok = await runOperation({ definition: base, operationId: "check", values, transport: async (...args) => { seen = args; return { status: 200, headers: { "content-type": "application/json; charset=utf-8" }, body: Buffer.from(`{"ok":true}`) }; } });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.json, { ok: true });
  assert.equal(seen![1].policy?.allowLocal, false, "the engine never allows the local network");
  assert.equal(seen![1].timeoutMs, 15_000);
  assert.equal(seen![1].maxBytes, 512_000);
  assert.ok(!JSON.stringify(ok).includes(SECRET));
  const echoed = await runOperation({ definition: base, operationId: "check", values, transport: answer(200, `{"youSent":"Bearer ${SECRET}"}`) });
  assert.ok(!echoed.preview.includes(SECRET) && echoed.preview.includes("••••"), "an echoed key is not shown");
  assert.equal(echoed.json, undefined, "an answer holding the key is not parsed back");
  const refused = await runOperation({ definition: base, operationId: "check", values, transport: answer(401, "nope") });
  assert.equal(refused.ok, false);
  assert.match(refused.message, /401/);
  const redirect = await runOperation({ definition: base, operationId: "check", values, transport: answer(302, "", { location: "http://169.254.169.254/" }) });
  assert.equal(redirect.ok, false);
  assert.match(redirect.message, /Omdirigeringar följs inte/);
  const expected = clone(base); expected.operations[0].expect = [404];
  assert.equal((await runOperation({ definition: expected, operationId: "check", values, transport: answer(404, "") })).ok, true, "expect decides what is success");
  for (const [code, text] of [["blocked", /publika adresser/], ["timeout", /tidsgränsen/], ["too-large", /för stort/], ["dns", /slås upp/], ["network", /kontakt/]] as const) {
    const failed = await runOperation({ definition: base, operationId: "check", values, transport: async () => { throw new WpError(`inner detail ${SECRET}`, 400, code); } });
    assert.equal(failed.ok, false);
    assert.match(failed.message, text);
    assert.ok(!failed.message.includes(SECRET) && !failed.message.includes("inner detail"), "the inner error is never shown");
  }
  const missing = await runOperation({ definition: base, operationId: "check", values: { settings: {}, secrets: {} }, transport: answer(200, "{}") });
  assert.equal(missing.ok, false, "a missing key stops before any call");
});

test("SSRF through the real guard: a name that resolves to an inner address is refused before connecting, also with the WordPress setting on", async () => {
  const previous = process.env.WEBSITE_ALLOW_LOCAL_ADDRESSES;
  process.env.WEBSITE_ALLOW_LOCAL_ADDRESSES = "true";
  try {
    for (const inner of [["10.1.2.3"],["127.0.0.1"], ["169.254.169.254"], ["::1"], ["::ffff:127.0.0.1"], ["fd00:ec2::254"], ["93.184.216.34", "192.168.1.1"]]) {
      let lookedUp = false;
      const resolver = (_host: string, callback: (error: NodeJS.ErrnoException | null, addresses: { address: string; family: number }[]) => void) => {
        lookedUp = true;
        callback(null, inner.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })));
      };
      const result = await runOperation({ definition: base, operationId: "check", values, transport: (target, options) => siteRequest(target, { ...options, resolver, timeoutMs: 2_000 }) });
      assert.equal(lookedUp, true, inner.join(","));
      assert.equal(result.ok, false, inner.join(","));
      assert.match(result.message, /publika adresser/, `${inner.join(",")}: ${result.message}`);
    }
    // An address in the definition itself is refused before any lookup, whatever the setting.
    const literal = { ...clone(base), baseUrl: "https://10.0.0.1" };
    const refused = await runOperation({ definition: literal, operationId: "check", values, transport: (target, options) => siteRequest(target, { ...options, resolver: () => assert.fail("no lookup") }) });
    assert.match(refused.message, /publika adresser/);
  } finally {
    if (previous === undefined) delete process.env.WEBSITE_ALLOW_LOCAL_ADDRESSES; else process.env.WEBSITE_ALLOW_LOCAL_ADDRESSES = previous;
  }
});

test("the company's values: only the definition's fields, short lines; secrets replaced or removed; what is missing", () => {
  assert.deepEqual(parseSettings(base, { account: "  A-1 " }), { account: "A-1" });
  assert.throws(() => parseSettings(base, { apiKey: "x" }), ConnectorRequestError, "a secret is never a plain setting");
  assert.throws(() => parseSettings(base, { other: "x" }), ConnectorRequestError);
  assert.throws(() => parseSettings(base, { account: "a\nb" }), ConnectorRequestError);
  assert.deepEqual(parseSecretChanges(base, { apiKey: " new " }), { apiKey: "new" });
  assert.deepEqual(parseSecretChanges(base, { apiKey: null }), { apiKey: null });
  assert.deepEqual(parseSecretChanges(base, { apiKey: "" }), {}, "an empty field keeps the stored key");
  assert.throws(() => parseSecretChanges(base, { account: "x" }), ConnectorRequestError, "a text field is no secret");
  assert.deepEqual(missingFields(base, {}, new Set()), ["API-nyckel", "Kundnummer"]);
  assert.deepEqual(missingFields(base, { account: "A" }, new Set(["apiKey"])), []);
});

test("Fler kopplingar's status line", () => {
  const activation = (extra: Partial<{ enabled: boolean; lastTest: { ok: boolean } | null }> = {}) => ({ enabled: true, missing: [], newerVersion: null, lastTest: null, ...extra });
  assert.deepEqual(libraryAreaStatus([]), { state: "off", detail: "Inga kopplingar finns än" });
  assert.deepEqual(libraryAreaStatus([{ name: "A", activation: null }]), { state: "off", detail: "1 koppling finns" });
  assert.deepEqual(libraryAreaStatus([{ name: "A", activation: activation() }, { name: "B", activation: activation({ enabled: false }) }]), { state: "on", detail: "1 koppling påslagen" });
  assert.equal(libraryAreaStatus([{ name: "A", activation: activation({ lastTest: { ok: false } }) }]).state, "action");
  assert.equal(libraryAreaStatus([{ name: "A", retired: true, activation: activation({ enabled: false }) }]).state, "action");
});

test("who: the routes check the session, the company admin or the installation's superadmin, Origin and a fresh sign-in, and refuse keys", () => {
  const company = read("lib/api-handlers/connectors.ts");
  assert.match(company, /requireAdmin\(ctx\)/);
  assert.match(company, /if \(ctx\.integration\) throw new ApiError\(403/);
  assert.match(company, /requireCloudStorage\(ctx\)/);
  assert.match(company, /export async function POST[\s\S]*checkOrigin\(request\)[\s\S]*companyAdmin\(\)/);
  assert.match(company, /requireFreshAuth\(ctx\.user\.id, ctx\.auth\)/, "a key needs a fresh sign-in");
  const owner = read("lib/api-handlers/superadmin-connectors.ts");
  assert.match(owner, /seesServerKeys\(ctx\)/);
  assert.match(owner, /if \(ctx\.integration\) throw new ApiError\(403/);
  assert.match(owner, /export async function POST[\s\S]*checkOrigin\(request\)[\s\S]*owner\(\)/);
  assert.match(owner, /requireFreshAuth\(ctx\.user\.id, ctx\.auth\);\s*\n\s*if \(input\.action === "publish"\)/, "publishing needs a fresh sign-in");
  // The spärrlista and the register: never through Workflow AI, MCP, an API key or an agent.
  assert.equal(ROUTE_GROUPS.connectors, "never");
  for (const method of ["GET", "POST"]) {
    assert.ok(blockedCall(method, "/api/connectors", { action: "save" }), `${method} /api/connectors`);
    assert.ok(blockedCall(method, "/api/superadmin/connectors", { action: "publish" }), `${method} /api/superadmin/connectors`);
  }
});

test("tenant isolation in the store: every read and write of an activation names the company", () => {
  const store = read("lib/integrations/engine/store.ts");
  const calls = [...store.matchAll(/connectorActivation\.(findFirst|findUnique|findMany|updateMany|deleteMany|update|delete)\(\{ where: \{([^}]*)\}/g)];
  assert.ok(calls.length >= 8, `found ${calls.length}`);
  for (const call of calls) {
    // The one exception: pulling a connection back switches it off for every company (the superadmin's act, no company data read).
    if (call[1] === "updateMany" && /templateId, enabled: true/.test(call[2])) continue;
    assert.match(call[2], /organizationId/, `${call[1]}({ where: {${call[2]}} })`);
  }
  assert.doesNotMatch(store, /connectorActivation\.(update|delete)\(/, "only updateMany/deleteMany with the company in the where");
  assert.match(store, /sealCompanyKey\(actor\.organizationId, secretKeyId\(activation\.id, field\)/, "a key is sealed with the company's own data key, bound to activation and field");
  assert.doesNotMatch(store, /console\.(log|info|warn|error)/, "nothing is logged from the engine");
  assert.doesNotMatch(read("lib/integrations/engine/run.ts"), /console\./);
});

test("the migration only adds, freezes published versions and lets a company run only a published one", () => {
  const sql = read("prisma/migrations/20261219300000_connector_engine/migration.sql");
  assert.match(sql, /^-- [\s\S]*\nBEGIN;\n[\s\S]*\nCOMMIT;\n$/);
  assert.doesNotMatch(sql.replace(/--.*$/gm, ""), /\b(DROP|TRUNCATE|DELETE FROM|ALTER TABLE "(?!Connector))/i);
  assert.match(sql, /CREATE TRIGGER "ConnectorTemplateVersion_frozen"/);
  assert.match(sql, /CREATE TRIGGER "ConnectorActivation_published"/);
  assert.match(sql, /"ConnectorTemplateVersion_one_draft" ON "ConnectorTemplateVersion"\("templateId"\) WHERE "status" = 'draft'/);
  assert.match(sql, /REFERENCES "Organization"\("id"\) ON DELETE CASCADE/);
  const schema = read("prisma/schema.prisma");
  for (const model of ["ConnectorTemplate", "ConnectorTemplateVersion", "ConnectorActivation"]) assert.match(schema, new RegExp(`^model ${model} \\{`, "m"));
  assert.match(read("lib/kfid/cloud-export-registry.ts"), /ConnectorActivation: excluded\(/, "the sealed keys are never exported");
});
