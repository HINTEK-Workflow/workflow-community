import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/kfid/errors";
import { AI_NAME } from "@/lib/ai/assistant-name";
import { openCompanyKey, sealCompanyKey } from "@/lib/integrations/company-keys";
import { CONNECTOR_CATEGORIES, TEMPLATE_KEY, type ConnectorCategory, type TemplateStatus } from "./categories";
import {
  ConnectorRequestError, EXAMPLE_DEFINITION, missingFields, parseDefinition, parseSecretChanges, parseSettings, secretHint,
  type ConnectorDefinition, type ConnectorValues,
} from "./definition";
import { readList, type ListReading } from "./list";
import { oauthOf, requestToken } from "./oauth";
import { accessToken, clearOAuth, completeAuthorization, oauthView, pendingActivation, startAuthorization, type OAuthCallbackResult } from "./oauth-store";
import { describesItself, mappedRows, registerEntries, type MappedRow } from "./register";
import { logRun, type RunKind, type RunSource } from "./run-log";
import { runOperation, type RunResult, type RunTransport } from "./run";

/**
 * Integrationsmotorn (#77, "Grunden" 2026-12-19): the database side. Two kinds of rows, two kinds of people:
 *
 * - Templates and their versions are the installation's own and global: only the superadmin makes a draft, tests it and publishes
 *   it (the routes check who; lib/api-handlers/superadmin-connectors.ts). A published version is never changed (a trigger refuses it),
 *   and a draft made by HINTEGO or MCP later is marked with `createdVia`; publishing is always a person's act.
 * - An activation is one company's: every read and write names the company (`where: { id, organizationId }`), so a company's admin
 *   never reaches another company's row. Secrets are sealed with the company's own data key, bound to company, activation and field
 *   (`connector:<activation>:<field>`), and only their last characters are ever returned.
 *
 * - HINTEGO ai (2026-12-19): an activation carries two permissions of the company's own, both off from the start. `aiUse`
 *   lets HINTEGO ai use the connection inside Workflow; `aiShare` lets information from it be sent to the AI provider, and needs
 *   the first (also a CHECK in the database). The drafts HINTEGO ai and MCP make are in ./assist.ts, the register in ./register-server.ts.
 *
 * - Del 2 (2026-12-20): a third permission of the company's own, `mcpUse`, lets the person's own AI app (MCP) use the
 *   connection; it is off from the start and independent of the two above. Every call of a company's connection is written to the
 *   run log (./run-log.ts: when, which call, the status and the time – never content or a key). A connection that signs in with
 *   OAuth 2 gets its token just before the call (./oauth-store.ts), sealed like the keys.
 */

type Client = Prisma.TransactionClient | typeof prisma;
export type Actor = { userId: string; organizationId: string };
type StoredSecret = { cipher: string; hint: string; updatedAt: string };
type StoredSecrets = Record<string, StoredSecret>;

const definitionOf = (value: unknown): ConnectorDefinition => {
  const parsed = parseDefinition(value);
  // A stored version was validated when it was saved; one that no longer passes (a rule became stricter) is not run.
  if (!parsed.ok) throw new ApiError(409, "Kopplingens definition klarar inte dagens regler. Superadmin behöver göra en ny version.");
  return parsed.definition;
};
const secretsOf = (value: unknown): StoredSecrets => (value && typeof value === "object" && !Array.isArray(value) ? value as StoredSecrets : {});
const settingsOf = (value: unknown): Record<string, string> =>
  value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, item]) => typeof item === "string")) as Record<string, string> : {};
const secretKeyId = (activationId: string, field: string) => `connector:${activationId}:${field}`;
const short = (value: string, max = 300) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);
const audit = (client: Client, actor: Actor, action: string, detail: string) =>
  client.administrationEvent.create({ data: { actorId: actor.userId, organizationId: actor.organizationId, action, detail: short(detail, 500) } });

// ---------------------------------------------------------------- templates (superadmin)

export type TemplateMeta = { key: string; name: string; category: ConnectorCategory; description: string };
export function parseTemplateMeta(value: unknown): TemplateMeta {
  const input = (value ?? {}) as Record<string, unknown>;
  const key = String(input.key ?? "").trim();
  const name = String(input.name ?? "").trim();
  const description = String(input.description ?? "").trim();
  const category = String(input.category ?? "other") as ConnectorCategory;
  if (!TEMPLATE_KEY.test(key)) throw new ApiError(400, "Kortnamnet får bara ha små bokstäver a–z, siffror och bindestreck (högst 48 tecken).");
  if (!name || name.length > 80) throw new ApiError(400, "Skriv ett namn på högst 80 tecken.");
  if (description.length > 500) throw new ApiError(400, "Beskrivningen får vara högst 500 tecken.");
  if (!CONNECTOR_CATEGORIES.includes(category)) throw new ApiError(400, "Välj en kategori i listan.");
  return { key, name, category, description };
}

export async function listTemplates(client: Client = prisma) {
  const rows = await client.connectorTemplate.findMany({
    orderBy: [{ status: "asc" }, { name: "asc" }],
    include: { versions: { orderBy: { version: "desc" }, take: 10, select: { version: true, status: true, definition: true, createdVia: true, createdAt: true, updatedAt: true, publishedAt: true } }, _count: { select: { activations: true } } },
  });
  return rows.map((row) => ({
    id: row.id, key: row.key, name: row.name, category: row.category, description: row.description, status: row.status as TemplateStatus,
    publishedVersion: row.publishedVersion, companies: row._count.activations, updatedAt: row.updatedAt.toISOString(),
    versions: row.versions.map((version) => ({ version: version.version, status: version.status, createdVia: version.createdVia, definition: version.definition, createdAt: version.createdAt.toISOString(), updatedAt: version.updatedAt.toISOString(), publishedAt: version.publishedAt?.toISOString() ?? null })),
  }));
}

export async function createTemplate(actor: Actor, meta: TemplateMeta) {
  try {
    return await prisma.$transaction(async (tx) => {
      const template = await tx.connectorTemplate.create({ data: { ...meta, createdById: actor.userId } });
      await tx.connectorTemplateVersion.create({ data: { templateId: template.id, version: 1, status: "draft", definition: EXAMPLE_DEFINITION as unknown as Prisma.InputJsonValue, createdById: actor.userId } });
      await audit(tx, actor, "connector_template_created", `Ny koppling i biblioteket: ${meta.name} (${meta.key}).`);
      return template.id;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ApiError(409, "Det finns redan en koppling med det kortnamnet.");
    throw error;
  }
}

/** Saves the template's name and the draft (a new draft after the newest version when there is none). Validates the definition first. */
export async function saveDraft(actor: Actor, templateId: string, input: { meta?: Omit<TemplateMeta, "key">; definition: unknown; via?: "person" | "ai" | "mcp" }) {
  const parsed = parseDefinition(input.definition);
  if (!parsed.ok) throw new ApiError(400, `Definitionen behöver rättas: ${parsed.problems.join(" ")}`);
  return prisma.$transaction(async (tx) => {
    const template = await tx.connectorTemplate.findUnique({ where: { id: templateId }, select: { id: true, name: true, status: true } });
    if (!template) throw new ApiError(404, "Kopplingen finns inte.");
    if (template.status === "retired") throw new ApiError(409, "Kopplingen är tillbakadragen. Gör en ny koppling i stället.");
    if (input.meta) await tx.connectorTemplate.update({ where: { id: templateId }, data: { name: input.meta.name, category: input.meta.category, description: input.meta.description } });
    const definition = parsed.definition as unknown as Prisma.InputJsonValue;
    const draft = await tx.connectorTemplateVersion.findFirst({ where: { templateId, status: "draft" }, select: { id: true, version: true } });
    if (draft) {
      await tx.connectorTemplateVersion.update({ where: { id: draft.id }, data: { definition, createdVia: input.via ?? "person", createdById: actor.userId } });
      await audit(tx, actor, "connector_draft_saved", `Utkast ${draft.version} av ${input.meta?.name ?? template.name} sparat.`);
      return draft.version;
    }
    const newest = await tx.connectorTemplateVersion.aggregate({ where: { templateId }, _max: { version: true } });
    const version = (newest._max.version ?? 0) + 1;
    await tx.connectorTemplateVersion.create({ data: { templateId, version, status: "draft", definition, createdVia: input.via ?? "person", createdById: actor.userId } });
    await audit(tx, actor, "connector_draft_saved", `Utkast ${version} av ${input.meta?.name ?? template.name} sparat.`);
    return version;
  });
}

/** Publishes the draft: it becomes the version companies get. Always a person's act (the route asks for a fresh sign-in). */
export async function publishDraft(actor: Actor, templateId: string) {
  return prisma.$transaction(async (tx) => {
    const template = await tx.connectorTemplate.findUnique({ where: { id: templateId }, select: { name: true, status: true } });
    if (!template) throw new ApiError(404, "Kopplingen finns inte.");
    if (template.status === "retired") throw new ApiError(409, "Kopplingen är tillbakadragen.");
    const draft = await tx.connectorTemplateVersion.findFirst({ where: { templateId, status: "draft" }, select: { id: true, version: true, definition: true } });
    if (!draft) throw new ApiError(409, "Det finns inget utkast att publicera.");
    const parsed = parseDefinition(draft.definition);
    if (!parsed.ok) throw new ApiError(400, `Utkastet behöver rättas före publicering: ${parsed.problems.join(" ")}`);
    const at = new Date();
    await tx.connectorTemplateVersion.update({ where: { id: draft.id }, data: { status: "published", publishedById: actor.userId, publishedAt: at } });
    await tx.connectorTemplate.update({ where: { id: templateId }, data: { status: "published", publishedVersion: draft.version } });
    await audit(tx, actor, "connector_published", `${template.name}: version ${draft.version} publicerad.`);
    return draft.version;
  });
}

/** Pulls a published connection back: no company can switch it on, and every company's activation is switched off (kept, with its keys). */
export async function retireTemplate(actor: Actor, templateId: string) {
  return prisma.$transaction(async (tx) => {
    const template = await tx.connectorTemplate.findUnique({ where: { id: templateId }, select: { name: true, status: true } });
    if (!template) throw new ApiError(404, "Kopplingen finns inte.");
    if (template.status !== "published") throw new ApiError(409, template.status === "draft" ? "Ett opublicerat utkast tas bort i stället." : "Kopplingen är redan tillbakadragen.");
    await tx.connectorTemplate.update({ where: { id: templateId }, data: { status: "retired" } });
    const off = await tx.connectorActivation.updateMany({ where: { templateId, enabled: true }, data: { enabled: false } });
    await audit(tx, actor, "connector_retired", `${template.name} drogs tillbaka; ${off.count} företag fick den avstängd.`);
    return off.count;
  });
}

/** Removes a connection that was never published (nothing can use it). */
export async function deleteDraftTemplate(actor: Actor, templateId: string) {
  return prisma.$transaction(async (tx) => {
    const template = await tx.connectorTemplate.findUnique({ where: { id: templateId }, select: { name: true, status: true } });
    if (!template) throw new ApiError(404, "Kopplingen finns inte.");
    if (template.status !== "draft") throw new ApiError(409, "En publicerad koppling tas inte bort. Dra tillbaka den i stället.");
    await tx.connectorTemplate.delete({ where: { id: templateId } });
    await audit(tx, actor, "connector_template_deleted", `Utkastet ${template.name} togs bort.`);
  });
}

/**
 * Kontrollera of a draft or a version for the superadmin, with values typed for this test only: they are never stored or logged,
 * and the result is redacted like a company's.
 */
export async function testTemplate(templateId: string, input: { version?: number; operationId?: string; values: ConnectorValues; transport?: RunTransport }): Promise<RunResult> {
  const row = input.version
    ? await prisma.connectorTemplateVersion.findUnique({ where: { templateId_version: { templateId, version: input.version } }, select: { definition: true } })
    : await prisma.connectorTemplateVersion.findFirst({ where: { templateId }, orderBy: { version: "desc" }, select: { definition: true } });
  if (!row) throw new ApiError(404, "Versionen finns inte.");
  const parsed = parseDefinition(row.definition);
  if (!parsed.ok) throw new ApiError(400, `Definitionen behöver rättas: ${parsed.problems.join(" ")}`);
  const operationId = input.operationId ?? parsed.definition.testOperation;
  const op = parsed.definition.operations.find((item) => item.id === operationId);
  if (!op) throw new ApiError(400, "Anropet finns inte i kopplingen.");
  // A test from the page only reads: a call that changes something at the other end is run first by a company's own action, later.
  // A search asked with POST (schemaVersion 3, readOnly) reads too; Kontrollera itself is always a GET.
  if (op.method !== "GET" && !(op.method === "POST" && op.readOnly && op.effect === "read")) throw new ApiError(400, "Bara anrop som läser (GET, eller en sökning med POST) kan provas här.");
  const definition = parsed.definition;
  const auth = oauthOf(definition);
  if (!auth) return runOperation({ definition, operationId, values: input.values, transport: input.transport });
  // OAuth 2 in a test: a token is fetched with the values typed for this test and used for this call only – never stored.
  if (auth.grant !== "client_credentials") throw new ApiError(400, "En koppling där en person loggar in hos tjänsten provas av ett företag under Fler kopplingar (Anslut och Kontrollera).");
  const token = await requestToken({ definition, values: input.values, grant: { type: "client_credentials" }, transport: input.transport });
  if (!token.ok) return { ok: false, status: token.status, outcome: token.outcome, durationMs: token.durationMs, message: token.message, preview: "", contentType: null };
  return runOperation({ definition, operationId, values: { ...input.values, accessToken: token.token.accessToken }, transport: input.transport });
}

// ---------------------------------------------------------------- activations (the company's admin)

/** The published connections the company may switch on, and the company's own state of each – never a secret. */
export async function companyView(organizationId: string, client: Client = prisma) {
  const [templates, activations] = await Promise.all([
    client.connectorTemplate.findMany({ where: { status: { in: ["published", "retired"] } }, orderBy: { name: "asc" },
      select: { id: true, key: true, name: true, category: true, description: true, status: true, publishedVersion: true } }),
    client.connectorActivation.findMany({ where: { organizationId }, include: { templateVersion: { select: { definition: true } } } }),
  ]);
  const versions = await client.connectorTemplateVersion.findMany({
    where: { status: "published", OR: templates.filter((item) => item.publishedVersion).map((item) => ({ templateId: item.id, version: item.publishedVersion! })) },
    select: { templateId: true, version: true, definition: true },
  });
  const latest = new Map(versions.map((row) => [row.templateId, row]));
  const mine = new Map(activations.map((row) => [row.templateId, row]));
  return templates.flatMap((template) => {
    const activation = mine.get(template.id);
    // A retired connection is shown only to a company that still has it, so its keys can be removed.
    if (template.status === "retired" && !activation) return [];
    const definitionValue = activation?.templateVersion.definition ?? latest.get(template.id)?.definition;
    const parsed = definitionValue ? parseDefinition(definitionValue) : null;
    if (!parsed?.ok) return [];
    const definition = parsed.definition;
    const secrets = secretsOf(activation?.secrets);
    const settings = settingsOf(activation?.settings);
    return [{
      templateId: template.id, key: template.key, name: template.name, category: template.category, description: template.description,
      retired: template.status === "retired",
      // Kunskapsregistret: how many of the connection's calls describe themselves, so HINTEGO ai can use them at all.
      functions: registerEntries(template, definition).length,
      // How the connection signs in, so the page can offer Anslut for the code flow. Null for a key or no sign-in.
      oauthGrant: oauthOf(definition)?.grant ?? null,
      fields: definition.fields.map((field) => ({ id: field.id, label: field.label, kind: field.kind, required: field.required, help: field.help ?? null, placeholder: field.placeholder ?? null })),
      baseUrl: definition.baseUrl,
      activation: activation ? {
        id: activation.id, enabled: activation.enabled, version: activation.version, aiUse: activation.aiUse, aiShare: activation.aiUse && activation.aiShare, mcpUse: activation.mcpUse,
        // OAuth 2: whether the connection is signed in and when the token runs out – never a token.
        oauth: oauthView(definition, activation.oauth),
        newerVersion: template.status === "published" && template.publishedVersion && template.publishedVersion > activation.version ? template.publishedVersion : null,
        settings,
        secrets: Object.fromEntries(Object.entries(secrets).map(([field, stored]) => [field, { stored: true, hint: stored.hint, updatedAt: stored.updatedAt }])),
        missing: missingFields(definition, settings, new Set(Object.keys(secrets))),
        lastTest: activation.lastTestAt ? { at: activation.lastTestAt.toISOString(), ok: activation.lastTestOk === true, message: activation.lastTestMessage ?? "" } : null,
      } : null,
    }];
  });
}

const companyDefinition = async (client: Client, templateId: string, version: number) => {
  const row = await client.connectorTemplateVersion.findUnique({ where: { templateId_version: { templateId, version } }, select: { definition: true, status: true } });
  if (!row || row.status !== "published") throw new ApiError(409, "Kopplingens version är inte publicerad.");
  return definitionOf(row.definition);
};

/**
 * Saves the company's values for one connection, and switches it on or off. The first save makes the row with the published version.
 * A secret is replaced only when a new value is given, removed only on null; it is sealed before it is stored and never returned.
 */
export async function saveActivation(actor: Actor, input: { templateId: string; settings?: unknown; secrets?: unknown; enabled?: boolean; aiUse?: boolean; aiShare?: boolean; mcpUse?: boolean }) {
  return prisma.$transaction(async (tx) => {
    const template = await tx.connectorTemplate.findUnique({ where: { id: input.templateId }, select: { id: true, name: true, status: true, publishedVersion: true } });
    if (!template || template.status === "draft") throw new ApiError(404, "Kopplingen finns inte.");
    let activation = await tx.connectorActivation.findUnique({ where: { organizationId_templateId: { organizationId: actor.organizationId, templateId: template.id } } });
    if (!activation) {
      if (template.status !== "published" || !template.publishedVersion) throw new ApiError(409, "Kopplingen kan inte slås på längre.");
      activation = await tx.connectorActivation.create({ data: { id: randomUUID(), organizationId: actor.organizationId, templateId: template.id, version: template.publishedVersion, createdById: actor.userId } });
    }
    const definition = await companyDefinition(tx, template.id, activation.version);
    let settings: Record<string, string>;
    let changes: Record<string, string | null>;
    try {
      settings = input.settings === undefined ? settingsOf(activation.settings) : parseSettings(definition, input.settings);
      changes = parseSecretChanges(definition, input.secrets);
    } catch (error) {
      if (error instanceof ConnectorRequestError) throw new ApiError(400, error.message);
      throw error;
    }
    const secrets: StoredSecrets = { ...secretsOf(activation.secrets) };
    for (const [field, value] of Object.entries(changes)) {
      if (value === null) delete secrets[field];
      else secrets[field] = { cipher: await sealCompanyKey(actor.organizationId, secretKeyId(activation.id, field), value, tx), hint: secretHint(value), updatedAt: new Date().toISOString() };
    }
    // Drop what the version no longer has, so nothing unused is kept.
    for (const field of Object.keys(secrets)) if (!definition.fields.some((item) => item.id === field && item.kind === "secret")) delete secrets[field];
    const enabled = input.enabled ?? activation.enabled;
    const missing = missingFields(definition, settings, new Set(Object.keys(secrets)));
    if (enabled && template.status !== "published") throw new ApiError(409, "Kopplingen är tillbakadragen och kan inte slås på.");
    if (enabled && missing.length) throw new ApiError(400, `Fyll i ${missing.join(", ")} först.`);
    const changedKeys = Object.keys(changes).length > 0;
    // HINTEGO ai's two permissions: the second needs the first, and goes off with it.
    const aiUse = input.aiUse ?? activation.aiUse;
    if (input.aiShare === true && !aiUse) throw new ApiError(400, `Låt ${AI_NAME} använda kopplingen först.`);
    const aiShare = aiUse && (input.aiShare ?? activation.aiShare);
    // The third permission (Del 2): the person's own AI app over MCP. Its own switch, independent of the assistant's two.
    const mcpUse = input.mcpUse ?? activation.mcpUse;
    // An OAuth 2 token belongs to the client id, the secret and the values it was fetched with: when any of them changes it is dropped.
    const changedSettings = input.settings !== undefined && JSON.stringify(settings) !== JSON.stringify(settingsOf(activation.settings));
    await tx.connectorActivation.updateMany({
      where: { id: activation.id, organizationId: actor.organizationId },
      data: { settings, secrets: secrets as unknown as Prisma.InputJsonValue, enabled, aiUse, aiShare, mcpUse, updatedById: actor.userId,
        ...(activation.oauth !== null && (changedKeys || changedSettings) ? { oauth: Prisma.DbNull } : {}),
        // A new key has not been checked: the earlier check no longer says anything.
        ...(changedKeys ? { lastTestAt: null, lastTestOk: null, lastTestMessage: null } : {}) },
    });
    const said = [enabled !== activation.enabled ? (enabled ? "påslagen" : "avstängd") : "", changedKeys ? "nycklar ändrade" : "", input.settings !== undefined ? "fält sparade" : "",
      aiUse !== activation.aiUse ? (aiUse ? `${AI_NAME} får använda kopplingen` : `${AI_NAME} får inte längre använda kopplingen`) : "",
      aiShare !== (activation.aiUse && activation.aiShare) ? (aiShare ? "uppgifter får skickas till AI-leverantören" : "uppgifter får inte längre skickas till AI-leverantören") : "",
      mcpUse !== activation.mcpUse ? (mcpUse ? "egna AI-appar (MCP) får använda kopplingen" : "egna AI-appar (MCP) får inte längre använda kopplingen") : ""].filter(Boolean).join(", ");
    await audit(tx, actor, "connector_activation_saved", `${template.name}: ${said || "sparad"}.`);
    return activation.id;
  });
}

/** Moves the company's connection to the newest published version. Switched off when the new version needs a value not yet filled in. */
export async function upgradeActivation(actor: Actor, activationId: string) {
  return prisma.$transaction(async (tx) => {
    const activation = await tx.connectorActivation.findFirst({ where: { id: activationId, organizationId: actor.organizationId }, include: { template: { select: { name: true, status: true, publishedVersion: true } } } });
    if (!activation) throw new ApiError(404, "Kopplingen finns inte.");
    const next = activation.template.publishedVersion;
    if (activation.template.status !== "published" || !next || next <= activation.version) throw new ApiError(409, "Det finns ingen nyare version.");
    const definition = await companyDefinition(tx, activation.templateId, next);
    const secrets = secretsOf(activation.secrets);
    const settings = parseSettings(definition, Object.fromEntries(Object.entries(settingsOf(activation.settings)).filter(([key]) => definition.fields.some((item) => item.id === key && item.kind === "text"))));
    const kept = Object.fromEntries(Object.entries(secrets).filter(([key]) => definition.fields.some((item) => item.id === key && item.kind === "secret")));
    const missing = missingFields(definition, settings, new Set(Object.keys(kept)));
    await tx.connectorActivation.updateMany({ where: { id: activation.id, organizationId: actor.organizationId },
      data: { version: next, settings, secrets: kept as unknown as Prisma.InputJsonValue, enabled: activation.enabled && !missing.length, lastTestAt: null, lastTestOk: null, lastTestMessage: null, updatedById: actor.userId,
        // The new version may sign in differently: a token of the old one is not carried over.
        ...(activation.oauth !== null ? { oauth: Prisma.DbNull } : {}) } });
    await audit(tx, actor, "connector_activation_upgraded", `${activation.template.name}: version ${activation.version} → ${next}${missing.length ? ` (avstängd: ${missing.join(", ")} saknas)` : ""}.`);
    return { version: next, missing };
  });
}

/** Removes the company's connection and its sealed keys. */
export async function removeActivation(actor: Actor, activationId: string) {
  return prisma.$transaction(async (tx) => {
    const activation = await tx.connectorActivation.findFirst({ where: { id: activationId, organizationId: actor.organizationId }, include: { template: { select: { name: true } } } });
    if (!activation) throw new ApiError(404, "Kopplingen finns inte.");
    await tx.connectorActivation.deleteMany({ where: { id: activation.id, organizationId: actor.organizationId } });
    await audit(tx, actor, "connector_activation_removed", `${activation.template.name}: kopplingen och dess nycklar togs bort.`);
  });
}

/** The company's values with the secrets opened, for one call on the server. Never sent to a page. */
async function companyValues(organizationId: string, activation: { id: string; settings: unknown; secrets: unknown }): Promise<ConnectorValues> {
  const secrets: Record<string, string> = {};
  for (const [field, stored] of Object.entries(secretsOf(activation.secrets))) {
    try { secrets[field] = await openCompanyKey(organizationId, secretKeyId(activation.id, field), stored.cipher); } catch {
      throw new ApiError(409, "En sparad nyckel kan inte läsas. Klistra in den igen.");
    }
  }
  return { settings: settingsOf(activation.settings), secrets };
}

/** Kontrollera for the company: the definition's test call (a GET) with the company's own values; the result is kept on the row. */
export async function testActivation(actor: Actor, activationId: string, transport?: RunTransport): Promise<RunResult> {
  const activation = await prisma.connectorActivation.findFirst({ where: { id: activationId, organizationId: actor.organizationId } });
  if (!activation) throw new ApiError(404, "Kopplingen finns inte.");
  const definition = await companyDefinition(prisma, activation.templateId, activation.version);
  const result = await runLogged({ organizationId: actor.organizationId, activation, definition, operationId: definition.testOperation, input: {}, transport, source: { via: "person", actorId: actor.userId }, kind: "test" });
  await prisma.connectorActivation.updateMany({ where: { id: activation.id, organizationId: actor.organizationId }, data: { lastTestAt: new Date(), lastTestOk: result.ok, lastTestMessage: short(result.message) } });
  return result;
}

type ActivationRow = { id: string; organizationId: string; templateId: string; settings: unknown; secrets: unknown; oauth: unknown };

/**
 * One call of a company's connection, with everything a call needs done in one place: the company's values opened, the OAuth 2
 * token fetched when the definition asks for one (and fetched once more when the other system answers 401), and a row in the run
 * log whatever the outcome. A sign-in that cannot be had is an outcome like any other – the call is then never made.
 */
async function runLogged(input: { organizationId: string; activation: ActivationRow; definition: ConnectorDefinition; operationId: string; input: Record<string, string>; transport?: RunTransport; source: RunSource; kind: RunKind; page?: Parameters<typeof runOperation>[0]["page"] }): Promise<RunResult> {
  const { organizationId, activation, definition } = input;
  const started = Date.now();
  const values = await companyValues(organizationId, activation);
  const withToken = Boolean(oauthOf(definition));
  const call = async (force: boolean): Promise<RunResult> => {
    let token: string | undefined;
    if (withToken) {
      try { token = await accessToken(activation, definition, values, { force, transport: input.transport, source: input.source }); } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        return { ok: false, status: null, outcome: "request", durationMs: Math.max(0, Date.now() - started), message: error.message, preview: "", contentType: null };
      }
    }
    return runOperation({ definition, operationId: input.operationId, values: { ...values, input: input.input, ...(token ? { accessToken: token } : {}) }, transport: input.transport, page: input.page });
  };
  let result = await call(false);
  if (withToken && result.status === 401) result = await call(true);
  await logRun({ organizationId, templateId: activation.templateId, operationId: input.operationId, kind: input.kind, via: input.source.via, actorId: input.source.actorId, ok: result.ok, status: result.status, outcome: result.outcome, durationMs: result.durationMs });
  return result;
}

/**
 * One call of a company's switched-on connection, for server code that uses the engine (none yet in this round; the next rounds move
 * existing connections here step by step). The company comes from the caller's own context, never from the request.
 */
export async function runCompanyOperation(organizationId: string, templateKey: string, operationId: string, input: Record<string, string> = {}, transport?: RunTransport, source: RunSource = { via: "system" }) {
  const activation = await prisma.connectorActivation.findFirst({ where: { organizationId, enabled: true, template: { key: templateKey, status: "published" } } });
  if (!activation) throw new ApiError(409, "Kopplingen är inte påslagen för företaget.");
  const definition = await companyDefinition(prisma, activation.templateId, activation.version);
  return runLogged({ organizationId, activation, definition, operationId, input, transport, source, kind: "call" });
}

/**
 * A whole list through a company's connection, page by page as the definition says (./list.ts), for Workflow's own code. Only a
 * call that reads and describes itself. The rows come back cut down to the fields the definition names, and `mapped` holds the same
 * rows keyed by Workflow's own field names (fältmappning). Every page is a call of its own in the run log.
 */
export async function runCompanyList(organizationId: string, templateKey: string, operationId: string, input: Record<string, string> = {}, transport?: RunTransport, source: RunSource = { via: "system" }): Promise<ListReading & { mapped: MappedRow[] }> {
  const activation = await prisma.connectorActivation.findFirst({ where: { organizationId, enabled: true, template: { key: templateKey, status: "published" } } });
  if (!activation) throw new ApiError(409, "Kopplingen är inte påslagen för företaget.");
  const definition = await companyDefinition(prisma, activation.templateId, activation.version);
  const op = definition.operations.find((item) => item.id === operationId);
  if (!op || !describesItself(op) || op.effect !== "read") throw new ApiError(409, "Anropet läser ingen lista.");
  const reading = await readList(op, (page) => runLogged({ organizationId, activation, definition, operationId, input, transport, source, kind: "call", page }));
  return { ...reading, mapped: mappedRows(op.returns, reading.answer) };
}

// ---------------------------------------------------------------- OAuth 2: the code flow (the company's admin)

/** Anslut: where the admin's browser goes to sign in at the other system. The connection's own values must be saved first. */
export async function startActivationOAuth(actor: Actor, activationId: string, redirectUri: string): Promise<{ url: string }> {
  const activation = await prisma.connectorActivation.findFirst({ where: { id: activationId, organizationId: actor.organizationId }, include: { template: { select: { name: true, status: true } } } });
  if (!activation) throw new ApiError(404, "Kopplingen finns inte.");
  if (activation.template.status !== "published") throw new ApiError(409, "Kopplingen är tillbakadragen.");
  const definition = await companyDefinition(prisma, activation.templateId, activation.version);
  const missing = missingFields(definition, settingsOf(activation.settings), new Set(Object.keys(secretsOf(activation.secrets))));
  if (missing.length) throw new ApiError(400, `Fyll i ${missing.join(", ")} och spara först.`);
  const started = await startAuthorization(actor, activation, definition, await companyValues(actor.organizationId, activation), redirectUri);
  await audit(prisma, actor, "connector_oauth_started", `${activation.template.name}: inloggning hos tjänsten påbörjad.`);
  return started;
}

/** The other system's answer to Anslut, for the company and the person in the session. Never throws for a refused or late answer. */
export async function completeActivationOAuth(actor: Actor, input: { state: string | null; code: string | null; error: string | null; redirectUri: string }, transport?: RunTransport): Promise<OAuthCallbackResult> {
  const activation = await pendingActivation(actor.organizationId, input.state);
  if (!activation) return "expired";
  const template = await prisma.connectorTemplate.findUnique({ where: { id: activation.templateId }, select: { name: true } });
  let result: OAuthCallbackResult;
  try {
    const definition = await companyDefinition(prisma, activation.templateId, activation.version);
    result = await completeAuthorization(actor, activation, definition, await companyValues(actor.organizationId, activation), input, transport);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    result = "failed";
  }
  await audit(prisma, actor, "connector_oauth_finished", `${template?.name ?? "Kopplingen"}: ${result === "connected" ? "ansluten genom inloggning hos tjänsten" : "inloggningen hos tjänsten blev inte klar"}.`);
  return result;
}

/** Koppla från: the connection's tokens are removed here. The company's keys and the connection itself stay. */
export async function disconnectActivationOAuth(actor: Actor, activationId: string) {
  const activation = await prisma.connectorActivation.findFirst({ where: { id: activationId, organizationId: actor.organizationId }, include: { template: { select: { name: true } } } });
  if (!activation) throw new ApiError(404, "Kopplingen finns inte.");
  await clearOAuth(activation);
  await audit(prisma, actor, "connector_oauth_disconnected", `${activation.template.name}: inloggningen hos tjänsten togs bort.`);
}

/**
 * The company's switched-on connections with the version each runs, for the register (./register-server.ts). Only what is published
 * and on; never a secret. Every query names the company.
 */
export async function companyConnections(organizationId: string, client: Client = prisma) {
  const rows = await client.connectorActivation.findMany({
    where: { organizationId, enabled: true, template: { status: "published" } }, orderBy: { template: { name: "asc" } },
    select: { id: true, aiUse: true, aiShare: true, mcpUse: true, template: { select: { key: true, name: true } }, templateVersion: { select: { definition: true, status: true } } },
  });
  return rows.flatMap((row) => {
    const parsed = row.templateVersion.status === "published" ? parseDefinition(row.templateVersion.definition) : null;
    return parsed?.ok ? [{ activationId: row.id, key: row.template.key, name: row.template.name, aiUse: row.aiUse, aiShare: row.aiUse && row.aiShare, mcpUse: row.mcpUse, definition: parsed.definition }] : [];
  });
}
