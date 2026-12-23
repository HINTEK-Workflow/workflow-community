// Flytt M3 (Integrationsmotorn Del 2, 2026-12-20): the company lookup (SCB) and the address search (Lantmäteriet) are
// definitions run by the integration engine instead of request code of their own. The flyttplan's rule: the old and the new way
// run side by side against the same samples until the answers are the same, and only then the old one is removed.
//
// This is that proof, kept as a test. The OLD code of both is below as it was before the move, changed only so that its fetch can
// be handed in. Every sample is asked the old way and the new way with the same scripted answers, and the test holds that
//   1. the other system is ASKED the same (the address character for character, the sign-in, the body), and
//   2. the caller GETS the same back (the same company, the same address, or the same error in the same words).
// Made-up values only; nothing here reaches SCB or Lantmäteriet.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  ADDRESS_HOSTS, ADDRESS_SCOPE, addressDefinition, addressUrls, createAddressClient, LookupError, type AddressAuth, type AddressEnvironment, type FetchLike,
} from "../lib/geo/address-api";
import { parseAddressChoice, parseAddressCollection, type AddressFeatureCollection } from "../lib/geo/address-parse";
import { ADDRESS_SEARCH_HITS, addressSearchText, isAddressId, parseAddressReferences } from "../lib/geo/address-search";
import { toSweref99Tm } from "../lib/geo/sweref99";
import { parseDefinition } from "../lib/integrations/engine/definition";
import { registerEntries } from "../lib/integrations/engine/register";
import type { RunTransport } from "../lib/integrations/engine/run";

const root = join(__dirname, "..");
const code = (file: string) => readFileSync(join(root, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

type Asked = { url: string; method: string; headers: Record<string, string>; body: string | null };
type Scripted = { status: number; body: unknown; type?: string } | "down";
const COMPARED = ["authorization", "x-api-key", "accept", "content-type"];
/** A scripted service: the answers in turn, and what it was asked (the headers that mean something, lower-cased). */
function scripted(answers: Scripted[]) {
  const asked: Asked[] = [];
  const left = [...answers];
  const next = (url: string, method: string, headers: Record<string, string>, body: unknown) => {
    const lower = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
    asked.push({ url, method, headers: Object.fromEntries(COMPARED.flatMap((name) => (lower[name] !== undefined ? [[name, lower[name]!]] : []))), body: typeof body === "string" ? body : null });
    const answer = left.shift();
    if (!answer || answer === "down") throw new Error("no contact");
    const text = typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body);
    return { status: answer.status, type: answer.type ?? "application/json", text };
  };
  const fetch: FetchLike = async (url, init) => {
    const answer = next(url, init?.method ?? "GET", Object.fromEntries(new Headers(init?.headers).entries()), init?.body);
    // A status that cannot carry a body (the Response class refuses one) is answered without it.
    return new Response([204, 304].includes(answer.status) ? null : answer.text, { status: answer.status, headers: { "content-type": answer.type } });
  };
  const transport: RunTransport = async (target, options) => {
    assert.deepEqual(options.policy, { allowLocal: false }, "the engine's network rule: never the local network");
    const answer = next(target.toString(), options.method ?? "GET", options.headers ?? {}, options.body);
    return { status: answer.status, headers: { "content-type": answer.type }, body: Buffer.from(answer.text) };
  };
  return { asked, fetch, transport };
}
type Outcome = { value: unknown } | { error: { lookup: boolean; message: string } };
const outcomeOf = async (work: () => Promise<unknown>): Promise<Outcome> => {
  try { return { value: await work() }; } catch (error) { return { error: { lookup: error instanceof LookupError, message: (error as Error).message } }; }
};

// ---------------------------------------------------------------- the company lookup (SCB)

type FoundCompany = { name: string; address: string; postalCode: string; city: string };
/** lib/kfid/company-lookup.ts before the move (the part after the key is read). */
async function oldLookupCompany(digits: string, key: string, doFetch: FetchLike): Promise<FoundCompany | null> {
  const SCB_URL = "https://apiafr.scb.se/v1/juridiskaenheter";
  for (const candidate of [`16${digits}`, digits]) {
    try {
      const response = await doFetch(`${SCB_URL}/${candidate}`, { headers: { "X-API-Key": key, accept: "application/json" }, signal: AbortSignal.timeout(5_000) });
      if (response.status === 404) continue;
      if (!response.ok) return null;
      const data = await response.json() as Record<string, unknown> | Record<string, unknown>[];
      const entity = (Array.isArray(data) ? data[0] : data) as { namn?: string; postAdress?: { gatuAdress?: string; postNr?: string; postOrt?: string } } | undefined;
      if (!entity?.namn) continue;
      return { name: String(entity.namn).trim(), address: String(entity.postAdress?.gatuAdress ?? "").trim(), postalCode: String(entity.postAdress?.postNr ?? "").trim(), city: String(entity.postAdress?.postOrt ?? "").trim() };
    } catch { return null; }
  }
  return null;
}

const KEY = "scb-nyckel-0123456789abcdef";
const DIGITS = "5590000005";
const entity = { namn: "  Provbolaget Aktiebolag ", orgNr: `16${DIGITS}`, postAdress: { gatuAdress: "Provgatan 2 C", postNr: "801 82", postOrt: "PROVSTAD" }, juridiskForm: "Aktiebolag", sate: { kommun: "Provkommun" } };
const companySamples: [string, Scripted[]][] = [
  ["found with the century prefix, as an object", [{ status: 200, body: entity }]],
  ["found as a list of one", [{ status: 200, body: [entity] }]],
  ["not found with the prefix, found as written", [{ status: 404, body: {} }, { status: 200, body: entity }]],
  ["not found either way", [{ status: 404, body: {} }, { status: 404, body: {} }]],
  ["no address in the register", [{ status: 200, body: { namn: "Utan Adress AB" } }]],
  ["a postal code written as a number, a part of the address missing", [{ status: 200, body: { namn: "Siffror AB", postAdress: { postNr: 80182, postOrt: "Provstad" } } }]],
  ["an empty name with the prefix, a name as written", [{ status: 200, body: { namn: "" } }, { status: 200, body: entity }]],
  ["an empty list, then nothing", [{ status: 200, body: [] }, { status: 404, body: {} }]],
  ["the key is refused", [{ status: 401, body: { message: "Unauthorized" } }]],
  ["too many questions", [{ status: 429, body: {} }]],
  ["the register has a fault", [{ status: 500, body: "Internal Server Error", type: "text/plain" }]],
  ["an answer that is not JSON", [{ status: 200, body: "<html>underhåll</html>", type: "text/html" }]],
  ["JSON sent without saying so", [{ status: 200, body: entity, type: "text/plain" }]],
  ["no contact", ["down"]],
  ["not found with the prefix, then no contact", [{ status: 404, body: {} }, "down"]],
];

test("the company lookup: the definition asks the register the same and gives the same company as the code it replaced", async () => {
  process.env.DATABASE_URL ??= "postgresql://unused:unused@127.0.0.1:1/kfid_v3_test";
  const { COMPANY_REGISTER_DEFINITION, lookupInRegister } = await import("../lib/kfid/company-lookup");
  for (const [name, answers] of companySamples) {
    const old = scripted(answers);
    const before = await oldLookupCompany(DIGITS, KEY, old.fetch);
    const now = scripted(answers);
    const after = await lookupInRegister(DIGITS, KEY, now.transport);
    assert.deepEqual(now.asked, old.asked, `${name}: the register is asked the same – address, key and Accept`);
    assert.deepEqual(after, before, `${name}: the same company, or none`);
  }
  // What a found company looks like, so "the same" is not two empty answers.
  const found = await lookupInRegister(DIGITS, KEY, scripted([{ status: 200, body: entity }]).transport);
  assert.deepEqual(found, { name: "Provbolaget Aktiebolag", address: "Provgatan 2 C", postalCode: "801 82", city: "PROVSTAD" });
  // The one difference, and it is meant: a field read through the engine is one line (a line break becomes a space) of at most
  // 500 characters, where the old code passed a register's text on as it came.
  const odd = [{ status: 200, body: { namn: "Rad ett\nRad två", postAdress: { gatuAdress: "x".repeat(600) } } }] as Scripted[];
  const viaOld = await oldLookupCompany(DIGITS, KEY, scripted(odd).fetch);
  const viaNew = await lookupInRegister(DIGITS, KEY, scripted(odd).transport);
  assert.deepEqual([viaOld?.name, viaOld?.address.length], ["Rad ett\nRad två", 600]);
  assert.deepEqual([viaNew?.name, viaNew?.address.length], ["Rad ett Rad två", 500]);

  // The definition itself: the engine's own rules, the key only in the sign-in, and only the declared fields read.
  assert.deepEqual(parseDefinition(COMPANY_REGISTER_DEFINITION), { ok: true, definition: COMPANY_REGISTER_DEFINITION });
  assert.equal(new URL(COMPANY_REGISTER_DEFINITION.baseUrl).hostname, "apiafr.scb.se");
  assert.ok(!JSON.stringify(COMPANY_REGISTER_DEFINITION).includes(KEY), "a definition names the field, never the key");
  const asked = scripted([{ status: 200, body: entity }]);
  await lookupInRegister(DIGITS, KEY, asked.transport);
  assert.ok(!asked.asked[0]!.url.includes(KEY), "the key never goes in the address");
  assert.equal(asked.asked[0]!.url, `https://apiafr.scb.se/v1/juridiskaenheter/16${DIGITS}`);
  // The old request code is gone: the lookup has no fetch of its own, and a personal number is still never sent.
  const source = code("lib/kfid/company-lookup.ts");
  assert.ok(!/\bfetch\(/.test(source), "no request code of its own");
  assert.match(source, /if \(!normalizeCompanyOrgNumber\(digits\)\) return null;\s*const key = keyOverride \?\? await centralSecret\("scb\.apiKey"\);\s*if \(!key\) return null;\s*return lookupInRegister\(digits, key\);/);
});

// ---------------------------------------------------------------- the address search (Lantmäteriet)

/** lib/geo/address-api.ts before the move. */
function oldAddressClient(environment: AddressEnvironment, auth: AddressAuth, options: { fetch: FetchLike; tokens: Map<string, { value: string; expiresAt: number }>; now: () => number }) {
  const doFetch = options.fetch;
  const tokens = options.tokens;
  const now = options.now;
  const query = (params: [string, string][]) => params.map(([key, value]) => `${key}=${encodeURIComponent(value).replace(/%2C/gi, ",")}`).join("&");
  const basic = (user: string, password: string) => `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
  const tokenId = auth.kind === "oauth" ? createHash("sha256").update(`${environment}:${auth.key}`).digest("hex") : "";
  async function token() {
    if (auth.kind !== "oauth") throw new LookupError("Ingen API-nyckel.");
    const cached = tokens.get(tokenId);
    if (cached && cached.expiresAt > now()) return cached.value;
    const response = await doFetch(ADDRESS_HOSTS[environment].token, {
      method: "POST",
      headers: { authorization: basic(auth.key, auth.secret), "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: query([["grant_type", "client_credentials"], ["scope", ADDRESS_SCOPE]]),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 400 || response.status === 401 || response.status === 403) throw new LookupError("Lantmäteriet godtar inte API-nyckeln och hemligheten.");
    if (!response.ok) throw new LookupError(`Lantmäteriets inloggning svarade ${response.status}.`);
    const data = await response.json().catch(() => ({})) as { access_token?: string; expires_in?: number };
    if (!data.access_token) throw new LookupError("Lantmäteriets inloggning gav ingen åtkomstnyckel.");
    tokens.set(tokenId, { value: data.access_token, expiresAt: now() + Math.max(30, (data.expires_in ?? 3600) - 60) * 1000 });
    return data.access_token;
  }
  async function get(url: string, retried = false): Promise<unknown> {
    const authorization = auth.kind === "basic" ? basic(auth.user, auth.password) : `Bearer ${await token()}`;
    const response = await doFetch(url, { headers: { authorization, accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (response.status === 401 && auth.kind === "oauth" && !retried) { tokens.delete(tokenId); return get(url, true); }
    if (response.status === 401) { if (auth.kind === "oauth") tokens.delete(tokenId); throw new LookupError(auth.kind === "basic" ? "Lantmäteriet godtar inte användarnamnet och lösenordet." : "Lantmäteriet godtar inte API-nyckeln."); }
    if (response.status === 403) throw new LookupError("Kontot har inte behörighet till Belägenhetsadress Direkt i den här miljön.");
    if (response.status === 404) return null;
    if (response.status === 429) throw new LookupError("Lantmäteriet tar emot för många frågor just nu. Försök om en stund.");
    if (response.status === 400) throw new LookupError("Lantmäteriet tog inte emot frågan.");
    if (!response.ok) throw new LookupError(`Lantmäteriet svarade ${response.status}.`);
    return response.json().catch(() => { throw new LookupError("Lantmäteriets svar gick inte att läsa."); });
  }
  return {
    async nearest(latitude: number, longitude: number) {
      const answer = await get(addressUrls.nearest(environment, latitude, longitude));
      return answer ? parseAddressCollection(answer as AddressFeatureCollection, toSweref99Tm(latitude, longitude)) : null;
    },
    async search(text: string, maxHits = ADDRESS_SEARCH_HITS) {
      const cleaned = addressSearchText(text);
      if (!cleaned) return [];
      return parseAddressReferences(await get(addressUrls.search(environment, cleaned, maxHits)), maxHits);
    },
    async byId(id: string) {
      if (!isAddressId(id)) return null;
      const answer = await get(addressUrls.byId(environment, id));
      return answer ? parseAddressChoice(answer as AddressFeatureCollection) : null;
    },
  };
}

const ID = "4c9326bb-9805-408f-a088-2c12eae724ce";
const POINT = { latitude: 60.6749, longitude: 17.1413 };
const feature = {
  type: "FeatureCollection",
  features: [{
    type: "Feature", id: ID, geometry: { type: "Point", coordinates: [616_500, 6_728_300] },
    properties: {
      objektidentitet: ID,
      adressplatsattribut: { adressplatsbeteckning: { adressplatsnummer: "2", bokstavstillagg: "C", avvikerFranStandarden: false }, adressplatstyp: "Gatuadressplats", postnummer: 80182, postort: "Provstad" },
      adressomrade: { faststalltNamn: "Provgatan", adressomradestyp: "Gatuadressområde", kommundel: { faststalltNamn: "Provdelen", kommun: { kommunkod: "2180", kommunnamn: "Provkommun" } } },
    },
  }],
};
const references = [{ objektidentitet: ID, adress: "Provgatan 2C, 801 82 Provstad", adressomrade: "Provgatan", adressplatsnummer: "2", bokstavstillagg: "C", postnummer: "80182", postort: "Provstad", kommun: "Provkommun" }];
const tokenAnswer = (value: string, seconds = 3600) => ({ status: 200, body: { access_token: value, token_type: "Bearer", expires_in: seconds } }) as Scripted;
const BASIC: AddressAuth = { kind: "basic", user: "geotorget-user", password: "hemligt lösen:ord" };
const OAUTH: AddressAuth = { kind: "oauth", key: "nyckel_0123456789", secret: "hemlighet_abcdef" };
type Client = ReturnType<typeof oldAddressClient>;
type Step = (client: Client) => Promise<unknown>;
const nearest: Step = (client) => client.nearest(POINT.latitude, POINT.longitude);
const search = (text: string, hits?: number): Step => (client) => client.search(text, hits);
const byId: Step = (client) => client.byId(ID);

const addressSamples: [string, AddressEnvironment, AddressAuth, Scripted[], Step[]][] = [
  ["Basic: the nearest address", "production", BASIC, [{ status: 200, body: feature }], [nearest]],
  ["Basic: a search with Swedish letters, a comma and spaces", "production", BASIC, [{ status: 200, body: references }], [search("  Lantmäterig 2,  gävle & co ")]],
  ["Basic: a search with a number of hits of its own", "verification", BASIC, [{ status: 200, body: references }], [search("provgatan 2", 3)]],
  ["Basic: one address by its id", "production", BASIC, [{ status: 200, body: feature }], [byId]],
  ["Basic: the answer said to be GeoJSON", "production", BASIC, [{ status: 200, body: feature, type: "application/geo+json" }], [byId]],
  ["Basic: no address there", "production", BASIC, [{ status: 404, body: { code: 404 } }], [nearest]],
  ["Basic: too short a search asks nothing", "production", BASIC, [], [search("ab")]],
  ["Basic: the sign-in is refused", "production", BASIC, [{ status: 401, body: { fault: "x" } }], [search("provgatan")]],
  ["Basic: no right to the product", "verification", BASIC, [{ status: 403, body: {} }], [nearest]],
  ["Basic: too many questions", "production", BASIC, [{ status: 429, body: {} }], [nearest]],
  ["Basic: the question is refused", "production", BASIC, [{ status: 400, body: { errors: ["adress: Provgatan 2"] } }], [search("provgatan 2")]],
  ["Basic: a fault at Lantmäteriet", "production", BASIC, [{ status: 503, body: "Service Unavailable", type: "text/plain" }], [nearest]],
  ["Basic: an answer that cannot be read", "production", BASIC, [{ status: 200, body: "<html>underhåll</html>", type: "text/html" }], [nearest]],
  ["OAuth: a token, then the call, and the token used again", "verification", OAUTH, [tokenAnswer("token-1"), { status: 200, body: references }, { status: 200, body: feature }], [search("provgatan 2"), byId]],
  ["OAuth: a refused token is fetched again once", "production", OAUTH, [tokenAnswer("token-1"), { status: 401, body: {} }, tokenAnswer("token-2"), { status: 200, body: feature }], [nearest]],
  ["OAuth: refused also with a new token", "production", OAUTH, [tokenAnswer("token-1"), { status: 401, body: {} }, tokenAnswer("token-2"), { status: 401, body: {} }], [nearest]],
  ["OAuth: the key and the secret are refused", "production", OAUTH, [{ status: 401, body: { error: "invalid_client", error_description: "hemlighet_abcdef är fel" } }], [nearest]],
  ["OAuth: the token address has a fault", "production", OAUTH, [{ status: 502, body: "Bad Gateway", type: "text/plain" }], [nearest]],
  ["OAuth: an answer without a token", "production", OAUTH, [{ status: 200, body: { token_type: "Bearer" } }], [nearest]],
  ["OAuth: a token answer that is not JSON", "production", OAUTH, [{ status: 200, body: "ok", type: "text/plain" }], [nearest]],
  ["OAuth: a short-lived token is not used a second time", "production", OAUTH, [tokenAnswer("kort", 20), { status: 200, body: feature }, { status: 200, body: feature }], [byId, byId]],
];

test("the address search: the definition asks Lantmäteriet the same and gives the same address as the code it replaced", async () => {
  for (const [name, environment, auth, answers, steps] of addressSamples) {
    let clock = 1_800_000_000_000;
    const old = scripted(answers);
    const oldClient = oldAddressClient(environment, auth, { fetch: old.fetch, tokens: new Map(), now: () => clock });
    const before: Outcome[] = [];
    for (const step of steps) { before.push(await outcomeOf(() => step(oldClient))); clock += 1_000; }
    clock = 1_800_000_000_000;
    const now = scripted(answers);
    const newClient = createAddressClient(environment, auth, { transport: now.transport, tokens: new Map(), now: () => clock });
    const after: Outcome[] = [];
    for (const step of steps) { after.push(await outcomeOf(() => step(newClient as Client))); clock += 1_000; }
    assert.deepEqual(now.asked, old.asked, `${name}: Lantmäteriet is asked the same – every address, the sign-in and the token request`);
    assert.deepEqual(after, before, `${name}: the same address, or the same error in the same words`);
  }
  // What a found address looks like, so "the same" is not two empty answers; and the addresses are the published ones.
  const asked = scripted([{ status: 200, body: feature }, { status: 200, body: references }, { status: 200, body: feature }]);
  const client = createAddressClient("production", BASIC, { transport: asked.transport, tokens: new Map() });
  const found = await client.nearest(POINT.latitude, POINT.longitude);
  assert.ok(found && found.address === "Provgatan 2C" && found.postalCode === "801 82" && found.city === "Provstad");
  assert.equal((await client.search("Lantmäterig 2, gävle")).length, 1);
  assert.ok(await client.byId(ID));
  assert.deepEqual(asked.asked.map((item) => item.url), [addressUrls.nearest("production", POINT.latitude, POINT.longitude), addressUrls.search("production", "Lantmäterig 2, gävle"), addressUrls.byId("production", ID)]);
  assert.match(asked.asked[0]!.url, /koordinater=\d+(\.\d+)?,\d+(\.\d+)?&/, "the point's comma is sent as it is");
  assert.match(asked.asked[1]!.url, /adress=Lantm%C3%A4terig%202,%20g%C3%A4vle&maxHits=/, "a space is %20, never +");
  // No contact: not a LookupError (the route answers "Lantmäteriet svarade inte"), as before.
  const down = await outcomeOf(() => createAddressClient("production", BASIC, { transport: scripted(["down"]).transport, tokens: new Map() }).nearest(POINT.latitude, POINT.longitude));
  assert.ok("error" in down && !down.error.lookup);
  // Nothing of what Lantmäteriet writes in an error is passed on, also not a secret it repeats.
  const refused = await outcomeOf(() => createAddressClient("production", OAUTH, { transport: scripted([{ status: 401, body: { error_description: "hemlighet_abcdef är fel" } }]).transport, tokens: new Map() }).nearest(POINT.latitude, POINT.longitude));
  assert.ok("error" in refused && !refused.error.message.includes("hemlighet_abcdef"));

  // The definitions: the engine's own rules, public hosts, the secrets only in the sign-in, and not offered to any assistant.
  for (const environment of ["production", "verification"] as const) for (const method of ["basic", "oauth"] as const) {
    const definition = addressDefinition(environment, method);
    assert.deepEqual(parseDefinition(definition), { ok: true, definition }, `${environment} ${method}`);
    assert.equal(definition.baseUrl, ADDRESS_HOSTS[environment].api);
    assert.ok(!JSON.stringify(definition).includes("hemlig"));
    if (definition.auth.type === "oauth2") assert.equal(definition.auth.tokenUrl, ADDRESS_HOSTS[environment].token);
    assert.equal(registerEntries({ key: "x", name: "X" }, definition).every((entry) => entry.returns.fields.length === 0), true, "the answer is read by the parsers; no field is declared for anyone else");
  }
  // The old request code is gone, and system connections are no part of what HINTEGO ai or an app can run.
  const source = code("lib/geo/address-api.ts");
  assert.equal(source.match(/\bfetch\(/g), null, "no request code of its own (a test's fetch is handed in as the engine's transport)");
  assert.match(source, /runSystemOperation\(\{ definition, operationId, values:/);
  for (const file of ["lib/integrations/engine/register-server.ts", "lib/tools/registry-connectors.ts", "lib/integrations/engine/assist.ts"]) assert.ok(!/engine\/system|runSystemOperation|company-lookup|address-api/.test(code(file)), `${file}: never a system connection`);
  const system = code("lib/integrations/engine/system.ts");
  assert.ok(!/prisma|connectorActivation|organizationId/.test(system), "a system connection has no company, no activation and no stored key");
  assert.match(system, /return runOperation\(\{ \.\.\.input, definition: systemDefinition\(input\.definition\) \}\);/, "the engine's own call, under the engine's own network rules");
});
