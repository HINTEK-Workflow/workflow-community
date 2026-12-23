import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/kfid/errors";
import { definitionSecretProblem } from "./assist";
import { LIMITS, parseDefinition } from "./definition";
import { parseTemplateMeta, saveDraft, type Actor } from "./store";

/**
 * Export och import av en koppling som JSON (Integrationsmotorn Del 2, 2026-12-20): a connection's definition as one file,
 * so it can be kept, read, compared and moved between installations (Community shares them as files).
 *
 * - What a file holds: the connection's short name, name, category and description, and ONE version's definition. Nothing else
 *   exists to export: a definition names fields and never holds a value, and the library is global – no company, no activation, no
 *   key, no token and no log row is ever part of it (the function below reads only the template and its version).
 * - An import is a DRAFT and nothing more: validated by the same rules as the page (parseDefinition), refused when any text in it
 *   looks like a key, and never published – a person reads it, tries it and publishes it in Kopplingsbiblioteket as always.
 * - Only the installation's superadmin, in a person's own session (lib/api-handlers/superadmin-connectors.ts). No assistant and no
 *   key reaches this: the assistants' way in is ./assist.ts, which writes drafts through Godkänn.
 */
export const TRANSFER_FORMAT = "workflow-connector";
export const TRANSFER_VERSION = 1;

const fileShape = z.object({
  format: z.literal(TRANSFER_FORMAT),
  formatVersion: z.literal(TRANSFER_VERSION),
  key: z.string().max(48),
  name: z.string().max(80),
  category: z.string().max(20).optional(),
  description: z.string().max(500).optional(),
  /** Where the file came from, as text for the reader; never used. */
  exportedFrom: z.object({ version: z.number().int().min(1), status: z.string().max(20) }).strict().optional(),
  definition: z.unknown(),
}).strict();
export type ConnectorFile = z.infer<typeof fileShape>;

/** One version of a connection as a file: the newest when none is named. Reads the library alone. */
export async function exportTemplate(templateId: string, version?: number): Promise<{ fileName: string; file: ConnectorFile }> {
  const template = await prisma.connectorTemplate.findUnique({ where: { id: templateId }, select: { key: true, name: true, category: true, description: true } });
  if (!template) throw new ApiError(404, "Kopplingen finns inte.");
  const row = version
    ? await prisma.connectorTemplateVersion.findUnique({ where: { templateId_version: { templateId, version } }, select: { version: true, status: true, definition: true } })
    : await prisma.connectorTemplateVersion.findFirst({ where: { templateId }, orderBy: { version: "desc" }, select: { version: true, status: true, definition: true } });
  if (!row) throw new ApiError(404, "Versionen finns inte.");
  return {
    fileName: `${template.key}-v${row.version}.json`,
    file: { format: TRANSFER_FORMAT, formatVersion: TRANSFER_VERSION, key: template.key, name: template.name, category: template.category, description: template.description, exportedFrom: { version: row.version, status: row.status }, definition: row.definition },
  };
}

/**
 * Reads a file and checks it, without writing anything: the problems in plain Swedish, or what an import would do. The same check
 * runs again inside importTemplate.
 */
export function checkConnectorFile(raw: unknown): { ok: false; problems: string[] } | { ok: true; file: ConnectorFile; meta: ReturnType<typeof parseTemplateMeta>; definition: Prisma.InputJsonValue } {
  let size = 0;
  try { size = Buffer.byteLength(JSON.stringify(raw) ?? "", "utf8"); } catch { return { ok: false, problems: ["Filen kan inte läsas."] }; }
  if (size > LIMITS.definitionBytes + 2_048) return { ok: false, problems: [`Filen är för stor (högst ${LIMITS.definitionBytes / 1024} kB).`] };
  const parsed = fileShape.safeParse(raw);
  if (!parsed.success) {
    const isFile = raw && typeof raw === "object" && !Array.isArray(raw) && (raw as { format?: unknown }).format === TRANSFER_FORMAT;
    return { ok: false, problems: isFile ? parsed.error.issues.slice(0, 10).map((issue) => `${issue.path.join(".") || "filen"}: ${issue.message}`) : [`Filen är ingen exporterad koppling (format ska vara ${TRANSFER_FORMAT}).`] };
  }
  let meta: ReturnType<typeof parseTemplateMeta>;
  try { meta = parseTemplateMeta({ key: parsed.data.key, name: parsed.data.name, category: parsed.data.category, description: parsed.data.description }); } catch (error) {
    if (error instanceof ApiError) return { ok: false, problems: [error.message] };
    throw error;
  }
  const definition = parseDefinition(parsed.data.definition);
  if (!definition.ok) return { ok: false, problems: definition.problems.map((problem) => `definition: ${problem}`) };
  // A file from elsewhere is read as carefully as a draft from an assistant: nothing in it may look like a key.
  const secret = definitionSecretProblem(definition.definition);
  if (secret) return { ok: false, problems: [secret] };
  return { ok: true, file: parsed.data, meta, definition: definition.definition as unknown as Prisma.InputJsonValue };
}

/**
 * Imports a file as a draft: a new connection with its first draft, or a new draft of the connection with the same short name (its
 * name, category and description are then kept as they are – they are what every company sees). Never published here.
 */
export async function importTemplate(actor: Actor, raw: unknown): Promise<{ templateId: string; key: string; version: number; created: boolean }> {
  const checked = checkConnectorFile(raw);
  if (!checked.ok) throw new ApiError(400, `Filen kan inte importeras: ${checked.problems.join(" ")}`);
  const existing = await prisma.connectorTemplate.findUnique({ where: { key: checked.meta.key }, select: { id: true, status: true } });
  if (existing) {
    if (existing.status === "retired") throw new ApiError(409, "Det finns en tillbakadragen koppling med det kortnamnet. Byt kortnamn (key) i filen.");
    const version = await saveDraft(actor, existing.id, { definition: checked.file.definition, via: "person" });
    await prisma.administrationEvent.create({ data: { actorId: actor.userId, organizationId: actor.organizationId, action: "connector_imported", detail: `Utkast ${version} av ${checked.meta.key} importerat från en fil. Inte publicerat.` } });
    return { templateId: existing.id, key: checked.meta.key, version, created: false };
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const template = await tx.connectorTemplate.create({ data: { ...checked.meta, createdById: actor.userId } });
      await tx.connectorTemplateVersion.create({ data: { templateId: template.id, version: 1, status: "draft", definition: checked.definition, createdVia: "person", createdById: actor.userId } });
      await tx.administrationEvent.create({ data: { actorId: actor.userId, organizationId: actor.organizationId, action: "connector_imported", detail: `Ny koppling importerad från en fil: ${checked.meta.name} (${checked.meta.key}). Inte publicerad.` } });
      return { templateId: template.id, key: checked.meta.key, version: 1, created: true };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ApiError(409, "Det finns redan en koppling med det kortnamnet.");
    throw error;
  }
}
