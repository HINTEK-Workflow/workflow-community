import { customerTitle } from "@/lib/kfid/customer-name";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError, type Context } from "@/lib/kfid/server";
import {
  canEditItem, canReadItem, canWithdraw, itemFieldsSchema, itemInputSchema, itemTimeProblem, itemTotal, isLow, maintenanceAccess, moveProblem, PART_LIMIT, partDepth, partInputSchema, partIsActive, partPath, partStatusOf, rootOf,
  subtreeIds, type ItemFields, type PartListItem, type ItemSource, type ItemStatus, type MaintenanceCaller,
} from "./model";
import { maintenanceDowntimeMinutes } from "@/lib/workflow/maintenance";
import { jobOnPartWhere, NO_JOB_ON_MACHINE } from "@/lib/kfid/job-access";
import { placePath } from "./place-model";
import { signalLabel } from "@/lib/machine/signals";
import { checklistText, readChecklist, tickChecklist, type ChecklistRow } from "./plan-model";
import { partSnapshot } from "@/lib/traceability/record-changes";
import { recordChange } from "@/lib/traceability/record-changes-server";
import { plantTemplate, plantTemplateNotes } from "./plant-templates";
import { capRefusal, effectiveCap, MACHINE_CAP_DEFAULT } from "./caps";
import { machinePosition, nextPosition } from "./location";
import { partRemoval, type PartFiles, type Removal } from "./removal";

/**
 * Underhåll (2026-10-30) on the server: the machine tree and the maintenance items. The store is ./store-server.ts,
 * the cost and downtime per machine ./cost-server.ts. Every query is bound to the caller's company (and the database checks
 * it again: composite keys and same-company triggers, migration 20261031090000_maintenance_module). The route
 * (app/api/maintenance) checks the session, Cloud write access and Origin; this file checks the rights.
 */

export type Db = Prisma.TransactionClient | typeof prisma;
export const decimal = (value: Prisma.Decimal | null | undefined) => value === null || value === undefined ? null : Number(value.toString());

export const callerOf = (ctx: Context): MaintenanceCaller => ({ organizationId: ctx.organizationId, userId: ctx.user.id, admin: ctx.admin, permissions: ctx.workflowPermissions, storageMode: ctx.organization.storageMode });

/** The module itself (menu item Underhåll): Cloud and the right. A Local company never gets here (the menu hides it). */
export function requireMaintenance(caller: MaintenanceCaller, need: "read" | "edit") {
  const access = maintenanceAccess(caller);
  if (!access.cloud) throw new ApiError(409, "Underhåll finns bara med serverlagring.");
  if (!access[need]) throw new ApiError(403, need === "read" ? "Du saknar behörighet att se Underhåll." : "Du saknar behörighet att ändra i Underhåll.");
  return access;
}

export async function audit(db: Db, caller: MaintenanceCaller, action: string, detail: string) {
  await db.administrationEvent.create({ data: { actorId: caller.userId, organizationId: caller.organizationId, action, detail: detail.slice(0, 500) } });
}

const NOT_FOUND = "Delen hittades inte.";
const STALE = "Delen har ändrats av någon annan. Läs in den igen.";

// ---------- the tree ----------

export type { PartListItem } from "./model";

/** All parts of the company (bounded), light enough for the tree; the part page reads the rest. */
export async function listParts(caller: MaintenanceCaller): Promise<{ parts: PartListItem[]; truncated: boolean }> {
  requireMaintenance(caller, "read");
  return partsOf(prisma, caller.organizationId);
}

/**
 * Open fault reports per part (the worst status upwards, 2026-10-31): a corrective item still open with Felanmäld set, and an
 * operator's report waiting for approval (it has no item yet). A closed item no longer counts.
 */
export async function reportedPerPart(db: Db, organizationId: string): Promise<Map<string, number>> {
  const [items, waiting] = await Promise.all([
    db.maintenanceItem.groupBy({ by: ["partId"], where: { organizationId, status: "OPEN", type: "CORRECTIVE", reportedAt: { not: null } }, _count: { _all: true } }),
    db.operatorFaultReport.groupBy({ by: ["machineNodeId"], where: { organizationId, status: "pending" }, _count: { _all: true } }),
  ]);
  const out = new Map<string, number>();
  for (const row of items) out.set(row.partId, row._count._all);
  for (const row of waiting) out.set(row.machineNodeId, (out.get(row.machineNodeId) ?? 0) + row._count._all);
  return out;
}

export async function partsOf(db: Db, organizationId: string) {
  const [rows, reported] = await Promise.all([db.machinePart.findMany({
    where: { organizationId }, orderBy: [{ position: "asc" }, { name: "asc" }], take: PART_LIMIT + 1,
    select: { id: true, parentId: true, placeId: true, customerId: true, name: true, partType: true, marking: true, status: true, isActive: true, latitude: true, longitude: true, customer: { select: { name: true, company: true } },
      images: { where: { isMain: true }, select: { id: true }, take: 1 }, _count: { select: { maintenanceItems: { where: { status: "OPEN" } } } } },
  }), reportedPerPart(db, organizationId)]);
  const parts = rows.slice(0, PART_LIMIT).map((row): PartListItem => ({
    id: row.id, parentId: row.parentId, placeId: row.placeId, customerId: row.customerId, ownerName: customerTitle(row.customer), name: row.name, partType: row.partType,
    marking: row.marking, status: partStatusOf(row.status, row.isActive), isActive: row.isActive, mainImageId: row.images[0]?.id ?? null, openItems: row._count.maintenanceItems, reported: reported.get(row.id) ?? 0,
    latitude: row.parentId ? null : row.latitude, longitude: row.parentId ? null : row.longitude,
  }));
  return { parts, truncated: rows.length > PART_LIMIT };
}

/** The customers a tree can belong to (Eget företag is "no customer"); only for someone who may change the tree. */
export async function ownerChoices(caller: MaintenanceCaller) {
  if (!maintenanceAccess(caller).edit) return [];
  const rows = await prisma.customer.findMany({ where: { organizationId: caller.organizationId, deletedAt: null, archivedAt: null, ownCompany: false }, orderBy: [{ company: "asc" }, { name: "asc" }], take: 500, select: { id: true, name: true, company: true } });
  return rows.map((row) => ({ id: row.id, name: row.company || row.name }));
}

async function readPart(db: Db, organizationId: string, id: string) {
  const row = await db.machinePart.findFirst({ where: { id, organizationId } });
  if (!row) throw new ApiError(404, NOT_FOUND);
  return row;
}

async function checkPlacement(db: Db, caller: MaintenanceCaller, partId: string | null, input: { parentId: string | null; customerId: string | null; placeId?: string | null }) {
  const all = await db.machinePart.findMany({ where: { organizationId: caller.organizationId }, select: { id: true, parentId: true, name: true }, take: PART_LIMIT + 1 });
  if (!partId && all.length >= PART_LIMIT) throw new ApiError(422, `Högst ${PART_LIMIT} delar per företag.`);
  // Justerbart tak (0.92.0): a new machine, or a part made into a machine, counts against the company's cap of machines.
  const becomesMachine = !input.parentId && (!partId || Boolean(all.find((row) => row.id === partId)?.parentId));
  if (becomesMachine) {
    const company = await db.organization.findUnique({ where: { id: caller.organizationId }, select: { maintenanceMachineCap: true } });
    const refusal = capRefusal("machine", all.filter((row) => !row.parentId).length, effectiveCap(company?.maintenanceMachineCap, MACHINE_CAP_DEFAULT));
    if (refusal) throw new ApiError(422, refusal);
  }
  const problem = moveProblem(all, partId, input.parentId);
  if (problem) throw new ApiError(422, problem);
  if (input.customerId) {
    if (input.parentId) throw new ApiError(422, "Bara en maskin kan ha en kund som ägare.");
    const customer = await db.customer.findFirst({ where: { id: input.customerId, organizationId: caller.organizationId, deletedAt: null }, select: { id: true } });
    if (!customer) throw new ApiError(404, "Kunden hittades inte.");
  }
  if (input.placeId) {
    if (input.parentId) throw new ApiError(422, "Bara en maskin står på en plats. Delarna följer sin maskin.");
    const place = await db.maintenancePlace.findFirst({ where: { id: input.placeId, organizationId: caller.organizationId }, select: { id: true } });
    if (!place) throw new ApiError(404, "Platsen hittades inte.");
  }
}

export async function createPart(caller: MaintenanceCaller, raw: unknown) {
  requireMaintenance(caller, "edit");
  const input = partInputSchema.parse(raw);
  return prisma.$transaction(async (tx) => {
    await checkPlacement(tx, caller, null, input);
    const position = nextPosition({ latitude: null, longitude: null }, input, !input.parentId);
    const row = await tx.machinePart.create({
      data: { organizationId: caller.organizationId, parentId: input.parentId, ...position, placeId: input.parentId ? null : input.placeId ?? null, customerId: input.parentId ? null : input.customerId, name: input.name, partType: input.partType, marking: input.marking,
        status: input.status, notes: input.notes, runHours: input.runHours ?? null, runHoursAt: input.runHours === null || input.runHours === undefined ? null : new Date(), runHoursOrigin: input.runHours === null || input.runHours === undefined ? null : "person", isActive: partIsActive(input.status), createdById: caller.userId, updatedById: caller.userId },
      select: { id: true, version: true },
    });
    if (!input.parentId) await audit(tx, caller, "maintenance_tree_created", `Underhåll: ny maskin ${input.name}.`);
    await recordChange(tx, { organizationId: caller.organizationId, entityType: "MACHINE", entityId: row.id, actorId: caller.userId, action: "CREATED" });
    return row;
  });
}

/**
 * Skapa från mall (K5.1, 2026-11-28): a machine from one of the generic plant templates (./plant-templates.ts), with its suggested parts
 * under it in one transaction, and the suggested round points in its notes when none were written. The same rights and limits as Ny maskin,
 * and the same fields (ärende #13, 2026-12-03: the map pin, the run hours and the change history were Ny maskin's only; a single object
 * from the catalogue has no parts and is an ordinary machine with its Typ).
 */
export async function createPartFromTemplate(caller: MaintenanceCaller, templateKey: string, raw: unknown) {
  requireMaintenance(caller, "edit");
  const template = plantTemplate(templateKey);
  if (!template) throw new ApiError(404, "Mallen finns inte.");
  const input = partInputSchema.parse(raw);
  if (input.parentId) throw new ApiError(422, "En mall blir en egen maskin, inte en del under en annan.");
  return prisma.$transaction(async (tx) => {
    await checkPlacement(tx, caller, null, input);
    const count = await tx.machinePart.count({ where: { organizationId: caller.organizationId } });
    if (count + 1 + template.parts.length > PART_LIMIT) throw new ApiError(422, `Högst ${PART_LIMIT} delar per företag.`);
    const position = nextPosition({ latitude: null, longitude: null }, input, true);
    const hours = input.runHours ?? null;
    const row = await tx.machinePart.create({
      data: { organizationId: caller.organizationId, parentId: null, ...position, placeId: input.placeId ?? null, customerId: input.customerId, name: input.name, partType: input.partType || template.name, marking: input.marking,
        status: input.status, notes: input.notes || plantTemplateNotes(template), runHours: hours, runHoursAt: hours === null ? null : new Date(), runHoursOrigin: hours === null ? null : "person",
        isActive: partIsActive(input.status), createdById: caller.userId, updatedById: caller.userId },
      select: { id: true, version: true },
    });
    for (const [position, name] of template.parts.entries()) {
      await tx.machinePart.create({ data: { organizationId: caller.organizationId, parentId: row.id, placeId: null, customerId: null, name, partType: "", marking: "", status: "IN_SERVICE", notes: "",
        position, isActive: true, createdById: caller.userId, updatedById: caller.userId } });
    }
    await audit(tx, caller, "maintenance_tree_created", `Underhåll: ny maskin ${input.name} från mallen ${template.name}.`);
    await recordChange(tx, { organizationId: caller.organizationId, entityType: "MACHINE", entityId: row.id, actorId: caller.userId, action: "CREATED" });
    return row;
  });
}

export async function updatePart(caller: MaintenanceCaller, id: string, version: number, raw: unknown) {
  requireMaintenance(caller, "edit");
  // Avveckla (2026-12-01): isActive follows the status, whatever an older page sends.
  const parsed = partInputSchema.parse(raw);
  const input = { ...parsed, isActive: partIsActive(parsed.status) };
  return prisma.$transaction(async (tx) => {
    const current = await readPart(tx, caller.organizationId, id);
    // A save that names no place keeps the one it has; a part moved in under another leaves its place, it follows its machine.
    const placeId = input.parentId ? null : input.placeId === undefined ? current.placeId : input.placeId;
    const moved = current.parentId !== input.parentId || current.placeId !== placeId;
    if (moved || current.customerId !== input.customerId) await checkPlacement(tx, caller, id, { ...input, placeId });
    // Left out: unchanged. A person's value is the part's from then on; a machine value that waited has had its answer.
    const runHours = input.runHours === undefined ? current.runHours : input.runHours;
    const runHoursChanged = current.runHours !== runHours;
    const runHoursAnswered = runHoursChanged || runHours === current.runHoursHeld;
    // Kartnål (0.92.0): a part moved in under a machine leaves its pin, it follows its machine; left out keeps the pin.
    const position = nextPosition(current, input, !input.parentId);
    const updated = await tx.machinePart.updateMany({
      where: { id, organizationId: caller.organizationId, version },
      data: { parentId: input.parentId, placeId, ...position, customerId: input.parentId ? null : input.customerId, name: input.name, partType: input.partType, marking: input.marking, status: input.status, notes: input.notes,
        runHours, ...(runHoursChanged ? { runHoursAt: runHours === null ? null : new Date(), runHoursOrigin: runHours === null ? null : "person" } : {}), ...(runHoursAnswered ? { runHoursHeld: null, runHoursHeldAt: null, runHoursHeldReason: null } : {}), isActive: input.isActive, updatedById: caller.userId, version: { increment: 1 } },
    });
    if (!updated.count) throw new ApiError(409, STALE);
    // Ändringshistorik (K3.2, 2026-11-27): the machine's fields before and after, in the save's transaction.
    await recordChange(tx, { organizationId: caller.organizationId, entityType: "MACHINE", entityId: id, actorId: caller.userId, action: "UPDATED", before: partSnapshot(current),
      after: partSnapshot({ ...current, parentId: input.parentId, placeId, customerId: input.parentId ? null : input.customerId, name: input.name, partType: input.partType, marking: input.marking, status: input.status, notes: input.notes, runHours, isActive: input.isActive }) });
    if (current.isActive !== input.isActive) await audit(tx, caller, "maintenance_part_paused", `Underhåll: ${input.name} ${input.isActive ? "i drift igen" : "avvecklad"}.`);
    if (moved) await audit(tx, caller, "maintenance_part_moved", `Underhåll: flyttade ${input.name}.`);
    // Hours are never lowered in silence, also not by a person. A new counter: each plan on run hours keeps the hours it has left.
    if (current.runHours !== null && runHours !== null && runHours < current.runHours) {
      await tx.maintenancePlan.updateMany({ where: { organizationId: caller.organizationId, partId: id, unit: "RUN_HOURS", nextRunHours: { not: null } }, data: { nextRunHours: { decrement: current.runHours - runHours } } });
      await audit(tx, caller, "maintenance_run_hours_lowered", `Underhåll: ${input.name}: drifttimmarna sänktes från ${current.runHours} till ${runHours}.`);
    }
    return { id, version: version + 1 };
  });
}

/**
 * A part is removed only when nothing hangs on it: nothing under it, no maintenance items, no store log rows, no work orders.
 * Otherwise it is avvecklad (status Avvecklad, isActive false), so its history stays. Its pictures go with it.
 */
export async function deletePart(caller: MaintenanceCaller, id: string): Promise<{ removedFiles: string[] }> {
  requireMaintenance(caller, "edit");
  return prisma.$transaction(async (tx) => {
    const part = await readPart(tx, caller.organizationId, id);
    const refusal = await partRemovalRefusal(tx, caller.organizationId, id);
    if (refusal) throw new ApiError(409, refusal);
    return removePartRow(tx, caller, part);
  });
}

/** Ta bort's rule, in words, or null: what hangs on the part. Also lib/maintenance/remove-unplaced.ts goes by it. */
export async function partRemovalRefusal(db: Db, organizationId: string, id: string): Promise<string | null> {
  return (await partRemovalOf(db, organizationId, id))?.text ?? null;
}

/** The same rule with its kind (./removal.ts): parts under it block; history means Avveckla. Read before the question (?part=removal). */
export async function partRemovalOf(db: Db, organizationId: string, id: string): Promise<Removal> {
  const [children, history] = await Promise.all([db.machinePart.count({ where: { organizationId, parentId: id } }), partHistoryCounts(db, organizationId, id)]);
  return partRemoval({ children, ...history });
}

async function partHistoryCounts(db: Db, organizationId: string, id: string) {
  const [items, moves, orders] = await Promise.all([
    db.maintenanceItem.count({ where: { organizationId, partId: id } }),
    db.storeTransaction.count({ where: { organizationId, machinePartId: id } }),
    db.workflowTask.count({ where: { organizationId, machinePartId: id } }),
  ]);
  return { items, moves, orders };
}

export async function partHistoryRefusal(db: Db, organizationId: string, id: string): Promise<string | null> {
  return partRemoval({ children: 0, ...(await partHistoryCounts(db, organizationId, id)) })?.text ?? null;
}

/**
 * Ta bort's answer before the question (2026-12-01): only a part of the caller's company (404 otherwise). Since 0.98.0 also how many
 * pictures and documents of its own go with it, so the question says so before (nothing is removed without a question).
 */
export async function partRemovalCheck(caller: MaintenanceCaller, id: string): Promise<{ removal: Removal; files: PartFiles }> {
  requireMaintenance(caller, "read");
  await readPart(prisma, caller.organizationId, id);
  const [removal, images, documents] = await Promise.all([
    partRemovalOf(prisma, caller.organizationId, id),
    prisma.machinePartImage.count({ where: { organizationId: caller.organizationId, partId: id } }),
    prisma.machineDocument.count({ where: { organizationId: caller.organizationId, machinePartId: id } }),
  ]);
  return { removal, files: { images, documents } };
}

/**
 * The removal itself, after the rule: the row (its pictures' and its own documents' rows follow it), the company's history line, and
 * the files to remove afterwards.
 */
export async function removePartRow(tx: Db, caller: MaintenanceCaller, part: { id: string; name: string }): Promise<{ removedFiles: string[] }> {
  const files = await tx.machinePartImage.findMany({ where: { organizationId: caller.organizationId, partId: part.id }, select: { storagePath: true } });
  // Dokument på maskinen (0.98.0): an infected document has no bytes left.
  const documents = await tx.machineDocument.findMany({ where: { organizationId: caller.organizationId, machinePartId: part.id, storagePath: { not: null } }, select: { storagePath: true } });
  await tx.machinePart.deleteMany({ where: { id: part.id, organizationId: caller.organizationId } });
  await audit(tx, caller, "maintenance_part_removed", `Underhåll: tog bort ${part.name}.`);
  await recordChange(tx, { organizationId: caller.organizationId, entityType: "MACHINE", entityId: part.id, actorId: caller.userId, action: "DELETED" });
  return { removedFiles: [...files.map((file) => file.storagePath), ...documents.flatMap((document) => document.storagePath ? [document.storagePath] : [])] };
}

// ---------- the part page ----------

export type SpareView = {
  linkId: string; itemId: string; name: string; unit: string; ownNumber: number | null; articleNo: string; supplierName: string; quantity: number; total: number; low: boolean; minQuantity: number | null;
  balances: { locationId: string; locationName: string; quantity: number }[];
};
export type ItemListRow = {
  id: string; partId: string; partName: string; status: ItemStatus; source: ItemSource; type: string; priority: string; fault: string; reportedAt: string | null; stoppedAt: string | null; restoredAt: string | null;
  downtimeMinutes: number | null; workOrder: { id: string; title: string; status: string } | null; createdAt: string;
  /** Gör i driftronden (2026-11-27): the plan occurrence's day, and how far its checklist is ("2 av 4 punkter", "" without). */
  planDue: string | null; checklistText: string;
};

const itemListSelect = {
  id: true, partId: true, status: true, source: true, type: true, priority: true, fault: true, reportedAt: true, stoppedAt: true, restoredAt: true, createdAt: true, planDue: true, checklist: true,
  part: { select: { name: true } }, workOrder: { select: { id: true, title: true, status: true } },
} satisfies Prisma.MaintenanceItemSelect;
type ItemListPayload = Prisma.MaintenanceItemGetPayload<{ select: typeof itemListSelect }>;
const iso = (value: Date | null) => value?.toISOString() ?? null;
export function itemListRow(row: ItemListPayload): ItemListRow {
  const times = { stoppedAt: iso(row.stoppedAt), restoredAt: iso(row.restoredAt) };
  return {
    id: row.id, partId: row.partId, partName: row.part.name, status: row.status as ItemStatus, source: row.source as ItemSource, type: row.type, priority: row.priority, fault: row.fault,
    reportedAt: iso(row.reportedAt), ...times, downtimeMinutes: maintenanceDowntimeMinutes(times), workOrder: row.workOrder, createdAt: row.createdAt.toISOString(),
    planDue: row.planDue, checklistText: checklistText(readChecklist(row.checklist)),
  };
}

export async function sparesOf(db: Db, organizationId: string, partId: string): Promise<SpareView[]> {
  const links = await db.machinePartArticle.findMany({
    where: { organizationId, partId }, orderBy: { createdAt: "asc" }, take: 100,
    select: { id: true, quantity: true, item: { select: { id: true, name: true, unit: true, ownNumber: true, articleNo: true, supplierName: true, minQuantity: true, balances: { select: { locationId: true, quantity: true, location: { select: { name: true, isActive: true, position: true } } } } } } },
  });
  return links.map((link) => {
    const balances = link.item.balances.filter((row) => row.location.isActive).sort((a, b) => a.location.position - b.location.position || a.location.name.localeCompare(b.location.name, "sv"))
      .map((row) => ({ locationId: row.locationId, locationName: row.location.name, quantity: decimal(row.quantity) ?? 0 }));
    const total = itemTotal(balances);
    const min = decimal(link.item.minQuantity);
    return { linkId: link.id, itemId: link.item.id, name: link.item.name, unit: link.item.unit, ownNumber: link.item.ownNumber, articleNo: link.item.articleNo, supplierName: link.item.supplierName, quantity: decimal(link.quantity) ?? 1, total, low: isLow(total, min), minQuantity: min, balances };
  });
}

export async function getPart(caller: MaintenanceCaller, id: string) {
  const access = requireMaintenance(caller, "read");
  const part = await prisma.machinePart.findFirst({ where: { id, organizationId: caller.organizationId }, include: { customer: { select: { name: true, company: true } } } });
  if (!part) throw new ApiError(404, NOT_FOUND);
  const [all, places] = await Promise.all([
    prisma.machinePart.findMany({ where: { organizationId: caller.organizationId }, select: { id: true, parentId: true, placeId: true, name: true, latitude: true, longitude: true }, take: PART_LIMIT }),
    prisma.maintenancePlace.findMany({ where: { organizationId: caller.organizationId }, select: { id: true, parentId: true, name: true, level: true, latitude: true, longitude: true }, take: 2000 }),
  ]);
  const below = subtreeIds(all, id);
  const machine = all.find((row) => row.id === rootOf(all, id));
  // Kartnål (0.92.0): the machine's own pin or its place's; a part shows its machine's.
  const position = machine ? machinePosition({ latitude: machine.latitude, longitude: machine.longitude, placeId: machine.placeId }, places) : null;
  const [images, spares, items, signals, sources, workOrders, feed] = await Promise.all([
    prisma.machinePartImage.findMany({ where: { organizationId: caller.organizationId, partId: id }, orderBy: [{ isMain: "desc" }, { createdAt: "asc" }], select: { id: true, filename: true, isMain: true } }),
    sparesOf(prisma, caller.organizationId, id),
    prisma.maintenanceItem.findMany({ where: { organizationId: caller.organizationId, partId: { in: below } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 30, select: itemListSelect }),
    prisma.machineSignal.findMany({ where: { organizationId: caller.organizationId, machinePartId: id }, orderBy: { key: "asc" }, take: 50, select: { id: true, key: true, name: true, source: { select: { name: true } } } }),
    prisma.machineSource.findMany({ where: { organizationId: caller.organizationId, machinePartId: id }, orderBy: { name: "asc" }, take: 20, select: { id: true, name: true } }),
    openWorkOrdersOf(prisma, caller.organizationId, below),
    prisma.machineSignal.findFirst({ where: { organizationId: caller.organizationId, machinePartId: id, runHoursFeed: true, status: "active" }, select: { key: true, name: true, source: { select: { name: true } } } }),
  ]);
  return {
    part: {
      id: part.id, parentId: part.parentId, placeId: part.placeId, customerId: part.customerId, ownerName: customerTitle(part.customer), name: part.name, partType: part.partType, marking: part.marking,
      status: partStatusOf(part.status, part.isActive), notes: part.notes, runHours: part.runHours, runHoursAt: iso(part.runHoursAt), runHoursOrigin: part.runHoursOrigin === "machine" ? "machine" as const : "person" as const,
      /** The signal that feeds the hours, and a machine value it does not use (only while the signal still feeds them). */
      runHoursFeed: feed ? { signalName: signalLabel(feed), sourceName: feed.source.name } : null,
      runHoursHeld: feed && part.runHoursHeld !== null ? { value: part.runHoursHeld, reason: part.runHoursHeldReason ?? "lower", at: iso(part.runHoursHeldAt) } : null,
      isActive: part.isActive, version: part.version, path: partPath(all, id),
      /** Maskin 0, Komponent 1, Del 2 and deeper. */
      depth: partDepth(all, id),
      /** The place of the part's machine, from the top ([] = Utan plats). */
      placePath: placePath(places, machine?.placeId),
      machinePlaceId: machine?.placeId ?? null,
      /** The machine's own pin (only on the machine itself; null = Samma som platsen) and where it is shown. */
      latitude: part.parentId ? null : part.latitude, longitude: part.parentId ? null : part.longitude,
      position,
    },
    images: images.map((image) => ({ id: image.id, name: image.filename, isMain: image.isMain })),
    spares, items: items.map(itemListRow),
    signals: signals.map((signal) => ({ id: signal.id, name: signal.name || signal.key, sourceName: signal.source.name })),
    sources, workOrders,
    canEdit: access.edit, canWithdraw: canWithdraw(access), canOrder: access.edit, pricesVisible: access.prices,
  };
}

/**
 * Maskinen via jobbet (beslut 10, 2026-11-01): for someone with an open job on exactly this part, or the module's read
 * right. The part's name and place in the tree, its history and its spare parts; no notes, images, balances per location, costs,
 * signals or links to other work orders. lib/kfid/job-access.ts says what a job is.
 */
export async function jobPartCard(caller: MaintenanceCaller, id: string) {
  const access = maintenanceAccess(caller);
  if (!access.cloud) throw new ApiError(403, NO_JOB_ON_MACHINE);
  const job = access.read ? null : await prisma.workflowTask.findFirst({ where: jobOnPartWhere(caller.organizationId, caller.userId, id), select: { id: true } });
  if (!access.read && !job) throw new ApiError(403, NO_JOB_ON_MACHINE);
  const part = await prisma.machinePart.findFirst({ where: { id, organizationId: caller.organizationId }, select: { id: true, name: true, partType: true, marking: true, status: true, customer: { select: { name: true, company: true } } } });
  if (!part) throw new ApiError(access.read ? 404 : 403, access.read ? NOT_FOUND : NO_JOB_ON_MACHINE);
  const [all, places, items, spares] = await Promise.all([
    prisma.machinePart.findMany({ where: { organizationId: caller.organizationId }, select: { id: true, parentId: true, placeId: true, name: true }, take: PART_LIMIT }),
    prisma.maintenancePlace.findMany({ where: { organizationId: caller.organizationId }, select: { id: true, parentId: true, name: true, level: true }, take: 2000 }),
    prisma.maintenanceItem.findMany({ where: { organizationId: caller.organizationId, partId: id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20, select: { id: true, status: true, type: true, fault: true, createdAt: true, restoredAt: true } }),
    sparesOf(prisma, caller.organizationId, id),
  ]);
  return {
    part: { id: part.id, name: part.name, partType: part.partType, marking: part.marking, status: partStatusOf(part.status), ownerName: customerTitle(part.customer), path: [...placePath(places, all.find((row) => row.id === rootOf(all, id))?.placeId), ...partPath(all, id)] },
    history: items.map((item) => ({ id: item.id, status: item.status as ItemStatus, type: item.type, fault: item.fault, createdAt: item.createdAt.toISOString(), restoredAt: iso(item.restoredAt) })),
    spares: spares.map((spare) => ({ itemId: spare.itemId, name: spare.name, unit: spare.unit, ownNumber: spare.ownNumber, articleNo: spare.articleNo, quantity: spare.quantity, total: spare.total })),
  };
}
export type JobPartCard = Awaited<ReturnType<typeof jobPartCard>>;

/** Open work orders on the part (and below): its own, or holding an item on it – where a spare part can be put. */
export async function openWorkOrdersOf(db: Db, organizationId: string, partIds: string[]) {
  const rows = await db.workflowTask.findMany({
    where: { organizationId, kind: "WORK_ORDER", status: { notIn: ["COMPLETED", "CANCELLED"] }, OR: [{ machinePartId: { in: partIds } }, { maintenanceItems: { some: { partId: { in: partIds } } } }] },
    orderBy: { updatedAt: "desc" }, take: 20, select: { id: true, title: true, status: true, maintenanceDue: true, plannedStartDate: true, dueDate: true },
  });
  // Uttaget visar datumet (ärende #25): a plan's occurrences share a name, so each says its day (the plan's, else Start, else Klart senast).
  return rows.map(({ maintenanceDue, plannedStartDate, dueDate, ...row }) => ({ ...row, day: maintenanceDue || plannedStartDate || dueDate || "" }));
}

// ---------- images (bytes in lib/kfid/storage.ts, the route app/api/maintenance/images) ----------

export async function requireImageUpload(caller: MaintenanceCaller, partId: string) {
  requireMaintenance(caller, "edit");
  const part = await readPart(prisma, caller.organizationId, partId);
  if (await prisma.machinePartImage.count({ where: { organizationId: caller.organizationId, partId } }) >= 30) throw new ApiError(400, "Högst 30 bilder per del.");
  return part;
}
export async function readableImage(caller: MaintenanceCaller, imageId: string) {
  requireMaintenance(caller, "read");
  const image = await prisma.machinePartImage.findFirst({ where: { id: imageId, organizationId: caller.organizationId } });
  if (!image) throw new ApiError(404, "Bilden hittades inte.");
  return image;
}
/** A new picture becomes the main picture when the part has none. */
export async function addImage(caller: MaintenanceCaller, partId: string, file: { filename: string; storagePath: string; mimeType: string; size: number }) {
  return prisma.$transaction(async (tx) => {
    const hasMain = await tx.machinePartImage.count({ where: { organizationId: caller.organizationId, partId, isMain: true } });
    return tx.machinePartImage.create({ data: { organizationId: caller.organizationId, partId, isMain: !hasMain, ...file, createdById: caller.userId }, select: { id: true, isMain: true } });
  });
}
export async function setMainImage(caller: MaintenanceCaller, imageId: string) {
  requireMaintenance(caller, "edit");
  const image = await readableImage(caller, imageId);
  await prisma.$transaction(async (tx) => {
    await tx.machinePartImage.updateMany({ where: { organizationId: caller.organizationId, partId: image.partId, isMain: true }, data: { isMain: false } });
    await tx.machinePartImage.updateMany({ where: { id: image.id, organizationId: caller.organizationId }, data: { isMain: true } });
  });
  return { ok: true };
}
/** Removing the main picture makes the oldest remaining one the main picture. Returns the file to remove. */
export async function removeImage(caller: MaintenanceCaller, imageId: string) {
  requireMaintenance(caller, "edit");
  const image = await readableImage(caller, imageId);
  await prisma.$transaction(async (tx) => {
    await tx.machinePartImage.deleteMany({ where: { id: image.id, organizationId: caller.organizationId } });
    if (image.isMain) {
      const next = await tx.machinePartImage.findFirst({ where: { organizationId: caller.organizationId, partId: image.partId }, orderBy: { createdAt: "asc" }, select: { id: true } });
      if (next) await tx.machinePartImage.updateMany({ where: { id: next.id, organizationId: caller.organizationId }, data: { isMain: true } });
    }
  });
  return image.storagePath;
}

// ---------- maintenance items ----------

const itemSelect = { ...itemListSelect, criticality: true, marking: true, cause: true, causeNote: true, workOrderId: true, version: true, reportedById: true, machineAlarmOrderId: true, instruction: true, maintenancePlanId: true,
  maintenancePlan: { select: { name: true } } } satisfies Prisma.MaintenanceItemSelect;
type ItemPayload = Prisma.MaintenanceItemGetPayload<{ select: typeof itemSelect }>;

export type ItemView = ItemListRow & ItemFields & {
  version: number; workOrderId: string | null; partPath: string[]; canEdit: boolean; canWithdraw: boolean; pricesVisible: boolean;
  /** Vad som ska göras (2026-11-27): the plan's instruction and checklist as they were when the occurrence was made. */
  instruction: string; checklist: ChecklistRow[];
  /** The plan the occurrence comes from when it is done in a round (its name), or null. */
  plan: { id: string; name: string } | null;
  withdrawals: { id: string; itemName: string; unit: string; quantity: number; locationName: string; at: string; byName: string; kind: string; returned: boolean }[];
  spares: SpareView[];
  /** Open work orders on the part where the item can be held (the holder integrates the final choice). */
  workOrders: { id: string; title: string; status: string; /** The order's day (ärende #25), shown when names repeat. */ day?: string }[];
};

async function readItem(db: Db, caller: MaintenanceCaller, id: string) {
  const row = await db.maintenanceItem.findFirst({ where: { id, organizationId: caller.organizationId }, select: itemSelect });
  const access = maintenanceAccess(caller);
  if (!row || !access.cloud || !canReadItem(access, row)) throw new ApiError(404, "Underhållsposten hittades inte.");
  return { row, access };
}

async function names(ids: string[]) {
  const wanted = [...new Set(ids.filter(Boolean))];
  if (!wanted.length) return new Map<string, string>();
  const users = await prisma.user.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true, email: true } });
  return new Map(users.map((user) => [user.id, user.name || user.email || ""]));
}

async function itemView(caller: MaintenanceCaller, row: ItemPayload, access: ReturnType<typeof maintenanceAccess>): Promise<ItemView> {
  const [all, moves, spares, workOrders] = await Promise.all([
    prisma.machinePart.findMany({ where: { organizationId: caller.organizationId }, select: { id: true, parentId: true, name: true }, take: PART_LIMIT }),
    // The newest 100 moves (bounded list): read newest first, shown in time order below.
    prisma.storeTransaction.findMany({ where: { organizationId: caller.organizationId, maintenanceItemId: row.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100,
      select: { id: true, kind: true, change: true, note: true, createdAt: true, userId: true, item: { select: { name: true, unit: true } }, location: { select: { name: true } } } }),
    sparesOf(prisma, caller.organizationId, row.partId),
    openWorkOrdersOf(prisma, caller.organizationId, [row.partId]),
  ]);
  moves.reverse();
  const who = await names(moves.map((move) => move.userId));
  const returned = new Set(moves.filter((move) => move.kind === "RETURN").map((move) => move.note.replace(/^ret:/, "")));
  return {
    ...itemListRow(row), criticality: row.criticality as ItemFields["criticality"], marking: row.marking, cause: row.cause as ItemFields["cause"], causeNote: row.causeNote,
    type: row.type as ItemFields["type"], priority: row.priority as ItemFields["priority"],
    version: row.version, workOrderId: row.workOrderId, partPath: [...partPath(all, row.partId), row.part.name],
    instruction: row.instruction, checklist: readChecklist(row.checklist), plan: row.maintenancePlanId ? { id: row.maintenancePlanId, name: row.maintenancePlan?.name ?? "" } : null,
    canEdit: canEditItem(access, row), canWithdraw: Boolean(row.workOrderId) && canWithdraw(access) && row.workOrder?.status !== "COMPLETED" && row.workOrder?.status !== "CANCELLED", pricesVisible: access.prices,
    withdrawals: moves.filter((move) => move.kind === "WITHDRAWAL").map((move) => ({ id: move.id, itemName: move.item.name, unit: move.item.unit, quantity: -(decimal(move.change) ?? 0), locationName: move.location.name, at: move.createdAt.toISOString(), byName: who.get(move.userId) ?? "", kind: move.kind, returned: returned.has(move.id) })),
    spares, workOrders: row.workOrder && !workOrders.some((order) => order.id === row.workOrder!.id) ? [row.workOrder, ...workOrders] : workOrders,
  };
}

export async function getItem(caller: MaintenanceCaller, id: string) {
  const { row, access } = await readItem(prisma, caller, id);
  return itemView(caller, row, access);
}

/** The items a work order holds (for its task list): with the work order's own read right. */
export async function itemsOfWorkOrder(caller: MaintenanceCaller, workOrderId: string) {
  const access = maintenanceAccess(caller);
  if (!access.cloud || !(access.read || access.workOrderRead)) throw new ApiError(403, "Du saknar behörighet att se arbetsordern.");
  const order = await prisma.workflowTask.findFirst({ where: { id: workOrderId, organizationId: caller.organizationId, kind: "WORK_ORDER" }, select: { id: true, machinePartId: true } });
  if (!order) throw new ApiError(404, "Arbetsordern hittades inte.");
  const rows = await prisma.maintenanceItem.findMany({ where: { organizationId: caller.organizationId, workOrderId }, orderBy: { createdAt: "asc" }, take: 50, select: itemListSelect });
  return { items: rows.map(itemListRow), machinePartId: order.machinePartId, canCreate: access.edit || access.workOrderEdit };
}

async function checkItemLinks(db: Db, caller: MaintenanceCaller, input: { partId: string; workOrderId: string | null }) {
  const part = await db.machinePart.findFirst({ where: { id: input.partId, organizationId: caller.organizationId }, select: { id: true, name: true, isActive: true } });
  if (!part) throw new ApiError(404, NOT_FOUND);
  if (input.workOrderId) {
    const order = await db.workflowTask.findFirst({ where: { id: input.workOrderId, organizationId: caller.organizationId, kind: "WORK_ORDER" }, select: { id: true, status: true } });
    if (!order) throw new ApiError(404, "Arbetsordern hittades inte.");
  }
  return part;
}

const toDate = (value: string | null) => value ? new Date(value) : null;
const fieldData = (fields: ItemFields) => ({
  type: fields.type, priority: fields.priority, criticality: fields.criticality, marking: fields.marking, fault: fields.fault, cause: fields.cause, causeNote: fields.causeNote,
  reportedAt: toDate(fields.reportedAt), stoppedAt: toDate(fields.stoppedAt), restoredAt: toDate(fields.restoredAt),
});

/**
 * A new item: on a work order with the module's or the work order's edit right, without one (a draft) only with the module's.
 * `source` is MANUAL from the pages; the machine alarm and the operator's report use their own (createItemAs).
 */
export async function createItem(caller: MaintenanceCaller, raw: unknown) {
  const input = itemInputSchema.parse(raw);
  const access = maintenanceAccess(caller);
  if (!access.cloud || !canEditItem(access, input)) throw new ApiError(403, "Du saknar behörighet att skapa underhållsposter.");
  return createItemAs(prisma, caller, input, "MANUAL");
}

export async function createItemAs(db: Db, caller: Pick<MaintenanceCaller, "organizationId" | "userId">, input: ReturnType<typeof itemInputSchema.parse>, source: ItemSource,
  extra: { machineAlarmOrderId?: string | null; reportedById?: string | null; /** A plan's occurrence (2026-11-27): what is to be done, and – in a round – the plan and its day. */ plan?: { instruction: string; checklist: ChecklistRow[]; planId?: string; due?: string } } = {}) {
  const problem = itemTimeProblem(input);
  if (problem) throw new ApiError(422, problem);
  await checkItemLinks(db, caller as MaintenanceCaller, input);
  return db.maintenanceItem.create({
    data: { organizationId: caller.organizationId, partId: input.partId, workOrderId: input.workOrderId, ...fieldData(input), status: input.status, source, machineAlarmOrderId: extra.machineAlarmOrderId ?? null,
      reportedById: extra.reportedById ?? null, completedAt: input.status === "DONE" ? new Date() : null, createdById: caller.userId, updatedById: caller.userId,
      ...(extra.plan ? { instruction: extra.plan.instruction.slice(0, 2000), checklist: extra.plan.checklist as unknown as Prisma.InputJsonValue, ...(extra.plan.planId && extra.plan.due ? { maintenancePlanId: extra.plan.planId, planDue: extra.plan.due } : {}) } : {}) },
    select: { id: true, version: true },
  });
}

/**
 * Avvikelse → arbetsorder (2026-10-30): when the protocol the deviation came from is on a machine part, the new work
 * order is on the same part and holds a maintenance item with the deviation's facts (avhjälpande, the fault, the priority,
 * Felanmäld now). Without a part nothing is made: the work order alone carries the deviation in its description. In the
 * transaction that creates the order; bound to the company.
 */
export async function deviationItem(db: Db, input: { organizationId: string; userId: string; workOrderId: string; sourceTaskId: string | null | undefined; facts: ItemFields }) {
  if (!input.sourceTaskId) return null;
  const source = await db.workflowTask.findFirst({ where: { id: input.sourceTaskId, organizationId: input.organizationId }, select: { machinePartId: true } });
  if (!source?.machinePartId) return null;
  await db.workflowTask.updateMany({ where: { id: input.workOrderId, organizationId: input.organizationId, machinePartId: null }, data: { machinePartId: source.machinePartId } });
  return createItemAs(db, input, itemInputSchema.parse({ ...input.facts, partId: source.machinePartId, workOrderId: input.workOrderId }), "MANUAL");
}

/** The item's fields, its status and which work order holds it; the part never changes (make a new item for another part). */
export async function updateItem(caller: MaintenanceCaller, id: string, version: number, raw: unknown) {
  const { row, access } = await readItem(prisma, caller, id);
  const input = itemFieldsSchema.extend({
    status: itemInputSchema.shape.status, workOrderId: itemInputSchema.shape.workOrderId,
    /** Bocka av (2026-11-27): which of the checklist's rows are done, by position; left out = unchanged. */
    checklist: z.array(z.boolean()).max(30).optional(),
  }).parse(raw);
  if (!canEditItem(access, row) || !canEditItem(access, input)) throw new ApiError(403, "Du saknar behörighet att ändra underhållsposten.");
  const problem = itemTimeProblem(input);
  if (problem) throw new ApiError(422, problem);
  if (input.workOrderId !== row.workOrderId) await checkItemLinks(prisma, caller, { partId: row.partId, workOrderId: input.workOrderId });
  // A plan's occurrence in a round that is opened again after the plan made its next one would give two at once.
  if (row.maintenancePlanId && row.planDue && row.status !== "OPEN" && input.status === "OPEN"
    && await prisma.maintenanceItem.count({ where: { organizationId: caller.organizationId, maintenancePlanId: row.maintenancePlanId, planDue: { gt: row.planDue } } }))
    throw new ApiError(409, "Planens nästa tillfälle finns redan. Skapa en ny underhållspost i stället.");
  let checklist: ChecklistRow[] | undefined;
  if (input.checklist) {
    const who = (await names([caller.userId])).get(caller.userId) ?? "";
    const ticked = tickChecklist(readChecklist(row.checklist), input.checklist, { name: who, at: new Date().toISOString() });
    if (!ticked) throw new ApiError(409, "Checklistan har ändrats. Läs in posten igen.");
    checklist = ticked;
  }
  const updated = await prisma.maintenanceItem.updateMany({
    where: { id, organizationId: caller.organizationId, version },
    data: { ...fieldData(input), status: input.status, workOrderId: input.workOrderId, completedAt: input.status === "DONE" ? (row.status === "DONE" ? undefined : new Date()) : null, updatedById: caller.userId, version: { increment: 1 },
      ...(checklist ? { checklist: checklist as unknown as Prisma.InputJsonValue } : {}) },
  });
  if (!updated.count) throw new ApiError(409, "Underhållsposten har ändrats av någon annan. Läs in den igen.");
  return { id, version: version + 1, planId: row.maintenancePlanId };
}

/** Removed only without withdrawals (they would lose their reason); otherwise set it to Utgår. */
export async function deleteItem(caller: MaintenanceCaller, id: string) {
  const { row, access } = await readItem(prisma, caller, id);
  if (!canEditItem(access, row)) throw new ApiError(403, "Du saknar behörighet att ta bort underhållsposten.");
  if (row.source === "MACHINE_ALARM") throw new ApiError(409, "En post från ett maskinlarm tas inte bort. Sätt den till Utgår.");
  // A plan's occurrence in a round would only come back the next night: Utgår says it was skipped, and the next counts from its day.
  if (row.maintenancePlanId) throw new ApiError(409, "Posten hör till en underhållsplan. Sätt den till Utgår i stället, eller pausa planen.");
  if (await prisma.storeTransaction.count({ where: { organizationId: caller.organizationId, maintenanceItemId: id } })) throw new ApiError(409, "Posten har uttag ur förrådet. Sätt den till Utgår i stället.");
  await prisma.$transaction(async (tx) => {
    await tx.maintenanceItem.deleteMany({ where: { id, organizationId: caller.organizationId } });
    await audit(tx, caller, "maintenance_item_removed", `Underhåll: tog bort en underhållspost på ${row.part.name}.`);
  });
  return { ok: true };
}

/**
 * Felanmälan (for the operator page, built by its own agent): a corrective item on one machine part, reported now by the
 * caller, as a draft without a work order (the holder makes or picks the work order). With `stopped` the machine is out of
 * service from now: the item's Ur drift is set and the part's status becomes Ur drift. Needs the module's read right –
 * an operator sees their machines and reports on them, nothing more.
 */
export async function reportFault(caller: MaintenanceCaller, raw: unknown) {
  requireMaintenance(caller, "read");
  const input = itemFieldsSchema.pick({ priority: true, fault: true }).extend({ partId: itemInputSchema.shape.partId, stopped: z.boolean().default(false) }).parse(raw);
  const now = new Date().toISOString();
  return prisma.$transaction(async (tx) => {
    const created = await createItemAs(tx, caller, itemInputSchema.parse({ partId: input.partId, workOrderId: null, type: "CORRECTIVE", priority: input.priority, fault: input.fault, reportedAt: now, stoppedAt: input.stopped ? now : null }), "OPERATOR", { reportedById: caller.userId });
    if (input.stopped) {
      const before = await tx.machinePart.findFirst({ where: { id: input.partId, organizationId: caller.organizationId } });
      await tx.machinePart.updateMany({ where: { id: input.partId, organizationId: caller.organizationId }, data: { status: "OUT_OF_SERVICE", updatedById: caller.userId, version: { increment: 1 } } });
      // Ändringshistorik (K3.2): the machine went out of service with the fault report.
      if (before) await recordChange(tx, { organizationId: caller.organizationId, entityType: "MACHINE", entityId: before.id, actorId: caller.userId, action: "UPDATED", before: partSnapshot(before), after: partSnapshot({ ...before, status: "OUT_OF_SERVICE" }) });
    }
    return created;
  });
}
