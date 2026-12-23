import { z } from "zod";
import { urlProblem } from "@/lib/website/net";
import { workflowPermissionMatrix, type WorkflowPermissionAction, type WorkflowPermissionSubject } from "@/lib/workflow/permissions";
import { RECORD_FIELDS, TRANSFORM_GIVES, TRANSFORMS } from "./mapping";

/**
 * Integrationsmotorn (#77, 2026-12-16 and 2026-12-19, "Grunden"): a connection to another system is data, not code. The
 * superadmin writes a definition – the address, how it signs in, the fields a company fills in and the calls it may make – and the
 * engine runs those calls under fixed rules. The definition is a closed structure validated here: no expressions, no scripts, no
 * regular expressions of its own and no code. Pure, so the server, the pages and the tests read the same rules.
 *
 * - Only https, to the definition's own host: a call's address is the base address plus the call's path, and the result must stay
 *   on the same origin under the same path prefix. The network rules (no inner addresses, also after DNS lookup; no redirects)
 *   are enforced when the call is made (./http.ts).
 * - Secrets only in the sign-in: a field of the kind `secret` can be named by `auth` and nowhere else, so a secret never lands in an
 *   address, a query, a header of its own or a body, and so never in a log line or an error. Placeholders name text fields
 *   (`{{settings.x}}`) or the call's own inputs (`{{input.x}}`).
 * - The test call (Kontrollera) is a GET without required inputs, so checking a connection never changes anything at the other end.
 *
 * Kunskapsregistret (schemaVersion 2, 2026-12-19): every call also describes itself in a closed form – what it does in its
 * own words, whether it reads, creates, changes or removes, the types it takes and gives, which of Workflow's own records it belongs
 * to and the right the person must hold. ./register.ts turns that into the same shape as the tool catalogue (lib/tools/catalog.ts),
 * so the chat, MCP and the search read one list and no connection ever needs AI code of its own. A version 1 definition is still
 * read and run as before (a published version is never changed), but it has no entries in the register.
 *
 * Del 2 (schemaVersion 3, 2026-12-20): everything in version 2, and four things more, all closed and none of them code:
 * - OAuth 2 as a sign-in (`auth.type: "oauth2"`): client credentials, or the code flow with PKCE and renewal. The client secret is
 *   still a secret field named only by `auth`, and the tokens are fetched and sealed on the server (./oauth.ts, ./store.ts).
 * - Fältmappning: a field of the answer can say which of Workflow's own fields it is (`to`) and name ONE fixed conversion
 *   (`transform`); both come from the closed lists in ./mapping.ts.
 * - A search that is asked with POST (`readOnly: true` on a POST whose effect is read). Kontrollera is still always a GET.
 * - Lists in pages (`returns.paging`): a page number, an offset or a cursor the other system hands back, in a fixed form.
 * A version 2 definition is read and run exactly as before; none of the four is allowed in it.
 */

export { CATEGORY_LABEL, CONNECTOR_CATEGORIES, TEMPLATE_KEY, type ConnectorCategory } from "./categories";
/**
 * The version a new definition is written in. Versions 1 (0.99.23) and 2 (0.99.24) are still read and run as they were: a published
 * version is never changed.
 */
export const DEFINITION_SCHEMA_VERSION = 3;
/** The first version whose calls describe themselves (kunskapsregistret). */
export const REGISTER_SCHEMA_VERSION = 2;

/** What a call does at the other end; the same words as the tool catalogue's `effect`. */
export const OPERATION_EFFECTS = ["read", "create", "update", "delete"] as const;
export type OperationEffect = (typeof OPERATION_EFFECTS)[number];
/** Workflow's own records a call can belong to (the common inner model of #77); `none` when it belongs to none of them. */
export const RECORD_KINDS = ["none", "customer", "article", "workOrder", "time", "invoice", "supplier"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];
export const RECORD_LABEL: Record<RecordKind, string> = { none: "Ingen", customer: "Kund", article: "Artikel", workOrder: "Arbetsorder", time: "Tid", invoice: "Faktura", supplier: "Leverantör" };
/** The types a call takes and gives. Closed: no objects of free form and no expressions. */
export const VALUE_TYPES = ["text", "number", "date", "boolean"] as const;
export type ValueType = (typeof VALUE_TYPES)[number];
/** The right a call needs: one of the person's own rights in Workflow (lib/workflow/permissions.ts), or the company's admin. */
export const ADMIN_PERMISSION = "admin";

export const LIMITS = {
  fields: 12,
  operations: 20,
  inputs: 10,
  returnFields: 30,
  description: 300,
  headers: 10,
  query: 20,
  valueLength: 500,
  pathLength: 300,
  bodyBytes: 16_384,
  definitionBytes: 65_536,
  timeoutMs: { min: 1_000, max: 30_000, standard: 15_000 },
  responseBytes: { min: 1_024, max: 2_000_000, standard: 512_000 },
  preview: 2_000,
} as const;

/** Headers the engine sets itself or that could reroute or smuggle a request; a definition can never set them. */
export const FORBIDDEN_HEADERS = new Set([
  "host", "content-length", "transfer-encoding", "connection", "keep-alive", "upgrade", "te", "trailer", "expect", "cookie", "set-cookie",
  "authorization", "proxy-authorization", "proxy-connection", "forwarded", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-real-ip",
  "x-http-method-override", "x-method-override",
]);

const ID = /^[a-z][a-zA-Z0-9_]{0,31}$/;
const OPERATION_ID = /^[a-z][a-z0-9_]{0,39}$/;
const HEADER_NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/;
const PLACEHOLDER = /\{\{\s*([a-z]+)\.([A-Za-z0-9_]+)\s*\}\}/g;
/** Text that is never allowed in a value or a template: line breaks and other control characters (header injection). */
const CONTROL = /[\u0000-\u001f\u007f]/;

const text = (max: number) => z.string().trim().max(max).refine((value) => !CONTROL.test(value), "Texten får inte innehålla radbrytningar eller styrtecken.");
export const OAUTH_GRANTS = ["client_credentials", "authorization_code"] as const;
export type OAuthGrant = (typeof OAUTH_GRANTS)[number];

const field = z.object({
  id: z.string().regex(ID, "Fältets id: en liten bokstav först, sedan bokstäver, siffror eller _ (högst 32 tecken)."),
  label: text(60).min(1, "Fältet behöver ett namn."),
  kind: z.enum(["text", "secret"]),
  required: z.boolean().default(true),
  help: text(200).optional(),
  placeholder: text(80).optional(),
}).strict();

const auth = z.discriminatedUnion("type", [
  z.object({ type: z.literal("none") }).strict(),
  z.object({ type: z.literal("bearer"), secret: z.string() }).strict(),
  z.object({ type: z.literal("header"), header: z.string().regex(HEADER_NAME, "Huvudets namn får bara ha bokstäver, siffror och -."), secret: z.string() }).strict(),
  z.object({ type: z.literal("basic"), username: z.string(), password: z.string() }).strict(),
  // OAuth 2 (schemaVersion 3). client_credentials: the server fetches a token with the company's client id and secret.
  // authorization_code: the company's admin signs in at the other system once (PKCE, S256), and the server renews the token.
  // `clientAuth`: how the client signs in at the token address – a Basic header (the standard's first choice) or in the form.
  z.object({
    type: z.literal("oauth2"), grant: z.enum(OAUTH_GRANTS),
    tokenUrl: z.string().max(300), authorizeUrl: z.string().max(300).optional(),
    clientId: z.string(), clientSecret: z.string(),
    scope: text(300).optional(), audience: text(200).optional(),
    clientAuth: z.enum(["basic", "body"]).default("basic"),
  }).strict(),
]);

const input = z.object({
  id: z.string().regex(ID, "Indatats id: en liten bokstav först."), label: text(60).min(1), required: z.boolean().default(true),
  /** Kunskapsregistret (schemaVersion 2): the type the value must have, and what it is in a few words. */
  type: z.enum(VALUE_TYPES).optional(),
  description: text(200).optional(),
}).strict();

/** A field of the answer: where it is (names with dots between, never an expression), what it is called and its type. */
const RETURN_PATH = /^[A-Za-z_][A-Za-z0-9_]{0,39}(\.[A-Za-z_][A-Za-z0-9_]{0,39}){0,5}$/;
const PARAM_NAME = /^[A-Za-z_][A-Za-z0-9_.-]{0,39}$/;
const returns = z.object({
  /** One record, a list of records, or nothing worth reading (a change that only answers with a status). */
  kind: z.enum(["record", "list", "none"]),
  /** For a list: where the rows are in the answer; left out when the answer itself is the list. */
  rows: z.string().regex(RETURN_PATH, "Sökvägen till raderna: namn med punkt emellan.").optional(),
  fields: z.array(z.object({
    path: z.string().regex(RETURN_PATH, "Fältets sökväg: namn med punkt emellan."), label: text(60).min(1), type: z.enum(VALUE_TYPES),
    // Fältmappning (schemaVersion 3): which of Workflow's own fields this is, and one fixed conversion (./mapping.ts).
    to: z.string().regex(/^[a-z][A-Za-z]{0,39}$/, "Workflows fält: ett namn ur listan för postens sort.").optional(),
    transform: z.enum(TRANSFORMS).optional(),
  }).strict()).max(LIMITS.returnFields),
  /**
   * Listor i sidor (schemaVersion 3): how the next page of a list is asked for. `page`: a page number that counts up from `start`.
   * `offset`: how many rows to skip, counted up by `size` rows a page. `cursor`: a value the answer hands back at `next`, sent with
   * the next question. The value goes in the query, or at the top of the body for a search asked with POST.
   */
  paging: z.discriminatedUnion("type", [
    z.object({ type: z.literal("page"), param: z.string().regex(PARAM_NAME, "Parameterns namn: bokstäver, siffror, _ . och -."), in: z.enum(["query", "body"]).default("query"), start: z.number().int().min(0).max(1).default(1) }).strict(),
    z.object({ type: z.literal("offset"), param: z.string().regex(PARAM_NAME, "Parameterns namn: bokstäver, siffror, _ . och -."), in: z.enum(["query", "body"]).default("query"), size: z.number().int().min(1).max(500) }).strict(),
    z.object({ type: z.literal("cursor"), param: z.string().regex(PARAM_NAME, "Parameterns namn: bokstäver, siffror, _ . och -."), in: z.enum(["query", "body"]).default("query"), next: z.string().regex(RETURN_PATH, "Sökvägen till nästa markör: namn med punkt emellan.") }).strict(),
  ]).optional(),
}).strict();

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
const json: z.ZodType<Json> = z.lazy(() => z.union([z.string().max(LIMITS.valueLength * 4), z.number().finite(), z.boolean(), z.null(), z.array(json).max(100), z.record(z.string().max(64), json)]));

const operation = z.object({
  id: z.string().regex(OPERATION_ID, "Anropets id: små bokstäver, siffror och _."),
  name: text(60).min(1, "Anropet behöver ett namn."),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  path: z.string().max(LIMITS.pathLength),
  query: z.record(z.string().min(1).max(64), z.string().max(LIMITS.valueLength)).optional(),
  headers: z.record(z.string(), z.string().max(LIMITS.valueLength)).optional(),
  body: json.optional(),
  inputs: z.array(input).max(LIMITS.inputs).optional(),
  /** The answers that count as success; default every 2xx. */
  expect: z.array(z.number().int().min(100).max(599)).min(1).max(10).optional(),
  // ---- Kunskapsregistret (schemaVersion 2): all five are required there and none is allowed in version 1. ----
  /** What the call does, in plain words, for the person and for the register. */
  description: text(LIMITS.description).min(1, "Beskriv vad anropet gör.").optional(),
  effect: z.enum(OPERATION_EFFECTS).optional(),
  record: z.enum(RECORD_KINDS).optional(),
  /** The right the person must hold: a grant such as customers:read, or admin. */
  permission: z.string().max(40).optional(),
  returns: returns.optional(),
  /** schemaVersion 3: a POST that only reads (a search). Said outright, so a call that changes something never passes as a read by mistake. */
  readOnly: z.literal(true).optional(),
}).strict();

const definitionShape = z.object({
  schemaVersion: z.union([z.literal(1), z.literal(2), z.literal(DEFINITION_SCHEMA_VERSION)]),
  baseUrl: z.string().max(200),
  auth,
  fields: z.array(field).max(LIMITS.fields),
  operations: z.array(operation).min(1, "Kopplingen behöver minst ett anrop.").max(LIMITS.operations),
  /** The call Kontrollera makes. */
  testOperation: z.string(),
  timeoutMs: z.number().int().min(LIMITS.timeoutMs.min).max(LIMITS.timeoutMs.max).optional(),
  maxResponseBytes: z.number().int().min(LIMITS.responseBytes.min).max(LIMITS.responseBytes.max).optional(),
}).strict();

export type ConnectorDefinition = z.infer<typeof definitionShape>;
export type ConnectorField = z.infer<typeof field>;
export type ConnectorOperation = z.infer<typeof operation>;
export type ConnectorAuth = z.infer<typeof auth>;
export type ConnectorInput = z.infer<typeof input>;
export type ConnectorReturns = z.infer<typeof returns>;

/** Why a right may not be named by a call, or null: admin, or a grant that exists in Workflow's own matrix. */
export function permissionProblem(value: string): string | null {
  if (value === ADMIN_PERMISSION) return null;
  const [subject, action, ...rest] = value.split(":");
  const actions = (workflowPermissionMatrix as Record<string, readonly string[] | undefined>)[subject];
  if (rest.length || !actions || !actions.includes(action)) return "Behörigheten finns inte i Workflow. Skriv till exempel customers:read, quotes:edit eller admin.";
  return null;
}
/** The grant a call names, split; null for admin. Only for a value that passed permissionProblem. */
export function permissionGrant(value: string): { subject: WorkflowPermissionSubject; action: WorkflowPermissionAction } | null {
  if (value === ADMIN_PERMISSION) return null;
  const [subject, action] = value.split(":");
  return { subject: subject as WorkflowPermissionSubject, action: action as WorkflowPermissionAction };
}
const REGISTER_KEYS = ["description", "effect", "record", "permission", "returns"] as const;

/** The placeholders in a text: [scope, name]. */
export function placeholders(value: string): [string, string][] {
  return [...value.matchAll(PLACEHOLDER)].map((match) => [match[1], match[2]]);
}
function jsonStrings(value: Json | undefined, out: string[] = [], keys = false): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((item) => jsonStrings(item, out, keys));
  else if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) { if (keys) out.push(key); jsonStrings(item, out, keys); }
  return out;
}

/** Why a base address may not be used, or null: https on 443, no sign-in, query or fragment in it, a public host. */
export function baseUrlProblem(value: string): string | null {
  const problem = urlProblem(value, { allowLocal: false });
  if (problem) return problem.replace(/Webbplatsen pekar/, "Adressen pekar").replace(/Bara publika webbplatser kan kopplas\./, "Bara publika adresser kan användas.");
  const url = new URL(value);
  if (url.search || url.hash) return "Grundadressen får inte ha frågetecken eller #.";
  return null;
}

/**
 * Why an OAuth 2 address (the token address, the sign-in address) may not be used, or null. The same rule as the base address: https
 * on 443 to a public host, no sign-in, query or fragment in it. It may be another host than the base address – the sign-in often is.
 */
export function endpointProblem(value: string): string | null {
  const problem = baseUrlProblem(value);
  if (problem) return problem.replace(/^Grundadressen/, "Adressen");
  return CONTROL.test(value) || /\s/.test(value) ? "Adressen får inte ha mellanslag eller styrtecken." : null;
}

/** Why a call's path may not be used, or null: it starts with /, stays under the base address and has no query or fragment of its own. */
export function pathProblem(path: string): string | null {
  if (!path.startsWith("/")) return "Sökvägen måste börja med /.";
  if (path.startsWith("//") || /\\/.test(path)) return "Sökvägen får inte börja med // eller innehålla \\.";
  if (/[?#]/.test(path)) return "Sökvägen får inte ha ? eller #. Lägg frågan under query.";
  if (CONTROL.test(path) || /\s/.test(path)) return "Sökvägen får inte ha mellanslag eller styrtecken.";
  const segments = path.replace(PLACEHOLDER, "x").split("/");
  if (segments.some((segment) => segment === ".." || segment === "." || /%2e/i.test(segment) || /%2f/i.test(segment))) return "Sökvägen får inte gå uppåt (..).";
  return null;
}

/**
 * Validates a definition and returns it, or the problems in plain Swedish. Also checks what zod cannot: unique ids, that the sign-in
 * names secret fields, that placeholders name text fields or the call's inputs, forbidden headers, body only where it belongs, and the
 * test call. A definition that passes here is the only kind stored.
 */
export function parseDefinition(value: unknown): { ok: true; definition: ConnectorDefinition } | { ok: false; problems: string[] } {
  let size = 0;
  try { size = Buffer.byteLength(JSON.stringify(value) ?? "", "utf8"); } catch { return { ok: false, problems: ["Definitionen kan inte läsas."] }; }
  if (size > LIMITS.definitionBytes) return { ok: false, problems: [`Definitionen är för stor (högst ${LIMITS.definitionBytes / 1024} kB).`] };
  const parsed = definitionShape.safeParse(value);
  if (!parsed.success) return { ok: false, problems: parsed.error.issues.slice(0, 10).map((issue) => `${issue.path.join(".") || "definitionen"}: ${issue.message}`) };
  const definition = parsed.data;
  const problems: string[] = [];
  const base = baseUrlProblem(definition.baseUrl);
  if (base) problems.push(`baseUrl: ${base}`);

  const fieldIds = definition.fields.map((item) => item.id);
  if (new Set(fieldIds).size !== fieldIds.length) problems.push("fields: två fält har samma id.");
  const kindOf = new Map(definition.fields.map((item) => [item.id, item.kind]));
  const secretRef = (name: string, where: string) => {
    if (kindOf.get(name) !== "secret") problems.push(`auth.${where}: måste peka på ett fält av typen secret.`);
  };
  const auth = definition.auth;
  if (auth.type === "bearer" || auth.type === "header") secretRef(auth.secret, "secret");
  if (auth.type === "header" && FORBIDDEN_HEADERS.has(auth.header.toLowerCase())) problems.push(`auth.header: ${auth.header} får inte användas.`);
  if (auth.type === "basic") {
    if (!kindOf.has(auth.username)) problems.push("auth.username: måste peka på ett fält.");
    secretRef(auth.password, "password");
  }
  if (auth.type === "oauth2") {
    if (definition.schemaVersion < 3) problems.push("auth.type: oauth2 kräver schemaVersion 3.");
    if (!kindOf.has(auth.clientId)) problems.push("auth.clientId: måste peka på ett fält.");
    secretRef(auth.clientSecret, "clientSecret");
    const token = endpointProblem(auth.tokenUrl);
    if (token) problems.push(`auth.tokenUrl: ${token}`);
    if (auth.grant === "authorization_code") {
      const authorize = auth.authorizeUrl ? endpointProblem(auth.authorizeUrl) : "Kodflödet behöver adressen där personen loggar in (authorizeUrl).";
      if (authorize) problems.push(`auth.authorizeUrl: ${authorize}`);
    } else if (auth.authorizeUrl !== undefined) problems.push("auth.authorizeUrl: bara för kodflödet (authorization_code).");
  }
  const usedByAuth = new Set(auth.type === "none" ? [] : auth.type === "basic" ? [auth.username, auth.password] : auth.type === "oauth2" ? [auth.clientId, auth.clientSecret] : [auth.secret]);
  for (const item of definition.fields) if (item.kind === "secret" && !usedByAuth.has(item.id)) problems.push(`fields.${item.id}: ett hemligt fält används bara i auth.`);

  const operationIds = definition.operations.map((item) => item.id);
  if (new Set(operationIds).size !== operationIds.length) problems.push("operations: två anrop har samma id.");
  for (const op of definition.operations) {
    const where = `operations.${op.id}`;
    const path = pathProblem(op.path);
    if (path) problems.push(`${where}.path: ${path}`);
    const inputIds = (op.inputs ?? []).map((item) => item.id);
    if (new Set(inputIds).size !== inputIds.length) problems.push(`${where}.inputs: två indata har samma id.`);
    if (Object.keys(op.query ?? {}).length > LIMITS.query) problems.push(`${where}.query: högst ${LIMITS.query} parametrar.`);
    const headers = Object.keys(op.headers ?? {});
    if (headers.length > LIMITS.headers) problems.push(`${where}.headers: högst ${LIMITS.headers} huvuden.`);
    for (const name of headers) {
      if (!HEADER_NAME.test(name)) problems.push(`${where}.headers: ${name.slice(0, 40)} är inget giltigt namn.`);
      else if (FORBIDDEN_HEADERS.has(name.toLowerCase())) problems.push(`${where}.headers: ${name} får inte sättas.`);
    }
    if (op.body !== undefined && (op.method === "GET" || op.method === "DELETE")) problems.push(`${where}.body: ${op.method} har ingen kropp.`);
    if (op.body !== undefined && Buffer.byteLength(JSON.stringify(op.body), "utf8") > LIMITS.bodyBytes) problems.push(`${where}.body: för stor.`);
    // Kunskapsregistret: version 2 describes every call; version 1 has none of it, so a stored version 1 stays exactly what it was.
    if (definition.schemaVersion === 1) {
      if (REGISTER_KEYS.some((key) => op[key] !== undefined) || (op.inputs ?? []).some((item) => item.type !== undefined || item.description !== undefined))
        problems.push(`${where}: beskrivningen av anropet (description, effect, record, permission, returns och indatats type) kräver schemaVersion 2.`);
    } else {
      const v3 = definition.schemaVersion >= 3;
      for (const key of REGISTER_KEYS) if (op[key] === undefined) problems.push(`${where}.${key}: krävs i schemaVersion ${definition.schemaVersion}.`);
      // What the call says it does must match how it is made, so a call that changes something can never pass as a read. A search
      // asked with POST (schemaVersion 3) must say so itself (readOnly) and must give an answer to read.
      if (op.effect === "read" && op.method !== "GET") {
        if (!v3 || op.method !== "POST") problems.push(`${where}.effect: ett anrop som läser (read) måste vara GET${v3 ? ", eller POST med readOnly: true för en sökning" : ""}.`);
        else if (!op.readOnly) problems.push(`${where}.readOnly: ett anrop som läser med POST (en sökning) måste säga det med readOnly: true.`);
        else if (op.returns?.kind === "none") problems.push(`${where}.returns: en sökning med POST måste lämna ett svar (record eller list).`);
      }
      if (op.readOnly && !(v3 && op.method === "POST" && op.effect === "read")) problems.push(`${where}.readOnly: bara för ett POST-anrop som läser, i schemaVersion 3.`);
      if (op.effect && op.effect !== "read" && op.method === "GET") problems.push(`${where}.effect: ett GET-anrop läser (read).`);
      if (op.method === "DELETE" && op.effect && op.effect !== "delete") problems.push(`${where}.effect: ett DELETE-anrop tar bort (delete).`);
      if (op.permission !== undefined) {
        const problem = permissionProblem(op.permission);
        if (problem) problems.push(`${where}.permission: ${problem}`);
        // A change at the other end needs more than a right to read.
        else if (op.effect && op.effect !== "read" && permissionGrant(op.permission)?.action === "read") problems.push(`${where}.permission: ett anrop som ändrar något kräver mer än en läsrätt.`);
      }
      if (op.returns) {
        const paths = op.returns.fields.map((item) => item.path);
        if (new Set(paths).size !== paths.length) problems.push(`${where}.returns: två fält har samma sökväg.`);
        if (op.returns.kind === "none" && (op.returns.fields.length || op.returns.rows)) problems.push(`${where}.returns: none har inga fält.`);
        if (op.returns.kind !== "list" && op.returns.rows) problems.push(`${where}.returns.rows: bara för en lista.`);
        // Fältmappning and lists in pages (schemaVersion 3): only names and conversions from the closed lists (./mapping.ts).
        const mapped = op.returns.fields.filter((item) => item.to !== undefined || item.transform !== undefined);
        if (!v3 && (mapped.length || op.returns.paging)) problems.push(`${where}.returns: fältmappning (to, transform) och sidor (paging) kräver schemaVersion 3.`);
        if (v3) {
          const known = RECORD_FIELDS[op.record ?? "none"];
          const targets = op.returns.fields.flatMap((item) => (item.to ? [item.to] : []));
          if (new Set(targets).size !== targets.length) problems.push(`${where}.returns: två fält pekar på samma fält i Workflow.`);
          for (const item of op.returns.fields) {
            if (item.transform && TRANSFORM_GIVES[item.transform] !== item.type) problems.push(`${where}.returns.${item.path}: omvandlingen ${item.transform} ger ${TRANSFORM_GIVES[item.transform]}, inte ${item.type}.`);
            if (item.to === undefined) continue;
            const target = known[item.to];
            if (!target) problems.push(`${where}.returns.${item.path}: ${item.to} finns inte bland Workflows fält för ${RECORD_LABEL[op.record ?? "none"].toLowerCase()}${Object.keys(known).length ? ` (${Object.keys(known).join(", ")})` : " – välj först vilken post anropet hör till (record)"}.`);
            else if (target.type !== item.type) problems.push(`${where}.returns.${item.path}: ${item.to} är ${target.type} i Workflow, inte ${item.type}.`);
          }
          const paging = op.returns.paging;
          if (paging) {
            if (op.returns.kind !== "list" || op.effect !== "read") problems.push(`${where}.returns.paging: bara för ett anrop som läser en lista.`);
            if (paging.in === "body" && (op.method !== "POST" || (op.body !== undefined && (op.body === null || typeof op.body !== "object" || Array.isArray(op.body))))) problems.push(`${where}.returns.paging: in: body kräver ett POST-anrop vars kropp är ett objekt.`);
            if (paging.in === "query" && Object.keys(op.query ?? {}).includes(paging.param)) problems.push(`${where}.returns.paging: ${paging.param} sätts av sidorna och får inte också stå under query.`);
          }
        }
      }
    }
    const templates = [op.path, ...Object.keys(op.query ?? {}), ...Object.values(op.query ?? {}), ...Object.values(op.headers ?? {}), ...jsonStrings(op.body, [], true)];
    for (const template of templates) {
      if (CONTROL.test(template)) problems.push(`${where}: styrtecken är inte tillåtna.`);
      for (const [scope, name] of placeholders(template)) {
        if (scope === "settings") {
          const kind = kindOf.get(name);
          if (!kind) problems.push(`${where}: {{settings.${name}}} finns inte bland fälten.`);
          else if (kind === "secret") problems.push(`${where}: ett hemligt fält ({{settings.${name}}}) får bara användas i auth.`);
        } else if (scope === "input") {
          if (!inputIds.includes(name)) problems.push(`${where}: {{input.${name}}} finns inte bland anropets indata.`);
        } else problems.push(`${where}: {{${scope}.${name}}} är okänt. Använd settings eller input.`);
      }
    }
  }
  const test = definition.operations.find((op) => op.id === definition.testOperation);
  if (!test) problems.push("testOperation: anropet finns inte.");
  else {
    if (test.method !== "GET") problems.push("testOperation: Kontrollera får bara läsa (GET).");
    if ((test.inputs ?? []).some((item) => item.required)) problems.push("testOperation: Kontrollera kan inte ha indata som krävs.");
  }
  return problems.length ? { ok: false, problems: [...new Set(problems)].slice(0, 20) } : { ok: true, definition };
}

/**
 * The values a call is made with: the company's text fields and secrets, and the call's own inputs. `accessToken`: the OAuth 2
 * token of the moment, fetched and opened on the server for this call only (./oauth.ts) – a secret like the others.
 */
export type ConnectorValues = { settings: Record<string, string>; secrets: Record<string, string>; input?: Record<string, string>; accessToken?: string };
/** The value that asks for one page of a list (returns.paging): set by the engine, never by a definition's own template. */
export type PageValue = { param: string; in: "query" | "body"; value: string | number };
export type BuiltRequest = { url: URL; method: ConnectorOperation["method"]; headers: Record<string, string>; body?: string };

export class ConnectorRequestError extends Error {
  constructor(message: string) { super(message); this.name = "ConnectorRequestError"; }
}

const valueOf = (scope: string, name: string, values: ConnectorValues) => {
  const value = scope === "settings" ? values.settings[name] : values.input?.[name];
  if (value === undefined || value === "") throw new ConnectorRequestError(scope === "settings" ? `Fältet ${name} är inte ifyllt.` : `Indata ${name} saknas.`);
  if (value.length > LIMITS.valueLength || CONTROL.test(value)) throw new ConnectorRequestError(`Värdet för ${name} är för långt eller har styrtecken.`);
  return value;
};
const fill = (template: string, values: ConnectorValues, encode: (value: string) => string = (value) => value) =>
  template.replace(PLACEHOLDER, (_whole, scope: string, name: string) => encode(valueOf(scope, name, values)));
/** A value inside a path segment: encoded, and never a dot segment that would walk to another resource. */
const pathValue = (value: string) => {
  if (value === "." || value === "..") throw new ConnectorRequestError("Ett värde i sökvägen får inte vara . eller ..");
  return encodeURIComponent(value);
};
/** A name or a value in the query: percent-encoded, a comma left as it is. */
const queryValue = (value: string) => encodeURIComponent(value).replace(/%2C/gi, ",");
/** A body value that is one input and nothing else: `"{{input.quantity}}"`. */
const WHOLE_INPUT = /^\{\{\s*input\.([A-Za-z0-9_]+)\s*\}\}$/;
/**
 * The body with its placeholders filled in. A value that is exactly one input of the type number or boolean (schemaVersion 2) is
 * sent as that type, so another system gets `5` and `true` and not the texts "5" and "true". Everything else is text, as before.
 */
function fillJson(value: Json, values: ConnectorValues, types: ReadonlyMap<string, ValueType | undefined>): Json {
  if (typeof value === "string") {
    const whole = WHOLE_INPUT.exec(value);
    const type = whole ? types.get(whole[1]) : undefined;
    if (whole && (type === "number" || type === "boolean")) {
      const filled = valueOf("input", whole[1], values);
      if (type === "boolean") { if (filled !== "true" && filled !== "false") throw new ConnectorRequestError(`Indata ${whole[1]} ska vara ja eller nej.`); return filled === "true"; }
      const number = Number(filled);
      if (!Number.isFinite(number)) throw new ConnectorRequestError(`Indata ${whole[1]} ska vara ett tal.`);
      return number;
    }
    return fill(value, values);
  }
  if (Array.isArray(value)) return value.map((item) => fillJson(item, values, types));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [fill(key, values), fillJson(item, values, types)]));
  return value;
}

/**
 * The request one call makes, built from the definition and the values. Pure. Throws ConnectorRequestError when a value is missing,
 * or when the address would leave the definition's own origin and path (the values are encoded, so this is a second guard).
 */
export function buildRequest(definition: ConnectorDefinition, operationId: string, values: ConnectorValues, page?: PageValue): BuiltRequest {
  const op = definition.operations.find((item) => item.id === operationId);
  if (!op) throw new ConnectorRequestError("Anropet finns inte i kopplingen.");
  const base = new URL(definition.baseUrl);
  const prefix = base.pathname.replace(/\/+$/, "");
  const url = new URL(base.origin);
  url.pathname = `${prefix}${fill(op.path, values, pathValue)}`;
  // The query, percent-encoded value by value (a space is %20, which every system reads; "+" is read as a space only by some).
  // A comma is sent as it is: it has no meaning of its own in a query, and many systems write lists and points so.
  const pairs = Object.entries(op.query ?? {}).map(([name, template]) => [fill(name, values), fill(template, values)] as [string, string]);
  if (page?.in === "query") pairs.push([page.param, String(page.value)]);
  if (pairs.length) url.search = `?${pairs.map(([name, value]) => `${queryValue(name)}=${queryValue(value)}`).join("&")}`;
  if (url.origin !== base.origin || !(url.pathname === prefix || url.pathname.startsWith(`${prefix}/`)) || url.pathname.split("/").some((segment) => segment === ".." || segment === "."))
    throw new ConnectorRequestError("Anropet skulle lämna kopplingens adress.");
  const headers: Record<string, string> = { accept: "application/json" };
  for (const [name, template] of Object.entries(op.headers ?? {})) headers[name.toLowerCase()] = fill(template, values);
  const secret = (name: string) => {
    const value = values.secrets[name];
    if (!value) throw new ConnectorRequestError("En nyckel saknas. Fyll i den och spara först.");
    if (CONTROL.test(value)) throw new ConnectorRequestError("Nyckeln har otillåtna tecken.");
    return value;
  };
  const auth = definition.auth;
  if (auth.type === "bearer") headers.authorization = `Bearer ${secret(auth.secret)}`;
  else if (auth.type === "header") headers[auth.header.toLowerCase()] = secret(auth.secret);
  else if (auth.type === "basic") {
    const user = definition.fields.find((item) => item.id === auth.username)?.kind === "secret" ? secret(auth.username) : valueOf("settings", auth.username, values);
    headers.authorization = `Basic ${Buffer.from(`${user}:${secret(auth.password)}`, "utf8").toString("base64")}`;
  } else if (auth.type === "oauth2") {
    // The token is fetched by the server before the call (./oauth.ts); without one the call is never made.
    const token = values.accessToken;
    if (!token) throw new ConnectorRequestError(auth.grant === "authorization_code" ? "Kopplingen är inte ansluten. Tryck Anslut och logga in hos tjänsten först." : "Inloggningen hos tjänsten saknas. Kontrollera kopplingen.");
    if (CONTROL.test(token) || /\s/.test(token)) throw new ConnectorRequestError("Tjänstens åtkomstnyckel har otillåtna tecken.");
    headers.authorization = `Bearer ${token}`;
  }
  let body: string | undefined;
  if (op.body !== undefined || page?.in === "body") {
    const filled = op.body === undefined ? {} : fillJson(op.body as Json, values, new Map((op.inputs ?? []).map((item) => [item.id, item.type])));
    body = JSON.stringify(page?.in === "body" && filled && typeof filled === "object" && !Array.isArray(filled) ? { ...filled, [page.param]: page.value } : filled);
    headers["content-type"] = "application/json";
  }
  return { url, method: op.method, headers, ...(body !== undefined ? { body } : {}) };
}

/** Every form a secret can take in a request (as typed, and inside a Basic header), for redaction. */
export function secretForms(definition: ConnectorDefinition, values: ConnectorValues): string[] {
  const forms = Object.values(values.secrets).filter((value) => value && value.length >= 4);
  if (values.accessToken && values.accessToken.length >= 4) forms.push(values.accessToken);
  const auth = definition.auth;
  if (auth.type === "basic") {
    const user = values.secrets[auth.username] ?? values.settings[auth.username] ?? "";
    const password = values.secrets[auth.password] ?? "";
    if (password) forms.push(Buffer.from(`${user}:${password}`, "utf8").toString("base64"));
  }
  if (auth.type === "oauth2") {
    // The client's Basic form at the token address, should the other system echo it.
    const id = values.secrets[auth.clientId] ?? values.settings[auth.clientId] ?? "";
    const secret = values.secrets[auth.clientSecret] ?? "";
    if (secret) forms.push(Buffer.from(`${id}:${secret}`, "utf8").toString("base64"), encodeURIComponent(secret));
  }
  return [...new Set(forms)].sort((a, b) => b.length - a.length);
}

/** A text with every form of the secrets replaced, so nothing the other system echoes back is shown or stored. */
export function redact(value: string, secrets: readonly string[]): string {
  let out = value;
  for (const secret of secrets) if (secret.length >= 4) out = out.split(secret).join("••••");
  return out;
}

/** What the company's admin is asked to fill in, and whether what is stored is enough to switch the connection on. */
export function missingFields(definition: ConnectorDefinition, settings: Record<string, string>, storedSecrets: ReadonlySet<string>): string[] {
  return definition.fields.filter((item) => item.required && (item.kind === "secret" ? !storedSecrets.has(item.id) : !String(settings[item.id] ?? "").trim())).map((item) => item.label);
}

/** The company's plain values, checked against the definition: only its text fields, each a short line. */
export function parseSettings(definition: ConnectorDefinition, value: unknown): Record<string, string> {
  const known = new Map(definition.fields.filter((item) => item.kind === "text").map((item) => [item.id, item]));
  const out: Record<string, string> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!known.has(key)) throw new ConnectorRequestError(`Fältet ${key.slice(0, 32)} finns inte i kopplingen.`);
    if (typeof raw !== "string") throw new ConnectorRequestError(`${known.get(key)!.label}: skriv text.`);
    const trimmed = raw.trim();
    if (trimmed.length > LIMITS.valueLength || CONTROL.test(trimmed)) throw new ConnectorRequestError(`${known.get(key)!.label}: för lång eller med otillåtna tecken.`);
    if (trimmed) out[key] = trimmed;
  }
  return out;
}

/** The secrets in a save: a field id → a new value, or null to remove it. Only the definition's secret fields. */
export function parseSecretChanges(definition: ConnectorDefinition, value: unknown): Record<string, string | null> {
  const known = new Map(definition.fields.filter((item) => item.kind === "secret").map((item) => [item.id, item]));
  const out: Record<string, string | null> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!known.has(key)) throw new ConnectorRequestError(`Fältet ${key.slice(0, 32)} är inget hemligt fält i kopplingen.`);
    if (raw === null) { out[key] = null; continue; }
    if (typeof raw !== "string") throw new ConnectorRequestError(`${known.get(key)!.label}: klistra in värdet som text.`);
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.length > 4_000 || CONTROL.test(trimmed)) throw new ConnectorRequestError(`${known.get(key)!.label}: för lång eller med otillåtna tecken.`);
    out[key] = trimmed;
  }
  return out;
}

/** The last characters of a secret, shown after the dots; nothing for a short one. */
export const secretHint = (value: string) => (value.length >= 12 ? `…${value.slice(-4)}` : "");

/** A new connection's first draft: a generic example without any real service's name (the precautionary principle). */
export const EXAMPLE_DEFINITION: ConnectorDefinition = {
  schemaVersion: DEFINITION_SCHEMA_VERSION,
  baseUrl: "https://api.example.com/v1",
  auth: { type: "bearer", secret: "apiKey" },
  fields: [
    { id: "apiKey", label: "API-nyckel", kind: "secret", required: true, help: "Nyckeln som ni får från tjänsten." },
    { id: "accountId", label: "Kundnummer hos tjänsten", kind: "text", required: false },
  ],
  operations: [
    { id: "check", name: "Kontrollera", method: "GET", path: "/status",
      description: "Kontrollerar att tjänsten svarar och att nyckeln godtas.", effect: "read", record: "none", permission: ADMIN_PERMISSION,
      returns: { kind: "none", fields: [] } },
  ],
  testOperation: "check",
};
