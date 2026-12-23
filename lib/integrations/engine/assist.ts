import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/kfid/errors";
import type { ConnectorCategory, TemplateStatus } from "./categories";
import { DEFINITION_SCHEMA_VERSION, parseDefinition, REGISTER_SCHEMA_VERSION, type ConnectorDefinition } from "./definition";
import { runOperation, type RunTransport } from "./run";
import { parseTemplateMeta, type Actor } from "./store";

/**
 * HINTEGO ai och MCP gör utkast (Del 1, 2026-12-16 and 2026-12-19): the narrow way in for an assistant. It can do three
 * things and nothing else – read the library, write ONE draft, and try a draft's Kontrollera when no key is needed. It never
 * publishes, pulls back or removes: those stay a person's acts in Kopplingsbiblioteket, with a fresh sign-in
 * (lib/api-handlers/superadmin-connectors.ts), and the route itself still refuses every assistant and key.
 *
 * Who may call this is decided by the caller (lib/tools/registry-connectors.ts: the installation's superadmin in its own company,
 * through HINTEGO ai or an AI app). What is written is decided here:
 *
 * - the same validation as the page (parseDefinition), in a version whose calls describe themselves (schemaVersion 2 or later;
 *   the newest is what the example shows);
 * - never a literal that looks like a key: a key is typed in its field by the company's admin, never sent through a chat;
 * - a draft a PERSON made is never overwritten, and a published connection's name and description are never changed;
 * - every draft and every try gets a row in the audit log with who asked, through what, and the run it belonged to. Never a key.
 */
export type AssistVia = "ai" | "mcp";
export type AssistSource = { via: AssistVia; /** "HINTEGO ai" or the AI app's name. */ label: string; runId?: string | null };

export const ASSIST_LIMITS = {
  /** Connections in the library that were never published. An assistant makes no more than this. */
  unpublished: 50,
  /** Fields of an answer's shape that are told back after a try. */
  shape: 60,
  shapeDepth: 3,
} as const;

export const LIBRARY_HREF = "/?view=server_keys&section=connectors";

/**
 * The form of a definition as an assistant is shown it: a made-up service (the precautionary principle: no real service's name,
 * address or texts), with a call that reads a list, one that reads a record by an input, and one that creates something.
 */
export const ASSIST_EXAMPLE: ConnectorDefinition = {
  schemaVersion: DEFINITION_SCHEMA_VERSION,
  baseUrl: "https://api.example.com/v1",
  auth: { type: "bearer", secret: "apiKey" },
  fields: [{ id: "apiKey", label: "API-nyckel", kind: "secret", required: true, help: "Nyckeln som ni får från tjänsten." }],
  operations: [
    { id: "check", name: "Kontrollera", method: "GET", path: "/status", description: "Kontrollerar att tjänsten svarar och att nyckeln godtas.", effect: "read", record: "none", permission: "admin", returns: { kind: "none", fields: [] } },
    { id: "customers", name: "Lista kunder", method: "GET", path: "/customers", query: { search: "{{input.search}}" }, inputs: [{ id: "search", label: "Sökord", required: true, type: "text" }],
      description: "Söker bland kunderna i det andra systemet på namn eller nummer.", effect: "read", record: "customer", permission: "customers:read",
      returns: { kind: "list", rows: "items", fields: [{ path: "number", label: "Kundnummer", type: "text" }, { path: "name", label: "Namn", type: "text" }, { path: "balance", label: "Saldo", type: "number" }] } },
    { id: "create_note", name: "Skapa anteckning", method: "POST", path: "/customers/{{input.number}}/notes", body: { text: "{{input.text}}", important: "{{input.important}}" },
      inputs: [{ id: "number", label: "Kundnummer", required: true, type: "text" }, { id: "text", label: "Text", required: true, type: "text" }, { id: "important", label: "Viktig", required: true, type: "boolean" }],
      description: "Lägger en anteckning på kunden i det andra systemet.", effect: "create", record: "customer", permission: "customers:edit", returns: { kind: "none", fields: [] } },
  ],
  testOperation: "check",
};

/** A draft from an assistant must describe its calls: version 2 or later. Said with the newest version, which the example is written in. */
const NEEDS_REGISTER = `Ett nytt utkast skrivs i schemaVersion ${REGISTER_SCHEMA_VERSION} eller senare (nu ${DEFINITION_SCHEMA_VERSION}), där varje anrop beskriver sig självt (description, effect, record, permission, returns).`;
const short = (value: string, max = 500) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);
const audit = (client: Prisma.TransactionClient | typeof prisma, actor: Actor, action: string, detail: string) =>
  client.administrationEvent.create({ data: { actorId: actor.userId, organizationId: actor.organizationId, action, detail: short(detail) } });
const runText = (source: AssistSource) => (source.runId ? ` Körning ${source.runId}.` : "");

/** A long run of letters and digits mixed: a key or a token rather than a word, a path or a name. */
const KEY_TOKEN = /^(?=(?:.*\d){4})(?=(?:.*[A-Za-z]){4})[A-Za-z0-9+_=.-]{20,}$/;
const KEY_PREFIX = /^(sk|pk|rk|ghp|gho|xox[abp]|eyJ)[-_A-Za-z0-9]{12,}/;

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) strings(item, out);
  else if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) { out.push(key); strings(item, out); }
  return out;
}

/**
 * Why a definition may not be saved by an assistant, or null: no text in it may look like a key. A definition names a secret FIELD
 * and never holds a secret, so anything key-like in it is a key someone typed into the chat – it is not used and not stored.
 */
export function definitionSecretProblem(definition: ConnectorDefinition): string | null {
  for (const text of strings(definition)) {
    // Placeholders are names, not values; what is left is split where a path, a query or a sentence breaks.
    for (const token of text.replace(/\{\{[^}]*\}\}/g, " ").split(/[\s/?&=:,;"'()<>[\]]+/)) {
      if (token.length >= 20 && (KEY_TOKEN.test(token) || KEY_PREFIX.test(token)))
        return "Definitionen innehåller något som ser ut som en nyckel. En nyckel skrivs aldrig i chatten eller i definitionen: definitionen namnger bara fältet, och företagets admin fyller i nyckeln under Inställningar › Kopplingar › Fler kopplingar.";
    }
  }
  return null;
}

/**
 * Why a draft cannot be proposed, or the definition as it will be saved. Read-only: asked when the proposal is laid, so a person is
 * never shown a Godkänn that must fail. Everything is checked again, inside one transaction, when the draft is written.
 */
export async function assistantDraftCheck(input: { key: string; name?: string; category?: string; description?: string; definition: unknown }): Promise<{ problem: string } | { definition: ConnectorDefinition; name: string; created: boolean }> {
  const parsed = parseDefinition(input.definition);
  if (!parsed.ok) return { problem: `Definitionen behöver rättas: ${parsed.problems.join(" ")}` };
  if (parsed.definition.schemaVersion < REGISTER_SCHEMA_VERSION) return { problem: NEEDS_REGISTER };
  const secret = definitionSecretProblem(parsed.definition);
  if (secret) return { problem: secret };
  const existing = await prisma.connectorTemplate.findUnique({ where: { key: input.key }, select: { name: true, status: true, versions: { where: { status: "draft" }, take: 1, select: { createdVia: true } } } });
  if (!existing) {
    try { return { definition: parsed.definition, name: parseTemplateMeta({ key: input.key, name: input.name, category: input.category, description: input.description }).name, created: true }; }
    catch (error) { if (error instanceof ApiError) return { problem: error.message }; throw error; }
  }
  if (existing.status === "retired") return { problem: "Kopplingen är tillbakadragen. Gör en ny koppling med ett annat kortnamn." };
  if (existing.versions[0]?.createdVia === "person") return { problem: "Kopplingen har redan ett utkast som en person har gjort. Det ändras bara i Kopplingsbiblioteket." };
  return { definition: parsed.definition, name: existing.status === "draft" && input.name ? input.name : existing.name, created: false };
}

/** The library as an assistant reads it: every connection, and one connection's definition. A definition never holds a key. */
export async function assistantLibrary(key?: string) {
  const rows = await prisma.connectorTemplate.findMany({
    orderBy: [{ status: "asc" }, { name: "asc" }], take: 100,
    select: { id: true, key: true, name: true, category: true, description: true, status: true, publishedVersion: true,
      versions: { where: { status: "draft" }, take: 1, select: { version: true, createdVia: true } } },
  });
  const connectors = rows.map((row) => ({
    key: row.key, name: row.name, category: row.category as ConnectorCategory, description: row.description, status: row.status as TemplateStatus,
    publishedVersion: row.publishedVersion, draft: row.versions[0] ? { version: row.versions[0].version, madeBy: row.versions[0].createdVia } : null,
  }));
  // The form of a definition, for a first draft: a made-up service that names no real one.
  if (!key) return { connectors, href: LIBRARY_HREF, example: ASSIST_EXAMPLE };
  const row = rows.find((item) => item.key === key);
  if (!row) throw new ApiError(404, "Kopplingen finns inte i biblioteket.");
  const version = await prisma.connectorTemplateVersion.findFirst({ where: { templateId: row.id }, orderBy: { version: "desc" }, select: { version: true, status: true, createdVia: true, definition: true } });
  return { connectors: connectors.filter((item) => item.key === key), href: LIBRARY_HREF,
    definition: version ? { version: version.version, status: version.status, madeBy: version.createdVia, definition: version.definition } : null };
}

/**
 * Writes ONE draft: a new connection with its first draft, or the draft of a connection that exists. Never a person's draft, never
 * a retired connection, never the name or description of a published one. Returns what was written; nothing is published.
 */
export async function saveAssistantDraft(actor: Actor, source: AssistSource, input: { key: string; name?: string; category?: string; description?: string; definition: unknown }) {
  const parsed = parseDefinition(input.definition);
  if (!parsed.ok) throw new ApiError(400, `Definitionen behöver rättas: ${parsed.problems.join(" ")}`);
  if (parsed.definition.schemaVersion < REGISTER_SCHEMA_VERSION) throw new ApiError(400, NEEDS_REGISTER);
  const secret = definitionSecretProblem(parsed.definition);
  if (secret) throw new ApiError(400, secret);
  const definition = parsed.definition as unknown as Prisma.InputJsonValue;
  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.connectorTemplate.findUnique({ where: { key: input.key }, select: { id: true, key: true, name: true, category: true, description: true, status: true } });
      if (!existing) {
        const meta = parseTemplateMeta({ key: input.key, name: input.name, category: input.category, description: input.description });
        if ((await tx.connectorTemplate.count({ where: { status: "draft" } })) >= ASSIST_LIMITS.unpublished)
          throw new ApiError(409, "Biblioteket har redan många opublicerade kopplingar. En person behöver publicera eller ta bort några först.");
        const template = await tx.connectorTemplate.create({ data: { ...meta, createdById: actor.userId } });
        await tx.connectorTemplateVersion.create({ data: { templateId: template.id, version: 1, status: "draft", definition, createdVia: source.via, createdById: actor.userId } });
        await audit(tx, actor, "connector_draft_assisted", `${source.label} gjorde ett utkast till en ny koppling: ${meta.name} (${meta.key}). Inte publicerat.${runText(source)}`);
        return { key: meta.key, name: meta.name, version: 1, created: true };
      }
      if (existing.status === "retired") throw new ApiError(409, "Kopplingen är tillbakadragen. Gör en ny koppling med ett annat kortnamn.");
      const draft = await tx.connectorTemplateVersion.findFirst({ where: { templateId: existing.id, status: "draft" }, select: { id: true, version: true, createdVia: true } });
      if (draft && draft.createdVia === "person") throw new ApiError(409, "Kopplingen har redan ett utkast som en person har gjort. Det ändras bara i Kopplingsbiblioteket.");
      // The name and the description are shown to every company: changed here only while the connection has never been published.
      let name = existing.name;
      if (existing.status === "draft" && (input.name !== undefined || input.category !== undefined || input.description !== undefined)) {
        const meta = parseTemplateMeta({ key: existing.key, name: input.name ?? existing.name, category: input.category ?? existing.category, description: input.description ?? existing.description });
        await tx.connectorTemplate.update({ where: { id: existing.id }, data: { name: meta.name, category: meta.category, description: meta.description } });
        name = meta.name;
      }
      let version: number;
      if (draft) {
        await tx.connectorTemplateVersion.update({ where: { id: draft.id }, data: { definition, createdVia: source.via, createdById: actor.userId } });
        version = draft.version;
      } else {
        const newest = await tx.connectorTemplateVersion.aggregate({ where: { templateId: existing.id }, _max: { version: true } });
        version = (newest._max.version ?? 0) + 1;
        await tx.connectorTemplateVersion.create({ data: { templateId: existing.id, version, status: "draft", definition, createdVia: source.via, createdById: actor.userId } });
      }
      await audit(tx, actor, "connector_draft_assisted", `${source.label} sparade utkast ${version} av ${name} (${existing.key}). Inte publicerat.${runText(source)}`);
      return { key: existing.key, name, version, created: false };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ApiError(409, "Det finns redan en koppling eller ett utkast med det kortnamnet. Läs biblioteket och försök igen.");
    throw error;
  }
}

export type AnswerShape = { path: string; type: "text" | "number" | "date" | "boolean" | "list" | "record" | "empty" }[];
const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
const DAY = /^\d{4}-\d{2}-\d{2}/;

/**
 * The SHAPE of an answer – which fields it has and their types – and never a value. This is all an assistant is told about what
 * another system answered in a try, so no text from that system can reach a model as if it were an instruction. Field names that
 * are not plain names are left out.
 */
export function answerShape(json: unknown): AnswerShape {
  const out: AnswerShape = [];
  const walk = (value: unknown, path: string, depth: number) => {
    if (out.length >= ASSIST_LIMITS.shape) return;
    const type = value === null || value === undefined ? "empty" : Array.isArray(value) ? "list" : typeof value === "object" ? "record"
      : typeof value === "number" ? "number" : typeof value === "boolean" ? "boolean" : typeof value === "string" && DAY.test(value) ? "date" : "text";
    if (path) out.push({ path, type });
    if (depth >= ASSIST_LIMITS.shapeDepth) return;
    if (type === "list") { const first = (value as unknown[])[0]; if (first && typeof first === "object" && !Array.isArray(first)) walk(first, path ? `${path}[]` : "[]", depth); }
    else if (type === "record") for (const [key, item] of Object.entries(value as Record<string, unknown>)) if (NAME.test(key)) walk(item, path && !path.endsWith("[]") ? `${path}.${key}` : path ? `${path}.${key}` : key, depth + 1);
  };
  // The top level itself: a list's rows or a record's fields.
  if (Array.isArray(json)) { out.push({ path: "[]", type: "list" }); const first = json[0]; if (first && typeof first === "object" && !Array.isArray(first)) for (const [key, item] of Object.entries(first as Record<string, unknown>)) if (NAME.test(key)) walk(item, `[].${key}`, 1); }
  else walk(json, "", 0);
  return out.slice(0, ASSIST_LIMITS.shape);
}

export const NEEDS_A_PERSON = "Kopplingen kräver en nyckel eller ett värde som företaget fyller i. Då provar en människa den i Kopplingsbiblioteket, med värden som bara används för provet.";

/**
 * Tries the newest version's Kontrollera for an assistant: only the definition's test call (always a GET), and only when the
 * connection needs no key and no value. The answer comes back as status, time and the answer's shape – never its content.
 */
export async function testAssistantDraft(actor: Actor, source: AssistSource, key: string, transport?: RunTransport) {
  const template = await prisma.connectorTemplate.findUnique({ where: { key }, select: { id: true, name: true, status: true } });
  if (!template) throw new ApiError(404, "Kopplingen finns inte i biblioteket.");
  const row = await prisma.connectorTemplateVersion.findFirst({ where: { templateId: template.id }, orderBy: { version: "desc" }, select: { version: true, status: true, definition: true } });
  if (!row) throw new ApiError(404, "Kopplingen har ingen version.");
  const parsed = parseDefinition(row.definition);
  if (!parsed.ok) throw new ApiError(400, `Definitionen behöver rättas: ${parsed.problems.join(" ")}`);
  const definition = parsed.definition;
  const base = { key, name: template.name, version: row.version, draft: row.status === "draft" };
  if (definition.auth.type !== "none" || definition.fields.length) return { ...base, tried: false as const, ok: false, message: NEEDS_A_PERSON };
  const test = definition.operations.find((item) => item.id === definition.testOperation);
  // parseDefinition holds this already; checked again here because this is the one place an assistant makes a call on its own.
  if (!test || test.method !== "GET") throw new ApiError(400, "Kontrollera får bara läsa (GET).");
  const result = await runOperation({ definition, operationId: test.id, values: { settings: {}, secrets: {} }, transport });
  await audit(prisma, actor, "connector_draft_tested", `${source.label} provade ${template.name} (${key}), version ${row.version}: ${result.status ?? "inget svar"}.${runText(source)}`);
  return { ...base, tried: true as const, ok: result.ok, status: result.status, message: result.message, durationMs: result.durationMs, contentType: result.contentType,
    shape: result.ok && result.json !== undefined ? answerShape(result.json) : [] };
}
