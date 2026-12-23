import { createHash } from "node:crypto";
import { parseAddressChoice, parseAddressCollection, type AddressFeatureCollection, type AddressProposal } from "./address-parse";
import { ADDRESS_SEARCH_HITS, addressSearchText, isAddressId, parseAddressReferences, type AddressChoice, type AddressSuggestion } from "./address-search";
import { sweref99Query, toSweref99Tm } from "./sweref99";
import type { ConnectorDefinition, ConnectorValues } from "@/lib/integrations/engine/definition";
import type { RunTransport } from "@/lib/integrations/engine/run";
import { runSystemOperation, systemAccessToken, type SystemTokens } from "@/lib/integrations/engine/system";

/**
 * Belägenhetsadress Direkt v4.2 – the calls themselves (2026-10-08, search 2026-10-15), kept apart from the
 * database so the unit tests drive them with a fake fetch. Checked against Lantmäteriet's published interface
 * (OpenAPI belagenhetsadress-4.2.2 and the product's Teknisk beskrivning on Geotorget):
 * - Base addresses: api.lantmateriet.se (production) and api-ver.lantmateriet.se (verification), path
 *   /distribution/produkter/belagenhetsadress/v4.2. JSON is asked for with Accept: application/json.
 * - Sign-in: HTTP Basic with the Geotorget account's user name and password (offered since 2025-02-03), or OAuth 2 client
 *   credentials from the API portal of the same environment, with the scope belagenhetsadress_direkt_v42_read.
 * - GET /punkt?punktSrid&koordinater=<northing>,<easting>&includeData&srid: the address nearest a point (SWEREF 99 only).
 * - GET /referens/fritext?adress&maxHits&splitAdress: references (objektidentitet, the address as a label, its parts)
 *   for a search string of 3–300 characters.
 * - GET /{id}?includeData&srid: one address by its objektidentitet, with the address point.
 * - Errors come as an HTTP status with a Fault body (code, reason, errors); the text is never passed on, since it may
 *   repeat what was typed.
 * Nothing from a question or an answer is logged here.
 */
export const ADDRESS_HOSTS = {
  verification: { api: "https://api-ver.lantmateriet.se/distribution/produkter/belagenhetsadress/v4.2", token: "https://apimanager-ver.lantmateriet.se/oauth2/token" },
  production: { api: "https://api.lantmateriet.se/distribution/produkter/belagenhetsadress/v4.2", token: "https://apimanager.lantmateriet.se/oauth2/token" },
} as const;
export type AddressEnvironment = keyof typeof ADDRESS_HOSTS;
/** The OAuth scope the product's interface names for reading. */
export const ADDRESS_SCOPE = "belagenhetsadress_direkt_v42_read";
/** SWEREF 99 TM, the reference system Workflow asks in and wants answers in. */
const SRID = "3006";

/** The ways to sign in: the map's Geotorget account (Basic), a user name and password of its own (Basic), OAuth keys. */
export type AddressMethod = "map" | "basic" | "oauth";
/**
 * The chosen way to sign in. Before anything is chosen: OAuth keys already saved (all that existed before 2026-10-15) keep
 * working as OAuth; otherwise the map's account when the map has one, else a user name and password of its own.
 */
export function chooseAddressMethod(stored: { method?: AddressMethod; keyCipher?: string; secretCipher?: string }, mapHasSignIn: boolean): AddressMethod {
  return stored.method ?? (stored.keyCipher && stored.secretCipher ? "oauth" : mapHasSignIn ? "map" : "basic");
}

export type AddressAuth ={ kind: "basic"; user: string; password: string } | { kind: "oauth"; key: string; secret: string };
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class LookupError extends Error {}

/** Query values encoded for a URL; commas stay as they are, as in Lantmäteriet's own examples (koordinater=N,E). */
const query = (params: [string, string][]) => params.map(([key, value]) => `${key}=${encodeURIComponent(value).replace(/%2C/gi, ",")}`).join("&");

/** Where each operation is asked, exactly (used by the client and checked by the tests). */
export const addressUrls = {
  nearest: (environment: AddressEnvironment, latitude: number, longitude: number) =>
    `${ADDRESS_HOSTS[environment].api}/punkt?${query([["punktSrid", SRID], ["koordinater", sweref99Query(toSweref99Tm(latitude, longitude))], ["includeData", "basinformation"], ["srid", SRID]])}`,
  search: (environment: AddressEnvironment, text: string, maxHits = ADDRESS_SEARCH_HITS) =>
    `${ADDRESS_HOSTS[environment].api}/referens/fritext?${query([["adress", text], ["maxHits", String(maxHits)], ["splitAdress", "true"]])}`,
  byId: (environment: AddressEnvironment, id: string) =>
    `${ADDRESS_HOSTS[environment].api}/${encodeURIComponent(id)}?${query([["includeData", "basinformation"], ["srid", SRID]])}`,
};

/**
 * Flytt M3 (Integrationsmotorn Del 2, 2026-12-20): the three calls and the sign-in as a definition the integration engine runs
 * (lib/integrations/engine/system.ts), instead of request code of its own. The address, the query of each call and how it signs
 * in (Basic, or OAuth 2 client credentials at the environment's token address) are data here; the engine builds the request,
 * fetches the token and makes the call under its own network rules. The addresses it builds are exactly `addressUrls` above
 * (tests/system-connectors-parity.test.ts holds that, and that the answers are the same as from the code it replaced).
 *
 * What stays code: reading the answer. It is GeoJSON with a point and nested parts, measured against the asked point
 * (./address-parse.ts) – more than a closed mapping of fields should be able to say – so the calls declare no fields and the
 * parsers read the answer as before. The sign-in's values stay central keys (./address-lookup.ts hands them over).
 */
const definitions = new Map<string, ConnectorDefinition>();
export function addressDefinition(environment: AddressEnvironment, method: "basic" | "oauth"): ConnectorDefinition {
  const known = definitions.get(`${environment}:${method}`);
  if (known) return known;
  const read = { effect: "read" as const, record: "none" as const, permission: "admin" };
  const definition: ConnectorDefinition = {
    schemaVersion: 3,
    baseUrl: ADDRESS_HOSTS[environment].api,
    auth: method === "basic" ? { type: "basic", username: "user", password: "password" }
      : { type: "oauth2", grant: "client_credentials", tokenUrl: ADDRESS_HOSTS[environment].token, clientId: "key", clientSecret: "secret", scope: ADDRESS_SCOPE, clientAuth: "basic" },
    fields: method === "basic"
      ? [{ id: "user", label: "Användarnamn", kind: "text", required: true }, { id: "password", label: "Lösenord", kind: "secret", required: true }]
      : [{ id: "key", label: "API-nyckel", kind: "secret", required: true }, { id: "secret", label: "Hemlighet", kind: "secret", required: true }],
    operations: [
      { id: "nearest", name: "Närmaste adress", method: "GET", path: "/punkt", query: { punktSrid: SRID, koordinater: "{{input.coordinates}}", includeData: "basinformation", srid: SRID },
        inputs: [{ id: "coordinates", label: "Punkt (N,E i SWEREF 99 TM)", required: true, type: "text" }], description: "Hämtar adressen närmast en punkt.", ...read, returns: { kind: "record", fields: [] } },
      // The inputs are not marked as required only because this is also the definition's Kontrollera (a GET without required
      // input, the engine's rule); a search without a text is never made (the client asks nothing for less than three characters).
      { id: "search", name: "Sök adress", method: "GET", path: "/referens/fritext", query: { adress: "{{input.text}}", maxHits: "{{input.maxHits}}", splitAdress: "true" },
        inputs: [{ id: "text", label: "Sökord", required: false, type: "text" }, { id: "maxHits", label: "Högst antal träffar", required: false, type: "number" }], description: "Söker adresser på fritext.", ...read, returns: { kind: "list", fields: [] } },
      { id: "by_id", name: "Hämta adress", method: "GET", path: "/{{input.id}}", query: { includeData: "basinformation", srid: SRID },
        inputs: [{ id: "id", label: "Adressens id", required: true, type: "text" }], description: "Hämtar en adress med dess punkt.", ...read, returns: { kind: "record", fields: [] } },
    ],
    testOperation: "search",
    timeoutMs: 10_000,
    maxResponseBytes: 2_000_000,
  };
  definitions.set(`${environment}:${method}`, definition);
  return definition;
}

/** Tokens per environment and key, in memory only until they expire; never stored or logged. */
const sharedTokens: SystemTokens = new Map();
export const clearAddressTokens = () => sharedTokens.clear();

/** A fetch handed in by a test, as the engine's transport: the same request, the answer's bytes. */
const viaFetch = (doFetch: FetchLike): RunTransport => async (target, request) => {
  const response = await doFetch(target.toString(), { method: request.method, headers: request.headers, ...(request.body !== undefined ? { body: request.body as BodyInit } : {}), signal: AbortSignal.timeout(request.timeoutMs ?? 10_000) });
  const headers: Record<string, string> = {};
  response.headers.forEach((value, name) => { headers[name.toLowerCase()] = value; });
  return { status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) };
};
const UNREACHABLE = "Lantmäteriet svarade inte.";

export function createAddressClient(environment: AddressEnvironment, auth: AddressAuth, options: { fetch?: FetchLike; transport?: RunTransport; tokens?: SystemTokens; now?: () => number } = {}) {
  const transport = options.transport ?? (options.fetch ? viaFetch(options.fetch) : undefined);
  const tokens = options.tokens ?? sharedTokens;
  const now = options.now ?? Date.now;
  const definition = addressDefinition(environment, auth.kind);
  const values: ConnectorValues = auth.kind === "basic" ? { settings: { user: auth.user }, secrets: { password: auth.password } } : { settings: {}, secrets: { key: auth.key, secret: auth.secret } };
  const tokenId = auth.kind === "oauth" ? createHash("sha256").update(`${environment}:${auth.key}`).digest("hex") : "";

  async function token() {
    if (auth.kind !== "oauth") throw new LookupError("Ingen API-nyckel.");
    const got = await systemAccessToken({ definition, values, cacheKey: tokenId, transport, tokens, now });
    if (got.ok) return got.token;
    const status = got.result.status;
    if (status === null) throw new Error(UNREACHABLE);
    if (status === 400 || status === 401 || status === 403) throw new LookupError("Lantmäteriet godtar inte API-nyckeln och hemligheten.");
    if (status < 200 || status >= 300) throw new LookupError(`Lantmäteriets inloggning svarade ${status}.`);
    throw new LookupError("Lantmäteriets inloggning gav ingen åtkomstnyckel.");
  }

  /** One call of the definition with the sign-in; null for 404 (no such address). An expired token is fetched again once. */
  async function get(operationId: string, input: Record<string, string>, retried = false): Promise<unknown> {
    const accessToken = auth.kind === "oauth" ? await token() : undefined;
    const result = await runSystemOperation({ definition, operationId, values: { ...values, input, ...(accessToken ? { accessToken } : {}) }, transport, now });
    if (result.status === 401 && auth.kind === "oauth" && !retried) { tokens.delete(tokenId); return get(operationId, input, true); }
    if (result.status === 401) { if (auth.kind === "oauth") tokens.delete(tokenId); throw new LookupError(auth.kind === "basic" ? "Lantmäteriet godtar inte användarnamnet och lösenordet." : "Lantmäteriet godtar inte API-nyckeln."); }
    if (result.status === 403) throw new LookupError("Kontot har inte behörighet till Belägenhetsadress Direkt i den här miljön.");
    if (result.status === 404) return null;
    if (result.status === 429) throw new LookupError("Lantmäteriet tar emot för många frågor just nu. Försök om en stund.");
    if (result.status === 400) throw new LookupError("Lantmäteriet tog inte emot frågan.");
    if (result.status === null) throw new Error(UNREACHABLE);
    if (!result.ok) throw new LookupError(`Lantmäteriet svarade ${result.status}.`);
    if (result.json === undefined) throw new LookupError("Lantmäteriets svar gick inte att läsa.");
    return result.json;
  }

  return {
    /** The address nearest a WGS 84 point, measured from it; null when there is none. */
    async nearest(latitude: number, longitude: number): Promise<AddressProposal | null> {
      const answer = await get("nearest", { coordinates: sweref99Query(toSweref99Tm(latitude, longitude)) });
      return answer ? parseAddressCollection(answer as AddressFeatureCollection, toSweref99Tm(latitude, longitude)) : null;
    },
    /** Suggestions for what is typed; none (and no question) for less than three characters. */
    async search(text: string, maxHits = ADDRESS_SEARCH_HITS): Promise<AddressSuggestion[]> {
      const cleaned = addressSearchText(text);
      if (!cleaned) return [];
      return parseAddressReferences(await get("search", { text: cleaned, maxHits: String(maxHits) }), maxHits);
    },
    /** One address by Lantmäteriet's id, with its point in WGS 84; null when it does not exist. */
    async byId(id: string): Promise<AddressChoice | null> {
      if (!isAddressId(id)) return null;
      const answer = await get("by_id", { id });
      return answer ? parseAddressChoice(answer as AddressFeatureCollection) : null;
    },
  };
}
