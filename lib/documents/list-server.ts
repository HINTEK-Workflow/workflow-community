import "server-only";
import { prisma } from "@/lib/db";
import { ApiError, requireCloudStorage, type Context } from "@/lib/kfid/server";
import { organizationModuleOn } from "@/lib/workflow/modules";
import { documentFacets, documentsAccess, listDocuments, scanSetting } from "./server";
import { machineDocumentFacets, machineDocumentsAccess, machineDocumentsVisible, searchMachineDocuments } from "./machine-server";
import { DOCUMENT_MERGE_MAX, mergeDocumentLists, type DocumentListQuery } from "./model";

/**
 * Mer › Dokument and Workflow AI's list_documents (Dokument på maskinen, 0.98.0): the customers' and places' documents
 * (./server.ts, the customers right) and the machines' own (./machine-server.ts, Underhåll's read right – and a key's scope – as the
 * machine's tab) in one list. `source` narrows it to one kind; a customer's place is only the customers', a machine filter only the
 * machines'. With both kinds the first page × limit rows of each are merged in the list's order (at most DOCUMENT_MERGE_MAX).
 * Every check of each kind stays in its own file; this only decides which kinds to read.
 */
export const DOCUMENTS_READ_REFUSAL = "Du saknar behörighet att se dokumenten.";

/**
 * The kinds the list may hold: the person's rights and – while Kunder or Underhåll is on – only the kinds whose module is on (the
 * company "has" them). With both modules off the page is reached only through a direct link and reads what it read before, as every
 * page of a module that is off (the history stays readable).
 */
export function documentKinds(ctx: Pick<Context, "admin" | "workflowPermissions" | "organization" | "integration">) {
  const on = { customers: organizationModuleOn(ctx.organization, "customers"), machines: organizationModuleOn(ctx.organization, "upkeep") };
  const anyOn = on.customers || on.machines;
  const customers = documentsAccess(ctx).read, machines = machineDocumentsVisible(ctx);
  return { customers: customers && (!anyOn || on.customers), machines: machines && (!anyOn || on.machines), any: customers || machines };
}

function kinds(ctx: Context, query: Pick<DocumentListQuery, "source" | "placeId" | "machinePartId">) {
  requireCloudStorage(ctx);
  const shown = documentKinds(ctx);
  if (!shown.any) throw new ApiError(403, DOCUMENTS_READ_REFUSAL);
  const rights = { customers: shown.customers, machines: shown.machines };
  return {
    rights,
    customers: rights.customers && query.source !== "machines" && !query.machinePartId,
    machines: rights.machines && query.source !== "customers" && !query.placeId,
  };
}

export async function listAllDocuments(ctx: Context, query: DocumentListQuery) {
  const read = kinds(ctx, query);
  const extra = {
    /** Byt namn and Ta bort on a machine's row: Underhåll's edit right. */
    canEditMachines: read.rights.machines && machineDocumentsAccess(ctx).edit,
    /** Which kinds the person may see: the page offers the filter Hör till only with both. */
    sources: read.rights,
  };
  const machineQuery = { q: query.q, sort: query.sort, filter: query.filter, customerId: query.customerId, machinePartId: query.machinePartId };
  if (read.customers && !read.machines) return { ...(await listDocuments(ctx, query)), ...extra };
  if (read.machines && !read.customers) {
    const machines = await searchMachineDocuments(ctx, { ...machineQuery, skip: (query.page - 1) * query.limit, take: query.limit });
    return {
      items: machines.items, total: machines.total, page: query.page, pages: Math.max(1, Math.ceil(machines.total / query.limit)),
      counts: { all: machines.all, pending: machines.pending, trash: 0 },
      canEdit: false, canPurge: false, scan: scanSetting().mode, ...extra,
    };
  }
  if (!read.customers && !read.machines) return { items: [], total: 0, page: query.page, pages: 1, counts: { all: 0, pending: 0, trash: 0 }, canEdit: false, canPurge: false, scan: scanSetting().mode, ...extra };
  const window = query.page * query.limit;
  if (window > DOCUMENT_MERGE_MAX) throw new ApiError(400, `Listan visar högst ${DOCUMENT_MERGE_MAX} dokument. Sök eller filtrera för att hitta fler.`);
  const [customers, machines] = await Promise.all([
    listDocuments(ctx, { ...query, page: 1, limit: window }),
    searchMachineDocuments(ctx, { ...machineQuery, skip: 0, take: window }),
  ]);
  const total = customers.total + machines.total;
  return {
    items: mergeDocumentLists([customers.items, machines.items], query.sort, query.page, query.limit),
    total, page: query.page, pages: Math.max(1, Math.ceil(total / query.limit)),
    counts: { all: customers.counts.all + machines.all, pending: customers.counts.pending + machines.pending, trash: customers.counts.trash },
    canEdit: customers.canEdit, canPurge: customers.canPurge, scan: customers.scan, ...extra,
  };
}

/** How many documents a customer's page lists (its tab's figure, 2026-12-21): the same kinds and rights as the list itself, null without. */
export async function countCustomerDocuments(ctx: Context, customerId: string): Promise<number | null> {
  const shown = documentKinds(ctx);
  if (!shown.any) return null;
  const [customers, machines] = await Promise.all([
    shown.customers ? prisma.customerDocument.count({ where: { organizationId: ctx.organizationId, customerId, deletedAt: null } }) : 0,
    shown.machines ? prisma.machineDocument.count({ where: { organizationId: ctx.organizationId, machinePart: { customerId } } }) : 0,
  ]);
  return customers + machines;
}

/** Mer › Dokument's filters: the customers and places with documents (the customers right) and the machines (Underhåll's). */
export async function allDocumentFacets(ctx: Context, customerId?: string | null) {
  const read = kinds(ctx, { source: "all" });
  const customers = read.rights.customers ? await documentFacets(ctx, customerId) : { customers: [], places: [] };
  return { ...customers, machines: read.rights.machines ? await machineDocumentFacets(ctx) : [] };
}
