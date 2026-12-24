import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ApiError, requireCloudStorage, requireCloudWriteAccess, requireModule, type Context } from "@/lib/kfid/server";
import { read, remove, store } from "@/lib/kfid/storage";
import { prepareAttachmentFile } from "@/lib/workflow/attachment-file";
import { maintenanceAccess } from "@/lib/maintenance/model";
import { audit, callerOf, type Db } from "@/lib/maintenance/server";
import { recordChange } from "@/lib/traceability/record-changes-server";
import { clamScan } from "./clamav";
import { scanUpdate, SCAN_MAX_ATTEMPTS, type ScanSetting } from "./scan-config";
import { scanSetting, uploaderNames } from "./server";
import {
  DOCUMENT_INFECTED, DOCUMENT_MISSING, DOCUMENT_NOT_READY, MACHINE_DOCUMENT_EDIT_REFUSAL, MACHINE_DOCUMENT_LIMIT, MACHINE_DOCUMENT_READ_REFUSAL,
  documentDownloadable, machineDocumentOwnerName, machineDocumentView, renamedDocumentName, storedDocumentName,
  type DocumentFilter, type DocumentSort, type DocumentView, type MachineDocumentListQuery,
} from "./model";

/**
 * Dokument på maskinen (0.98.0, 2026-12-02): a file filed directly on a machine in Underhåll (MachineDocument), also when the
 * machine has no customer. Every call as the customers' documents (./server.ts): the session, the company and the membership
 * (context()), the company's data on Workflow's server (requireCloudStorage), the module's right – Underhåll's read for lists and
 * downloads, its edit for uploads, renames and Ta bort – and on every change Cloud's write right and the module Underhåll, with the
 * Origin in the route. Every query is bound to the caller's company, and the database ties a document to a machine of the same
 * company ([machinePartId, organizationId]). The bytes are kept as every other attachment (lib/kfid/storage.ts) and given out only
 * once the virus scan says clean (./scan-config.ts). Ta bort removes the row and its bytes for good, after the page's question.
 * Every change is written to the company's log (as Underhåll's other changes) and to the machine's Ändringshistorik (field Dokument).
 */
export function machineDocumentsAccess(ctx: Pick<Context, "admin" | "workflowPermissions" | "organization">) {
  const access = maintenanceAccess({ admin: ctx.admin, permissions: ctx.workflowPermissions, storageMode: ctx.organization.storageMode });
  return { read: access.read, edit: access.edit };
}
/** The scope a key needs to see machines through the API, MCP or an agent: the one Underhåll's own tools ask for. */
export const MACHINE_DOCUMENTS_API_SCOPE = "tasks:read";
/**
 * Whether Mer › Dokument and Workflow AI's list_documents include the machines' documents: Underhåll's read right, as the machine's tab
 * Dokument, and inside a key's call also the scope Underhåll's tools need.
 */
export function machineDocumentsVisible(ctx: Pick<Context, "admin" | "workflowPermissions" | "organization" | "integration">) {
  return machineDocumentsAccess(ctx).read && (!ctx.integration || ctx.integration.scopes.includes(MACHINE_DOCUMENTS_API_SCOPE));
}
function requireRead(ctx: Context) {
  requireCloudStorage(ctx);
  if (!machineDocumentsAccess(ctx).read) throw new ApiError(403, MACHINE_DOCUMENT_READ_REFUSAL);
}
async function requireEdit(ctx: Context) {
  requireCloudStorage(ctx);
  await requireCloudWriteAccess(ctx);
  requireModule(ctx, "upkeep");
  if (!machineDocumentsAccess(ctx).edit) throw new ApiError(403, MACHINE_DOCUMENT_EDIT_REFUSAL);
}

const select = {
  id: true, name: true, mimeType: true, size: true, machinePartId: true, storagePath: true, scanStatus: true, createdAt: true, uploadedById: true,
  machinePart: { select: { name: true, place: { select: { name: true } }, parent: { select: { name: true, place: { select: { name: true } } } } } },
} as const;
type Loaded = Prisma.MachineDocumentGetPayload<{ select: typeof select }>;
const viewOf = (row: Loaded, names: Map<string, string>): DocumentView => machineDocumentView(row, {
  uploadedBy: names.get(row.uploadedById) ?? "Tidigare medarbetare",
  machine: machineDocumentOwnerName(row.machinePart),
  place: row.machinePart.place?.name ?? row.machinePart.parent?.place?.name ?? null,
});

/** The machine (or part) a document is filed on: only one of the caller's company. */
async function machineFor(ctx: Context, machinePartId: string) {
  const part = await prisma.machinePart.findFirst({ where: { id: machinePartId, organizationId: ctx.organizationId }, select: { id: true, name: true } });
  if (!part) throw new ApiError(404, "Maskinen hittades inte.");
  return part;
}

/** The machine's Ändringshistorik and the company's log, in the change's own transaction. */
async function logChange(db: Db, ctx: Context, machine: { id: string; name: string }, change: { from: string | null; to: string | null }, action: string, detail: string) {
  await audit(db, callerOf(ctx), action, `Underhåll: ${detail}`);
  await recordChange(db, { organizationId: ctx.organizationId, entityType: "MACHINE", entityId: machine.id, actorId: ctx.user.id, action: "UPDATED", before: { document: change.from }, after: { document: change.to } });
}

export async function listMachineDocuments(ctx: Context, query: MachineDocumentListQuery) {
  requireRead(ctx);
  const machine = await machineFor(ctx, query.machinePartId);
  const where = { organizationId: ctx.organizationId, machinePartId: machine.id };
  const [rows, total, pending] = await Promise.all([
    prisma.machineDocument.findMany({ where, select, orderBy: [{ createdAt: "desc" }, { id: "asc" }], skip: (query.page - 1) * query.limit, take: query.limit }),
    prisma.machineDocument.count({ where }),
    prisma.machineDocument.count({ where: { ...where, scanStatus: "pending" } }),
  ]);
  const names = await uploaderNames(ctx.organizationId, rows.map((row) => row.uploadedById));
  // Waiting documents are tried again in the background when a list is read, as the customers' (no scheduled job).
  if (pending || scanSetting().mode === "clamav") void retryWaitingMachineScans(ctx.organizationId).catch(() => undefined);
  return {
    items: rows.map((row) => viewOf(row, names)),
    total, page: query.page, pages: Math.max(1, Math.ceil(total / query.limit)),
    counts: { all: total, pending, trash: 0 },
    canEdit: machineDocumentsAccess(ctx).edit,
    canPurge: false,
    scan: scanSetting().mode,
  };
}

/**
 * Mer › Dokument and list_documents (lib/documents/list-server.ts): the company's machines' documents with the same search, filter
 * and order as the customers', `take` rows after `skip`. The caller has checked machineDocumentsVisible. A customer filter keeps the
 * machines the customer owns; a machine filter one machine and its parts.
 */
export async function searchMachineDocuments(ctx: Context, query: { q?: string; sort: DocumentSort; filter: DocumentFilter; customerId?: string; machinePartId?: string; skip: number; take: number }) {
  const term = query.q?.trim();
  const base: Prisma.MachineDocumentWhereInput = {
    organizationId: ctx.organizationId,
    ...(query.machinePartId ? { OR: [{ machinePartId: query.machinePartId }, { machinePart: { parentId: query.machinePartId } }] } : {}),
    ...(query.customerId ? { machinePart: { customerId: query.customerId } } : {}),
  };
  const search: Prisma.MachineDocumentWhereInput = term ? { OR: [
    { name: { contains: term, mode: "insensitive" } },
    { machinePart: { name: { contains: term, mode: "insensitive" } } },
    { machinePart: { parent: { name: { contains: term, mode: "insensitive" } } } },
    { machinePart: { place: { name: { contains: term, mode: "insensitive" } } } },
  ] } : {};
  const where: Prisma.MachineDocumentWhereInput = { AND: [base, search, query.filter === "pending" ? { scanStatus: "pending" } : {}] };
  const orderBy: Prisma.MachineDocumentOrderByWithRelationInput[] = query.sort === "oldest" ? [{ createdAt: "asc" }, { id: "asc" }]
    : query.sort === "name" ? [{ name: "asc" }, { id: "asc" }]
    : query.sort === "customer" ? [{ machinePart: { name: "asc" } }, { createdAt: "desc" }, { id: "asc" }]
    : [{ createdAt: "desc" }, { id: "asc" }];
  // The papperskorg holds the customers' documents only: a machine's file is removed for good after the question.
  if (query.filter === "trash") return { items: [] as DocumentView[], total: 0, all: await prisma.machineDocument.count({ where: { AND: [base, search] } }), pending: 0 };
  const [rows, total, all, pending] = await Promise.all([
    prisma.machineDocument.findMany({ where, select, orderBy, skip: query.skip, take: query.take }),
    prisma.machineDocument.count({ where }),
    prisma.machineDocument.count({ where: { AND: [base, search] } }),
    prisma.machineDocument.count({ where: { AND: [base, search, { scanStatus: "pending" }] } }),
  ]);
  const names = await uploaderNames(ctx.organizationId, rows.map((row) => row.uploadedById));
  if (pending || scanSetting().mode === "clamav") void retryWaitingMachineScans(ctx.organizationId).catch(() => undefined);
  return { items: rows.map((row) => viewOf(row, names)), total, all, pending };
}

/** The machines that have documents, for Mer › Dokument's filter Maskin (at most 200). */
export async function machineDocumentFacets(ctx: Context) {
  const rows = await prisma.machinePart.findMany({
    where: { organizationId: ctx.organizationId, documents: { some: {} } },
    select: { id: true, name: true, parent: { select: { name: true } } }, orderBy: { name: "asc" }, take: 200,
  });
  return rows.map((row) => ({ id: row.id, name: machineDocumentOwnerName(row) })).sort((a, b) => a.name.localeCompare(b.name, "sv-SE"));
}

export async function uploadMachineDocument(ctx: Context, input: { machinePartId: string; file: File }) {
  await requireEdit(ctx);
  const machine = await machineFor(ctx, input.machinePartId);
  if (await prisma.machineDocument.count({ where: { organizationId: ctx.organizationId, machinePartId: machine.id } }) >= MACHINE_DOCUMENT_LIMIT)
    throw new ApiError(422, `Högst ${MACHINE_DOCUMENT_LIMIT} dokument per maskin.`);
  // The same file types and checks as every other attachment: a picture is turned upright and kept as JPEG.
  const { buffer, mimeType, extension } = await prepareAttachmentFile(input.file);
  const storagePath = await store(buffer, extension);
  const setting = scanSetting();
  let created: Loaded;
  try {
    created = await prisma.$transaction(async (tx) => {
      const row = await tx.machineDocument.create({
        data: { organizationId: ctx.organizationId, machinePartId: machine.id, name: storedDocumentName(input.file.name, extension), storagePath, mimeType, size: buffer.length, scanStatus: setting.mode === "off" ? "unscanned" : "pending", uploadedById: ctx.user.id },
        select,
      });
      await logChange(tx, ctx, machine, { from: null, to: row.name }, "maintenance_document_uploaded", `laddade upp dokumentet ${row.name} på ${machine.name}.`);
      return row;
    });
  } catch (error) { await remove(storagePath); throw error; }
  // Scanned before the answer, so a clean file can be downloaded at once; a scanner that is down leaves it waiting.
  const scanned = setting.mode === "clamav" ? await scanMachineDocument(created.id, setting, buffer) : null;
  const row = scanned ?? created;
  return viewOf(row, await uploaderNames(ctx.organizationId, [row.uploadedById]));
}

/** The file itself, only clean (or unscanned on an installation without a scanner). */
export async function machineDocumentFile(ctx: Context, id: string) {
  requireRead(ctx);
  const row = await prisma.machineDocument.findFirst({ where: { id, organizationId: ctx.organizationId } });
  if (!row) throw new ApiError(404, DOCUMENT_MISSING);
  if (row.scanStatus === "infected") throw new ApiError(410, DOCUMENT_INFECTED);
  if (!documentDownloadable(row.scanStatus, Boolean(row.storagePath))) throw new ApiError(409, DOCUMENT_NOT_READY);
  return { name: row.name, mimeType: row.mimeType, bytes: new Uint8Array(await read(row.storagePath!)) };
}

async function findForChange(ctx: Context, id: string) {
  const row = await prisma.machineDocument.findFirst({ where: { id, organizationId: ctx.organizationId }, select });
  if (!row) throw new ApiError(404, DOCUMENT_MISSING);
  return row;
}

export async function renameMachineDocument(ctx: Context, id: string, next: string) {
  await requireEdit(ctx);
  const row = await findForChange(ctx, id);
  const name = renamedDocumentName(next, row.name);
  if (!name) throw new ApiError(400, "Skriv ett namn på dokumentet.");
  if (name !== row.name) await prisma.$transaction(async (tx) => {
    await tx.machineDocument.updateMany({ where: { id: row.id, organizationId: ctx.organizationId }, data: { name } });
    await logChange(tx, ctx, { id: row.machinePartId, name: row.machinePart.name }, { from: row.name, to: name }, "maintenance_document_renamed", `bytte namn på dokumentet ${row.name} till ${name} på ${row.machinePart.name}.`);
  });
  return viewOf({ ...row, name }, await uploaderNames(ctx.organizationId, [row.uploadedById]));
}

/** Ta bort: the row and its bytes go for good (the page asks first). */
export async function removeMachineDocument(ctx: Context, id: string) {
  await requireEdit(ctx);
  const row = await findForChange(ctx, id);
  await prisma.$transaction(async (tx) => {
    await tx.machineDocument.deleteMany({ where: { id: row.id, organizationId: ctx.organizationId } });
    await logChange(tx, ctx, { id: row.machinePartId, name: row.machinePart.name }, { from: row.name, to: null }, "maintenance_document_removed", `tog bort dokumentet ${row.name} från ${row.machinePart.name}.`);
  });
  if (row.storagePath) await remove(row.storagePath);
  return { ok: true, removed: true };
}

// ---------- the scan (the customers' documents' rule, ./server.ts) ----------

/** Scans one document and records the verdict; an infected file's bytes go at once, an answer that could not be had leaves it waiting. */
export async function scanMachineDocument(id: string, setting: ScanSetting = scanSetting(), bytes?: Uint8Array) {
  if (setting.mode !== "clamav") return null;
  const row = await prisma.machineDocument.findUnique({ where: { id } });
  if (!row?.storagePath || (row.scanStatus !== "pending" && row.scanStatus !== "unscanned")) return null;
  const current = row.scanStatus as "pending" | "unscanned";
  const content = bytes ?? new Uint8Array(await read(row.storagePath).catch(() => Buffer.alloc(0)));
  const verdict = await clamScan(setting.clam, content);
  const change = scanUpdate(verdict, current, new Date());
  // Only while the row is still the one read: a document removed meanwhile is not brought back.
  const updated = await prisma.machineDocument.updateMany({ where: { id, storagePath: row.storagePath, scanStatus: current }, data: { ...change.data, scanAttempts: { increment: 1 } } });
  if (change.removeFile && updated.count) {
    await remove(row.storagePath);
    // Fixed words and ids only: never the file's name or the company's data in the log.
    console.warn("Machine document scan found malware", JSON.stringify({ documentId: id, organizationId: row.organizationId, signature: verdict.result === "infected" ? verdict.signature : "" }));
  }
  return prisma.machineDocument.findUnique({ where: { id }, select });
}

const lastRetry = new Map<string, number>();
const RETRY_EVERY_MS = 60_000;
/** As the customers' documents: a few waiting (or, once a scanner is set up, unscanned) documents at most once a minute per company. */
export async function retryWaitingMachineScans(organizationId: string, now = Date.now()) {
  const setting = scanSetting();
  if (setting.mode !== "clamav") return 0;
  if ((lastRetry.get(organizationId) ?? 0) > now - RETRY_EVERY_MS) return 0;
  lastRetry.set(organizationId, now);
  const due = await prisma.machineDocument.findMany({
    where: { organizationId, storagePath: { not: null }, scanStatus: { in: ["pending", "unscanned"] }, scanAttempts: { lt: SCAN_MAX_ATTEMPTS }, updatedAt: { lt: new Date(now - 30_000) } },
    select: { id: true }, orderBy: { updatedAt: "asc" }, take: 5,
  });
  for (const { id } of due) await scanMachineDocument(id, setting);
  return due.length;
}
