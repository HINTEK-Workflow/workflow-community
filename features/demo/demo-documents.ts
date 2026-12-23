import { customerTitle } from "@/lib/kfid/customer-name";
import {
  DOCUMENT_MISSING, DOCUMENT_PAGE, documentListQuerySchema, documentChangeSchema, documentView, machineDocumentChangeSchema, machineDocumentListQuerySchema, machineDocumentView,
  mergeDocumentLists, renamedDocumentName, type DocumentRow, type DocumentView, type MachineDocumentRow,
} from "@/lib/documents/model";
import type { DemoDatabase } from "./demo-data";

/**
 * Dokument i demon (0.87.0): /api/documents answered from memory with the same rules as the server (lib/documents/server.ts). Kopplingsbyrån
 * AB's first customers have a few invented documents; renaming, the papperskorg and restoring work in this browser only. Nothing is
 * uploaded (handleDemoRequest refuses every file) and nothing is downloaded: the demo keeps no files, so the rows have no link.
 * Dokument på maskinen (0.98.0): two of the demo's machines have documents of their own, shown in the machine's tab Dokument
 * (/api/maintenance/documents) and in Mer › Dokument with the machine and its place, as lib/documents/list-server.ts merges them.
 * The machines' names and places come from the demo's Underhåll (features/demo/demo-maintenance.ts, `machines`).
 */
export class DemoDocumentsError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
type Context = { db: DemoDatabase; user: { id: string; name: string }; admin: boolean; can: (subject: "customers" | "maintenance", action: "read" | "edit") => boolean; now: Date };
type Request = { method: string; url: URL; body: unknown };
type Row = DocumentRow & { uploadedBy: string };
/** A demo machine's name ("Maskin › Del" for a part) and its place, or null when the part is gone. */
export type DemoMachineLookup = (partId: string) => { name: string; place: string | null } | null;
type MachineRow = MachineDocumentRow & { uploadedBy: string };

const stores = new WeakMap<DemoDatabase, Row[]>();
const machineStores = new WeakMap<DemoDatabase, MachineRow[]>();
const NAMES = ["Ritning elcentral.pdf", "Egenkontroll vid överlämning.pdf", "Serviceavtal 2026.docx", "Mätvärden jordtag.xlsx", "Foto mätartavla.jpg", "Driftinstruktion.pdf"];
/** The machines' own documents: the ventilation unit's and the pump's (demo-maintenance.ts's ids). */
const MACHINE_NAMES: readonly [string, string][] = [
  ["demo-part-ftx1", "Skötselinstruktion FTX1.pdf"], ["demo-part-ftx1", "Filterbyte FTX1.pdf"], ["demo-part-ao-undercentral", "Pumpkurva P2.pdf"],
];
const READ_REFUSAL = "Du saknar behörighet att se dokumenten.";
const MACHINE_EDIT_REFUSAL = "Du saknar behörighet att ändra maskinens dokument.";

const uploaderOf = (ctx: Context) => ctx.db.users.find((user) => user.role === "ADMIN")?.name ?? ctx.db.users[0]?.name ?? "";

function rowsOf(ctx: Context): Row[] {
  let rows = stores.get(ctx.db);
  if (!rows) {
    const customers = ctx.db.customers.filter((customer) => !customer.deletedAt && !customer.ownCompany).slice(0, 3);
    const uploader = uploaderOf(ctx);
    rows = customers.flatMap((customer, index) => {
      const place = ctx.db.facilities.find((facility) => facility.customerId === customer.id) ?? null;
      return NAMES.slice(index * 2, index * 2 + 2).map((name, offset): Row => {
        const at = new Date(ctx.now.getTime() - (index * 2 + offset + 1) * 26 * 3_600_000);
        return { id: `demo-document-${index}-${offset}`, name, mimeType: name.endsWith(".pdf") ? "application/pdf" : name.endsWith(".jpg") ? "image/jpeg" : "application/octet-stream", size: 180_000 + index * 95_000 + offset * 41_000,
          customerId: customer.id, placeId: offset === 1 && place ? place.id : null, storagePath: null, scanStatus: "clean", createdAt: at, deletedAt: null, uploadedBy: uploader };
      });
    });
    stores.set(ctx.db, rows);
  }
  return rows;
}

function machineRowsOf(ctx: Context): MachineRow[] {
  let rows = machineStores.get(ctx.db);
  if (!rows) {
    const uploader = uploaderOf(ctx);
    rows = MACHINE_NAMES.map(([machinePartId, name], index): MachineRow => ({
      id: `demo-machine-document-${index}`, name, mimeType: "application/pdf", size: 240_000 + index * 57_000, machinePartId, storagePath: null, scanStatus: "clean",
      createdAt: new Date(ctx.now.getTime() - (index * 3 + 2) * 20 * 3_600_000), uploadedBy: uploader,
    }));
    machineStores.set(ctx.db, rows);
  }
  return rows;
}

function viewOf(ctx: Context, row: Row): DocumentView {
  const customer = ctx.db.customers.find((item) => item.id === row.customerId);
  const place = row.placeId ? ctx.db.facilities.find((item) => item.id === row.placeId) : null;
  // The demo keeps no files: the row has no link, and Ladda ner says so.
  return { ...documentView(row, { customer: customerTitle(customer), place: place?.name ?? null, uploadedBy: row.uploadedBy }), downloadable: false, href: null };
}
function machineViewOf(row: MachineRow, machine: { name: string; place: string | null }): DocumentView {
  return { ...machineDocumentView(row, { uploadedBy: row.uploadedBy, machine: machine.name, place: machine.place }), downloadable: false, href: null };
}
/** The machines' documents whose machine is still in the demo's tree, with their views. */
const machineViews = (ctx: Context, machines: DemoMachineLookup) =>
  machineRowsOf(ctx).flatMap((row) => { const machine = machines(row.machinePartId); return machine ? [{ row, view: machineViewOf(row, machine) }] : []; });

/** The figure on a customer's tab Dokument (2026-12-21), as Cloud's /api/customer-card; null without the right. */
export const demoDocumentTotal = (ctx: Context, customerId: string): number | null =>
  ctx.can("customers", "read") ? rowsOf(ctx).filter((row) => row.customerId === customerId && !row.deletedAt).length : null;

export function demoDocuments(ctx: Context, request: Request, machines: DemoMachineLookup) {
  const rights = { customers: ctx.can("customers", "read"), machines: ctx.can("maintenance", "read") };
  if (!rights.customers && !rights.machines) throw new DemoDocumentsError(403, READ_REFUSAL);
  const path = request.url.pathname.replace(/\/+$/, "");
  const id = path.startsWith("/api/documents/") ? decodeURIComponent(path.slice("/api/documents/".length)) : null;
  if (request.method === "GET" && !id) {
    const rows = rights.customers ? rowsOf(ctx) : [];
    const own = rights.machines ? machineViews(ctx, machines) : [];
    const params = Object.fromEntries(request.url.searchParams);
    if (params.facets === "1") {
      const customers = ctx.db.customers.filter((customer) => rows.some((row) => row.customerId === customer.id && !row.deletedAt)).map((customer) => ({ id: customer.id, name: customerTitle(customer) }));
      const places = params.customerId ? ctx.db.facilities.filter((place) => rows.some((row) => row.placeId === place.id && !row.deletedAt)).map((place) => ({ id: place.id, name: place.name })) : [];
      const machineList = [...new Map(own.map(({ row, view }) => [row.machinePartId, { id: row.machinePartId, name: view.machineName ?? "" }])).values()].sort((a, b) => a.name.localeCompare(b.name, "sv-SE"));
      return { customers, places, machines: machineList };
    }
    const query = documentListQuerySchema.parse(params);
    const term = query.q?.toLocaleLowerCase("sv-SE");
    const matches = (...texts: (string | null | undefined)[]) => !term || texts.some((text) => (text ?? "").toLocaleLowerCase("sv-SE").includes(term));
    const withCustomers = rights.customers && query.source !== "machines" && !query.machinePartId;
    const withMachines = rights.machines && query.source !== "customers" && !query.placeId;
    const base = (withCustomers ? rows : []).filter((row) => (!query.customerId || row.customerId === query.customerId) && (!query.placeId || row.placeId === query.placeId))
      .filter((row) => { const view = viewOf(ctx, row); return matches(view.name, view.customerName, view.placeName); });
    const machineBase = (withMachines ? own : []).filter(({ row }) => !query.customerId && (!query.machinePartId || row.machinePartId === query.machinePartId))
      .filter(({ view }) => matches(view.name, view.machineName, view.machinePlaceName)).map(({ view }) => view);
    const trash = query.filter === "trash";
    const shown = base.filter((row) => trash ? row.deletedAt : !row.deletedAt).filter((row) => query.filter !== "pending" || row.scanStatus === "pending").map((row) => viewOf(ctx, row));
    // The papperskorg holds the customers' documents only; the demo's machine documents are all clean.
    const shownMachines = trash || query.filter === "pending" ? [] : machineBase;
    const limit = query.limit ?? DOCUMENT_PAGE;
    const total = shown.length + shownMachines.length;
    return {
      items: mergeDocumentLists([shown, shownMachines], query.sort, query.page, limit), total, page: query.page, pages: Math.max(1, Math.ceil(total / limit)),
      counts: { all: base.filter((row) => !row.deletedAt).length + machineBase.length, pending: 0, trash: ctx.can("customers", "edit") ? base.filter((row) => row.deletedAt).length : 0 },
      canEdit: rights.customers && ctx.can("customers", "edit"), canPurge: rights.customers && ctx.admin, scan: "clamav",
      canEditMachines: rights.machines && ctx.can("maintenance", "edit"), sources: rights,
    };
  }
  if (!rights.customers) throw new DemoDocumentsError(403, "Du saknar behörighet att se kundens dokument.");
  const rows = rowsOf(ctx);
  if (!id) throw new DemoDocumentsError(403, "Filer kan inte laddas upp i demot.");
  const row = rows.find((item) => item.id === id);
  if (!row) throw new DemoDocumentsError(404, DOCUMENT_MISSING);
  if (request.method === "GET") throw new DemoDocumentsError(404, "Demot sparar inga filer att ladda ner.");
  if (!ctx.can("customers", "edit")) throw new DemoDocumentsError(403, "Du saknar behörighet att ändra kundens dokument.");
  if (request.method === "DELETE") {
    if (request.url.searchParams.get("permanent") === "1") { rows.splice(rows.indexOf(row), 1); return { ok: true, removed: true }; }
    row.deletedAt = new Date(); return { ok: true, trashed: true };
  }
  const change = documentChangeSchema.parse(request.body);
  if (change.action === "restore") row.deletedAt = null;
  else if (change.action === "move") row.placeId = change.placeId;
  else { const name = renamedDocumentName(change.name, row.name); if (!name) throw new DemoDocumentsError(400, "Skriv ett namn på dokumentet."); row.name = name; }
  return { document: viewOf(ctx, row) };
}

/**
 * A machine's own documents in the demo (/api/maintenance/documents and /:id), as lib/documents/machine-server.ts: Underhåll's read
 * right lists, its edit right renames and removes (for good); nothing is uploaded or downloaded.
 */
export function demoMachineDocuments(ctx: Context, request: Request, machines: DemoMachineLookup) {
  if (!ctx.can("maintenance", "read")) throw new DemoDocumentsError(403, "Du saknar behörighet att se maskinens dokument.");
  const rows = machineRowsOf(ctx);
  const path = request.url.pathname.replace(/\/+$/, "");
  const prefix = "/api/maintenance/documents/";
  const id = path.startsWith(prefix) ? decodeURIComponent(path.slice(prefix.length)) : null;
  if (request.method === "GET" && !id) {
    const query = machineDocumentListQuerySchema.parse(Object.fromEntries(request.url.searchParams));
    const machine = machines(query.machinePartId);
    if (!machine) throw new DemoDocumentsError(404, "Maskinen hittades inte.");
    const own = rows.filter((row) => row.machinePartId === query.machinePartId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return {
      items: own.slice((query.page - 1) * query.limit, query.page * query.limit).map((row) => machineViewOf(row, machine)),
      total: own.length, page: query.page, pages: Math.max(1, Math.ceil(own.length / query.limit)),
      counts: { all: own.length, pending: 0, trash: 0 }, canEdit: ctx.can("maintenance", "edit"), canPurge: false, scan: "clamav",
    };
  }
  if (!id) throw new DemoDocumentsError(403, "Filer kan inte laddas upp i demot.");
  const row = rows.find((item) => item.id === id);
  const machine = row ? machines(row.machinePartId) : null;
  if (!row || !machine) throw new DemoDocumentsError(404, DOCUMENT_MISSING);
  if (request.method === "GET") throw new DemoDocumentsError(404, "Demot sparar inga filer att ladda ner.");
  if (!ctx.can("maintenance", "edit")) throw new DemoDocumentsError(403, MACHINE_EDIT_REFUSAL);
  if (request.method === "DELETE") { rows.splice(rows.indexOf(row), 1); return { ok: true, removed: true }; }
  const change = machineDocumentChangeSchema.parse(request.body);
  const name = renamedDocumentName(change.name, row.name);
  if (!name) throw new DemoDocumentsError(400, "Skriv ett namn på dokumentet.");
  row.name = name;
  return { document: machineViewOf(row, machine) };
}
