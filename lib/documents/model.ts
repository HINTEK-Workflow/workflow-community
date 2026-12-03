import { z } from "zod";

/**
 * Dokument (0.87.0): the shared rules of a customer's and a place's files – the names, the scan statuses and what each allows, the
 * list's filters and sorting, and the view the pages and the tools get. No database or route code, so the pages, the demo and the
 * tests use the same rules as the server (lib/documents/server.ts).
 */
export const DOCUMENT_SCAN_STATUSES = ["pending", "clean", "infected", "unscanned"] as const;
export type DocumentScanStatus = (typeof DOCUMENT_SCAN_STATUSES)[number];
export const DOCUMENT_SCAN_LABEL: Record<DocumentScanStatus, string> = {
  pending: "Väntar på virussökning",
  clean: "Virussökt",
  infected: "Smittad, borttagen",
  unscanned: "Inte virussökt",
};
/** The short word of a pill. */
export const DOCUMENT_SCAN_PILL: Record<DocumentScanStatus, string> = { pending: "Väntar", clean: "Ren", infected: "Smittad", unscanned: "Ej sökt" };
export const DOCUMENT_SCAN_TONE: Record<DocumentScanStatus, "neutral" | "success" | "danger" | "warning"> = { pending: "neutral", clean: "success", infected: "danger", unscanned: "warning" };

/** Only a clean file – or, on an installation without a scanner, an unscanned one – is ever given out. */
export const documentDownloadable = (status: string, stored: boolean) => stored && (status === "clean" || status === "unscanned");

export const DOCUMENT_NAME_MAX = 200;
export const DOCUMENT_PAGE = 25;
/** The few documents a customer's or a place's panel shows before Visa alla. */
export const DOCUMENT_PREVIEW = 6;

/** A name as it is kept: no path, no control characters, at most 200 characters; empty is refused by the caller. */
export function cleanDocumentName(raw: string) {
  const base = raw.split(/[\\/]/).pop() ?? "";
  return base.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, DOCUMENT_NAME_MAX);
}
const extensionOf = (name: string) => /\.([a-z0-9]{1,8})$/i.exec(name)?.[1]?.toLowerCase() ?? "";
/**
 * The name a stored file gets: the person's own, with the extension the stored file really has (a picture is kept as JPEG, so
 * "skylt.png" becomes "skylt.jpg"); a name without one gets it added.
 */
export function storedDocumentName(original: string, extension: string) {
  const name = cleanDocumentName(original) || `dokument.${extension}`;
  const current = extensionOf(name);
  if (current === extension || (extension === "jpg" && current === "jpeg")) return name;
  const stem = current ? name.slice(0, -(current.length + 1)) : name;
  return `${stem || "dokument"}.${extension}`.slice(-DOCUMENT_NAME_MAX);
}
/** A renamed document keeps its extension, so it is still opened by the right program. */
export function renamedDocumentName(next: string, current: string) {
  const name = cleanDocumentName(next);
  if (!name) return "";
  const extension = extensionOf(current);
  return extension && extensionOf(name) !== extension ? `${name}.${extension}`.slice(0, DOCUMENT_NAME_MAX) : name;
}

export const DOCUMENT_SORTS = ["newest", "oldest", "name", "customer"] as const;
export type DocumentSort = (typeof DOCUMENT_SORTS)[number];
export const DOCUMENT_SORT_LABEL: Record<DocumentSort, string> = { newest: "Senast uppladdade", oldest: "Äldst först", name: "Namn A–Ö", customer: "Kund eller maskin A–Ö" };
export const DOCUMENT_FILTERS = ["all", "pending", "trash"] as const;
export type DocumentFilter = (typeof DOCUMENT_FILTERS)[number];
export const DOCUMENT_FILTER_LABEL: Record<DocumentFilter, string> = { all: "Alla", pending: "Väntar på virussökning", trash: "Papperskorg" };
/** Dokument på maskinen (0.98.0): whose documents Mer › Dokument lists – both, the customers' and places', or the machines'. */
export const DOCUMENT_SOURCES = ["all", "customers", "machines"] as const;
export type DocumentSource = (typeof DOCUMENT_SOURCES)[number];
export const DOCUMENT_SOURCE_LABEL: Record<DocumentSource, string> = { all: "Kunder och maskiner", customers: "Kunder", machines: "Maskiner" };
/** The most documents a list of both kinds reaches (the two lists are merged from their first rows). */
export const DOCUMENT_MERGE_MAX = 1000;

const id = z.string().trim().min(1).max(100);
export const documentListQuerySchema = z.object({
  customerId: id.optional(),
  placeId: id.optional(),
  /** Dokument på maskinen (0.98.0): one machine's documents (Mer › Dokument's filter Maskin). */
  machinePartId: id.optional(),
  source: z.enum(DOCUMENT_SOURCES).default("all"),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(DOCUMENT_SORTS).default("newest"),
  filter: z.enum(DOCUMENT_FILTERS).default("all"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(DOCUMENT_PAGE),
});
export type DocumentListQuery = z.infer<typeof documentListQuerySchema>;

export const documentChangeSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rename"), name: z.string().max(DOCUMENT_NAME_MAX * 2) }),
  z.object({ action: z.literal("restore") }),
  z.object({ action: z.literal("move"), placeId: id.nullable() }),
]);

/** A document as the pages, the demo and the tools see it. */
export type DocumentView = {
  id: string; name: string; mimeType: string; size: number;
  customerId: string; customerName: string; placeId: string | null; placeName: string | null;
  scanStatus: DocumentScanStatus; scanLabel: string; downloadable: boolean;
  uploadedBy: string; createdAt: string; deletedAt: string | null;
  /** Ladda ner; null while the file may not be given out. */
  href: string | null;
  /** Dokument på maskinen (0.98.0): the machine a machine's own document is filed on (customerId and customerName are then ""). */
  machinePartId?: string;
  /** The machine's name ("Press › Motor" for a part) and the place it stands on in Underhåll's place tree. */
  machineName?: string;
  machinePlaceName?: string | null;
};
export type DocumentRow = {
  id: string; name: string; mimeType: string; size: number; customerId: string; placeId: string | null; storagePath: string | null;
  scanStatus: string; createdAt: Date; deletedAt: Date | null;
};
export const documentHref = (id: string) => `/api/documents/${encodeURIComponent(id)}`;
const scanStatusOf = (value: string): DocumentScanStatus => (DOCUMENT_SCAN_STATUSES as readonly string[]).includes(value) ? value as DocumentScanStatus : "pending";

export function documentView(row: DocumentRow, names: { customer: string; place: string | null; uploadedBy: string }): DocumentView {
  const status = scanStatusOf(row.scanStatus);
  const downloadable = !row.deletedAt && documentDownloadable(status, Boolean(row.storagePath));
  return {
    id: row.id, name: row.name, mimeType: row.mimeType, size: row.size,
    customerId: row.customerId, customerName: names.customer, placeId: row.placeId, placeName: names.place,
    scanStatus: status, scanLabel: DOCUMENT_SCAN_LABEL[status], downloadable,
    uploadedBy: names.uploadedBy, createdAt: row.createdAt.toISOString(), deletedAt: row.deletedAt?.toISOString() ?? null,
    href: downloadable ? documentHref(row.id) : null,
  };
}

/** "1,2 MB", "340 kB": the size as the lists show it. */
export function documentSizeLabel(bytes: number) {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toLocaleString("sv-SE", { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} kB`;
}

/** The kind of file in a word, from its name (the icon's and the list's). */
export function documentKindLabel(name: string) {
  const extension = extensionOf(name);
  return extension === "pdf" ? "PDF" : extension === "jpg" || extension === "jpeg" ? "Bild" : extension === "docx" ? "Word" : extension === "xlsx" ? "Excel" : extension === "txt" ? "Text" : "Fil";
}

// ---------- Dokument på maskinen (0.98.0, 2026-12-02) ----------

/**
 * A document filed directly on a machine in Underhåll (MachineDocument, lib/documents/machine-server.ts), also when the machine has
 * no customer. The same names, file types, scan and download rules as a customer's; its own addresses under /api/maintenance, the
 * module Underhåll and its rights. Ta bort removes it for good after a question (there is no papperskorg for a machine's files).
 */
export const machineDocumentListQuerySchema = z.object({
  machinePartId: id,
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(DOCUMENT_PAGE),
});
export type MachineDocumentListQuery = z.infer<typeof machineDocumentListQuerySchema>;
export const machineDocumentChangeSchema = z.object({ action: z.literal("rename"), name: z.string().max(DOCUMENT_NAME_MAX * 2) });

export const MACHINE_DOCUMENTS_ADDRESS = "/api/maintenance/documents";
export const machineDocumentHref = (id: string) => `${MACHINE_DOCUMENTS_ADDRESS}/${encodeURIComponent(id)}`;
export const MACHINE_DOCUMENT_READ_REFUSAL = "Du saknar behörighet att se maskinens dokument.";
export const MACHINE_DOCUMENT_EDIT_REFUSAL = "Du saknar behörighet att ändra maskinens dokument.";
/** At most this many documents on one machine (the pictures have their own cap). */
export const MACHINE_DOCUMENT_LIMIT = 200;

export type MachineDocumentRow = {
  id: string; name: string; mimeType: string; size: number; machinePartId: string; storagePath: string | null; scanStatus: string; createdAt: Date;
};
/**
 * A machine's document as the shared lists show it: no customer and no customer's place, the machine's id, name and place in
 * Underhåll instead, and its own download address.
 */
export function machineDocumentView(row: MachineDocumentRow, names: { uploadedBy: string; machine?: string; place?: string | null }): DocumentView {
  const status = scanStatusOf(row.scanStatus);
  const downloadable = documentDownloadable(status, Boolean(row.storagePath));
  return {
    id: row.id, name: row.name, mimeType: row.mimeType, size: row.size,
    customerId: "", customerName: "", placeId: null, placeName: null, machinePartId: row.machinePartId,
    ...(names.machine !== undefined ? { machineName: names.machine, machinePlaceName: names.place ?? null } : {}),
    scanStatus: status, scanLabel: DOCUMENT_SCAN_LABEL[status], downloadable,
    uploadedBy: names.uploadedBy, createdAt: row.createdAt.toISOString(), deletedAt: null,
    href: downloadable ? machineDocumentHref(row.id) : null,
  };
}

/** A machine's name as the lists show it: a part with its machine before it ("Press › Motor"). */
export const machineDocumentOwnerName = (part: { name: string; parent?: { name: string } | null }) => part.parent ? `${part.parent.name} › ${part.name}` : part.name;

/** Where one document is renamed and removed: a machine's under /api/maintenance/documents, a customer's under /api/documents. */
export const documentAddressOf = (item: Pick<DocumentView, "id" | "machinePartId">) => item.machinePartId ? machineDocumentHref(item.id) : documentHref(item.id);
/** Where a row leads: the machine's card in Underhåll, or the customer's page (at the place). */
export const documentOwnerHref = (item: Pick<DocumentView, "customerId" | "placeId" | "machinePartId">, customerPlaceHref: (customerId: string, placeId: string) => string) =>
  item.machinePartId ? `/?view=maintenance&part=${encodeURIComponent(item.machinePartId)}`
    : item.placeId ? customerPlaceHref(item.customerId, item.placeId) : `/?view=customers&customerId=${encodeURIComponent(item.customerId)}`;
/** "Kund › Anläggning", or for a machine's document "Plats › Maskin". */
export const documentWhereLine = (item: Pick<DocumentView, "customerName" | "placeName" | "machinePartId" | "machineName" | "machinePlaceName">) =>
  (item.machinePartId ? [item.machinePlaceName, item.machineName] : [item.customerName, item.placeName]).filter(Boolean).join(" › ");

/**
 * Mer › Dokument with both kinds: the first rows of each list (lib/documents/list-server.ts reads page × limit of each) sorted
 * together by the same keys as the database's order – the time, the name, or the customer's or the machine's name – with the id last.
 */
export function documentOrder(sort: DocumentSort) {
  const owner = (item: DocumentView) => (item.machinePartId ? item.machineName ?? "" : item.customerName).toLocaleLowerCase("sv-SE");
  const time = (item: DocumentView) => Date.parse(item.createdAt);
  return (a: DocumentView, b: DocumentView) => {
    const byId = a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    if (sort === "oldest") return time(a) - time(b) || byId;
    if (sort === "name") return a.name.localeCompare(b.name, "sv-SE") || byId;
    if (sort === "customer") return owner(a).localeCompare(owner(b), "sv-SE") || time(b) - time(a) || byId;
    return time(b) - time(a) || byId;
  };
}
export function mergeDocumentLists(lists: readonly (readonly DocumentView[])[], sort: DocumentSort, page: number, limit: number) {
  return lists.flat().sort(documentOrder(sort)).slice((page - 1) * limit, page * limit);
}

/** Whose documents a list shows and where it reads and writes them: a customer (or one of its places) or a machine. */
export type DocumentOwner = { customerId: string; placeId?: string | null } | { machinePartId: string };
export const isMachineOwner = (owner: DocumentOwner): owner is { machinePartId: string } => "machinePartId" in owner && Boolean(owner.machinePartId);
/** The list's address, the upload's address and fields, and one document's address, for an owner. */
export function documentAddresses(owner: DocumentOwner) {
  if (isMachineOwner(owner)) return {
    list: (limit: number) => `${MACHINE_DOCUMENTS_ADDRESS}?${new URLSearchParams({ machinePartId: owner.machinePartId, limit: String(limit) })}`,
    upload: MACHINE_DOCUMENTS_ADDRESS,
    fields: [["machinePartId", owner.machinePartId]] as [string, string][],
    one: machineDocumentHref,
  };
  const customer = owner as { customerId: string; placeId?: string | null };
  return {
    list: (limit: number) => `/api/documents?${new URLSearchParams({ customerId: customer.customerId, ...(customer.placeId ? { placeId: customer.placeId } : {}), limit: String(limit) })}`,
    upload: "/api/documents",
    fields: [["customerId", customer.customerId], ...(customer.placeId ? [["placeId", customer.placeId]] : [])] as [string, string][],
    one: documentHref,
  };
}

export const DOCUMENTS_VIEW = "/?view=documents";
export const DOCUMENT_UPLOAD_REFUSAL = "Du saknar behörighet att ändra kundens dokument.";
export const DOCUMENT_MISSING = "Dokumentet hittades inte.";
export const DOCUMENT_NOT_READY = "Dokumentet väntar på virussökning och kan laddas ner när det är klart.";
export const DOCUMENT_INFECTED = "Filen innehöll skadlig kod och har tagits bort. Den kan inte laddas ner.";
