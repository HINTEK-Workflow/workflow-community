// Dokument på maskinen (0.98.0, 2026-12-02): a document filed directly on a machine in Underhåll, also when the machine has no
// customer. The shared rules (the view, the addresses, the query) and the places the feature is wired into: the routes' checks, the
// module Underhåll, the tenant binding in the schema, the export, the erasure, the file check, a removed machine's files and the tab.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  documentAddresses, documentAddressOf, documentListQuerySchema, documentOwnerHref, documentView, documentWhereLine, isMachineOwner, machineDocumentChangeSchema, machineDocumentHref,
  machineDocumentListQuerySchema, machineDocumentOwnerName, machineDocumentView, mergeDocumentLists,
} from "../lib/documents/model";
import { MODULE_OF_COMMAND, MODULE_OF_MENU_ITEM, MODULE_ROUTES, moduleOfView, sharedModuleOff } from "../lib/workflow/modules";
import { EXPORT_REGISTER } from "../lib/kfid/cloud-export-registry";
import { menuItemAllowed, type MenuAccess } from "../lib/workflow/menu-items";
import { workflowPermissionPresets, noWorkflowPermissionProfile, type WorkflowPermissionProfile } from "../lib/workflow/permissions";
import { CHANGE_FIELDS, changeLines, diffRecord } from "../lib/traceability/record-changes";
import { formatRuleAnswer } from "../lib/ai/assistant-rules";
import { TOOL_CATALOG } from "../lib/tools/catalog";

const root = path.resolve(__dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

test("a machine's document: its own download address, no customer or place, and only a clean (or unscanned) file is given out", () => {
  const row = { id: "m1", name: "Manual P1.pdf", mimeType: "application/pdf", size: 2400, machinePartId: "p1", storagePath: "x.pdf", scanStatus: "pending", createdAt: new Date("2026-12-02T08:00:00Z") };
  const view = machineDocumentView(row, { uploadedBy: "Eva" });
  assert.equal(view.href, null, "waiting for the scan");
  assert.equal(view.machinePartId, "p1");
  assert.equal(view.customerId, "");
  assert.equal(view.placeName, null);
  assert.equal(view.deletedAt, null);
  assert.equal(machineDocumentView({ ...row, scanStatus: "clean" }, { uploadedBy: "Eva" }).href, "/api/maintenance/documents/m1");
  assert.equal(machineDocumentView({ ...row, scanStatus: "unscanned" }, { uploadedBy: "Eva" }).downloadable, true);
  assert.equal(machineDocumentView({ ...row, scanStatus: "infected", storagePath: null }, { uploadedBy: "Eva" }).href, null);
  assert.equal(machineDocumentView({ ...row, scanStatus: "bogus" }, { uploadedBy: "Eva" }).scanStatus, "pending", "an unknown status is treated as waiting");
  assert.equal(machineDocumentHref("a b"), "/api/maintenance/documents/a%20b");
});

test("the addresses: a machine's list, upload and row under /api/maintenance/documents, a customer's as before", () => {
  const machine = documentAddresses({ machinePartId: "p1" });
  assert.equal(machine.list(25), "/api/maintenance/documents?machinePartId=p1&limit=25");
  assert.equal(machine.upload, "/api/maintenance/documents");
  assert.deepEqual(machine.fields, [["machinePartId", "p1"]]);
  const customer = documentAddresses({ customerId: "c1", placeId: "f1" });
  assert.equal(customer.list(50), "/api/documents?customerId=c1&placeId=f1&limit=50");
  assert.equal(customer.upload, "/api/documents");
  assert.deepEqual(customer.fields, [["customerId", "c1"], ["placeId", "f1"]]);
  assert.deepEqual(documentAddresses({ customerId: "c1" }).fields, [["customerId", "c1"]]);
  assert.equal(isMachineOwner({ machinePartId: "p1" }), true);
  assert.equal(isMachineOwner({ customerId: "c1" }), false);
  assert.equal(documentAddressOf({ id: "d1" }), "/api/documents/d1");
  assert.equal(documentAddressOf({ id: "m1", machinePartId: "p1" }), "/api/maintenance/documents/m1");
});

test("the query needs the machine and keeps its bounds; a change is only a rename", () => {
  assert.equal(machineDocumentListQuerySchema.safeParse({}).success, false, "no list without a machine");
  assert.deepEqual(machineDocumentListQuerySchema.parse({ machinePartId: "p1" }), { machinePartId: "p1", page: 1, limit: 25 });
  assert.equal(machineDocumentListQuerySchema.safeParse({ machinePartId: "p1", limit: "500" }).success, false);
  assert.equal(machineDocumentChangeSchema.safeParse({ action: "rename", name: "Ny" }).success, true);
  assert.equal(machineDocumentChangeSchema.safeParse({ action: "restore" }).success, false, "no papperskorg for a machine's files");
});

test("the routes: session, Origin on every change, the module Underhåll, and the checks in one place", () => {
  const list = read("app/api/maintenance/documents/route.ts");
  const one = read("app/api/maintenance/documents/[id]/route.ts");
  const server = read("lib/documents/machine-server.ts");
  assert.match(list, /export async function POST[\s\S]*checkOrigin\(request\)[\s\S]*requireModule\(ctx, "upkeep"\)/);
  assert.doesNotMatch(list.slice(list.indexOf("export async function GET"), list.indexOf("export async function POST")), /requireModule/, "the list stays open with the module off");
  for (const method of ["PATCH", "DELETE"]) assert.match(one, new RegExp(`export async function ${method}[\\s\\S]*?checkOrigin\\(request\\)[\\s\\S]*?requireModule\\(ctx, "upkeep"\\)`), method);
  assert.doesNotMatch(one.slice(one.indexOf("export async function GET"), one.indexOf("export async function PATCH")), /requireModule/, "the download stays open with the module off");
  assert.match(one, /attachment; filename=/, "always an attachment, never inline");
  assert.match(one, /"X-Content-Type-Options": "nosniff"/);
  assert.match(one, /"Content-Security-Policy": "sandbox; default-src 'none'"/);
  // Underhåll's rights, Cloud's storage and write right on every change; every query is the caller's company.
  assert.match(server, /function requireRead\(ctx: Context\) \{\s+requireCloudStorage\(ctx\);\s+if \(!machineDocumentsAccess\(ctx\)\.read\)/);
  assert.match(server, /async function requireEdit\(ctx: Context\) \{\s+requireCloudStorage\(ctx\);\s+await requireCloudWriteAccess\(ctx\);\s+requireModule\(ctx, "upkeep"\);\s+if \(!machineDocumentsAccess\(ctx\)\.edit\)/);
  assert.match(server, /maintenanceAccess\(\{ admin: ctx\.admin, permissions: ctx\.workflowPermissions, storageMode: ctx\.organization\.storageMode \}\)/);
  for (const name of ["listMachineDocuments", "machineDocumentFile"]) assert.match(server, new RegExp(`export async function ${name}\\(ctx: Context[^)]*\\)[^{]*\\{\\s+requireRead\\(ctx\\);`), name);
  for (const name of ["uploadMachineDocument", "renameMachineDocument", "removeMachineDocument"]) assert.match(server, new RegExp(`export async function ${name}\\(ctx: Context[^)]*\\)[^{]*\\{\\s+await requireEdit\\(ctx\\);`), name);
  assert.ok((server.match(/organizationId: ctx\.organizationId/g) ?? []).length >= 8);
  assert.doesNotMatch(server, /prisma\.machineDocument\.(update|delete)\(\{ where: \{ id/, "changes are bound to the company too");
  assert.match(server, /documentDownloadable\(row\.scanStatus, Boolean\(row\.storagePath\)\)/, "the download asks the scan first");
  assert.match(server, /if \(change\.removeFile && updated\.count\) \{\s+await remove\(row\.storagePath\)/, "an infected file's bytes go at once");
  assert.match(server, /prepareAttachmentFile\(input\.file\)/, "the same file types and checks as every attachment");
  assert.ok(MODULE_ROUTES.upkeep.write.includes("maintenance/documents") && MODULE_ROUTES.upkeep.write.includes("maintenance/documents/[id]"));
});

test("the schema and the migration: a new table only, bound to a machine of the same company", () => {
  const schema = read("prisma/schema.prisma");
  const model = /^model MachineDocument \{([\s\S]*?)^\}/m.exec(schema)?.[1] ?? "";
  assert.match(model, /^\s+organizationId\s+String\s/m);
  assert.match(model, /machinePart\s+MachinePart\s+@relation\(fields: \[machinePartId, organizationId\], references: \[id, organizationId\], onDelete: Cascade\)/);
  assert.match(model, /@@unique\(\[id, organizationId\]\)/);
  const sql = read("prisma/migrations/20261203001000_machine_documents/migration.sql");
  assert.match(sql, /CREATE TABLE "MachineDocument"/);
  assert.match(sql, /FOREIGN KEY \("machinePartId", "organizationId"\) REFERENCES "MachinePart"\("id", "organizationId"\)/);
  assert.match(sql, /"MachineDocument_scanStatus_check" CHECK/);
  assert.match(sql, /"MachineDocument_infected_no_file_check" CHECK/);
  assert.doesNotMatch(sql, /^\s*(DROP|DELETE|UPDATE|TRUNCATE|ALTER TABLE "(?!MachineDocument")\w+")/im, "only additions: nothing existing is changed");
  assert.doesNotMatch(sql, /ALTER COLUMN/i);
});

test("the files are in the export, the company's erasure and the file check, and a removed machine takes its files along", () => {
  const entry = EXPORT_REGISTER.MachineDocument as { status: string; files?: boolean } | undefined;
  assert.deepEqual(entry && { status: entry.status, files: entry.files }, { status: "archive", files: true });
  assert.match(read("lib/auth/erasure.ts"), /SELECT "storagePath" FROM "MachineDocument" WHERE "organizationId"/);
  assert.match(read("lib/integrity/system-integrity.ts"), /db\.machineDocument\.findMany\(\{ where: \{ storagePath: \{ not: null \} \}/);
  const removal = read("lib/maintenance/server.ts");
  const body = removal.slice(removal.indexOf("export async function removePartRow"), removal.indexOf("// ---------- the part page"));
  assert.match(body, /tx\.machineDocument\.findMany\(\{ where: \{ organizationId: caller\.organizationId, machinePartId: part\.id/);
  assert.ok(body.indexOf("machineDocument.findMany") < body.indexOf("machinePart.deleteMany"), "the files are read before the row goes");
});

test("the machine's tab Dokument: the machine's own list first, the customer's apart, with the shared list and a question before Ta bort", () => {
  const page = read("features/maintenance/maintenance-page.tsx");
  const tab = page.slice(page.indexOf("function PartDocuments"), page.indexOf("function Spares"));
  assert.match(tab, /<DocumentsSection key=\{machine\.id\} machinePartId=\{machine\.id\}/, "a new machine starts its own list");
  assert.match(tab, /<DocumentsSection key=\{machine\.customerId\} customerId=\{machine\.customerId\}/);
  assert.ok(tab.indexOf("machinePartId={machine.id}") < tab.lastIndexOf("{customer}"), "the machine's own list comes first, the customer's after it");
  assert.match(tab, /data-testid="maintenance-documents-machine"/);
  assert.match(tab, /"Dokument på maskinen"/);
  assert.match(tab, /Dokument hos \$\{machine\.ownerName/);
  assert.doesNotMatch(tab, /if \(!machine\?\.customerId\) return/, "a machine without a customer has documents too");
  const panel = read("features/documents/documents-panel.tsx");
  assert.match(panel, /title: "Ta bort dokumentet\?", message: `\$\{item\.name\} tas bort från maskinen för gott\. Det går inte att ångra\.`/);
  assert.match(panel, /await api\(documentAddressOf\(item\), \{ method: "DELETE" \}\)/);
  assert.match(panel, /documentAddressOf\(item\), \{ method: "PATCH", body: JSON\.stringify\(\{ action: "rename", name \}\) \}/);
  assert.match(read("features/demo/demo-backend.ts"), /case "\/api\/maintenance\/documents": try \{ return demoMachineDocuments\(ctx, request, demoMachineLookup\(ctx\)\)/, "the demo answers the machine's tab");
});

test("Mer › Dokument belongs to Kunder and Underhåll: on while either is, only the kinds whose module is on", () => {
  assert.equal(sharedModuleOff("documents", null), null, "without a list everything is on");
  assert.equal(sharedModuleOff("documents", ["customers"]), null);
  assert.equal(sharedModuleOff("documents", ["upkeep"]), null);
  assert.equal(sharedModuleOff("documents", ["projects"]), "customers", "both off: the page says Kunder is off");
  assert.equal(sharedModuleOff("projects", ["projects"]), undefined, "not shared");
  assert.equal(MODULE_OF_MENU_ITEM.documents, undefined);
  assert.equal(moduleOfView("documents"), null);
  assert.equal(MODULE_OF_COMMAND.documents, undefined);
  const admin = (modules: string[] | null): MenuAccess => ({ memberRole: "OWNER", workflowPermissions: noWorkflowPermissionProfile(), modules });
  assert.equal(menuItemAllowed("documents", admin(["upkeep"])), true, "Underhåll alone keeps Mer › Dokument");
  assert.equal(menuItemAllowed("documents", admin(["customers"])), true);
  assert.equal(menuItemAllowed("documents", admin(["projects"])), false);
  const only = (grant: string, modules: string[]): MenuAccess => ({ memberRole: "MEMBER", workflowPermissions: { version: 1, grants: [grant] as WorkflowPermissionProfile["grants"] }, modules });
  assert.equal(menuItemAllowed("documents", only("customers:read", ["upkeep"])), false, "the customers right with Kunder off gives nothing");
  assert.equal(menuItemAllowed("documents", only("maintenance:read", ["upkeep"])), true);
  const list = read("lib/documents/list-server.ts");
  assert.match(list, /customers: customers && \(!anyOn \|\| on\.customers\), machines: machines && \(!anyOn \|\| on\.machines\)/);
  assert.match(read("components/app-shell.tsx"), /const shared = sharedModuleOff\(view, user\?\.modules\);/);
  assert.match(read("lib/search/commands.ts"), /!sharedModuleOff\(id, access\.modules\)/);
});

test("the demo: two machines have documents, in the machine's tab and in Mer › Dokument with the machine and its place", async () => {
  const { handleDemoRequest, setDemoUser } = await import("../features/demo/demo-backend");
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await handleDemoRequest(method, new URL(path, "http://localhost"), body === undefined ? null : JSON.stringify(body));
    return { status: response.status, json: await response.json() as Record<string, unknown> };
  };
  setDemoUser("demo-elna");
  const tab = await call("GET", "/api/maintenance/documents?machinePartId=demo-part-ftx1");
  assert.equal(tab.status, 200, JSON.stringify(tab.json));
  const own = tab.json.items as { id: string; name: string; machineName: string; machinePlaceName: string | null; href: string | null }[];
  assert.deepEqual(own.map((item) => item.name).sort(), ["Filterbyte FTX1.pdf", "Skötselinstruktion FTX1.pdf"]);
  assert.equal(own[0]!.machineName, "Ventilationsaggregat FTX1");
  assert.equal(own[0]!.machinePlaceName, "Källare");
  assert.equal(own[0]!.href, null, "the demo keeps no files");
  const all = await call("GET", "/api/documents");
  assert.equal(all.status, 200, JSON.stringify(all.json));
  const items = all.json.items as { name: string; machinePartId?: string }[];
  assert.equal(items.filter((item) => item.machinePartId).length, 3, "the machines' three documents");
  assert.equal(items.length, 9, "with the customers' six");
  assert.deepEqual(all.json.sources, { customers: true, machines: true });
  const machinesOnly = await call("GET", "/api/documents?source=machines&machinePartId=demo-part-ao-undercentral");
  assert.deepEqual((machinesOnly.json.items as { name: string }[]).map((item) => item.name), ["Pumpkurva P2.pdf"]);
  const facets = await call("GET", "/api/documents?facets=1");
  assert.ok((facets.json.machines as { id: string }[]).some((machine) => machine.id === "demo-part-ftx1"));
  const renamed = await call("PATCH", `/api/maintenance/documents/${own[0]!.id}`, { action: "rename", name: "Skötsel" });
  assert.equal(renamed.status, 200, JSON.stringify(renamed.json));
  assert.equal((renamed.json.document as { name: string }).name, "Skötsel.pdf");
  assert.equal((await call("DELETE", `/api/maintenance/documents/${own[1]!.id}`)).status, 200);
  assert.equal(((await call("GET", "/api/maintenance/documents?machinePartId=demo-part-ftx1")).json.items as unknown[]).length, 1);
});

// ---------- Mer › Dokument, Workflow AI, the logs and the closure (0.98.0, "Lämna inte något utanför") ----------

const at = (day: string) => new Date(`2026-12-${day}T08:00:00Z`);
const customerDoc = (id: string, name: string, day: string, customer = "Elbolaget AB") => documentView(
  { id, name, mimeType: "application/pdf", size: 1000, customerId: "c1", placeId: null, storagePath: "x", scanStatus: "clean", createdAt: at(day), deletedAt: null },
  { customer, place: null, uploadedBy: "Eva" });
const machineDoc = (id: string, name: string, day: string, machine = "Press") => machineDocumentView(
  { id, name, mimeType: "application/pdf", size: 1000, machinePartId: "p1", storagePath: "y", scanStatus: "clean", createdAt: at(day) },
  { uploadedBy: "Eva", machine, place: "Hall A" });

test("Mer › Dokument: the customers' and the machines' documents merged in the list's order, with the machine and its place on the row", () => {
  const customers = [customerDoc("c-3", "Avtal.pdf", "03"), customerDoc("c-1", "Ritning.pdf", "01")];
  const machines = [machineDoc("m-2", "Manual.pdf", "02")];
  assert.deepEqual(mergeDocumentLists([customers, machines], "newest", 1, 25).map((item) => item.id), ["c-3", "m-2", "c-1"]);
  assert.deepEqual(mergeDocumentLists([customers, machines], "oldest", 1, 25).map((item) => item.id), ["c-1", "m-2", "c-3"]);
  assert.deepEqual(mergeDocumentLists([customers, machines], "name", 1, 25).map((item) => item.name), ["Avtal.pdf", "Manual.pdf", "Ritning.pdf"]);
  assert.deepEqual(mergeDocumentLists([[customerDoc("c-9", "a.pdf", "01", "Östra AB")], [machineDoc("m-9", "b.pdf", "01", "Bandsåg")]], "customer", 1, 25).map((item) => item.id), ["m-9", "c-9"], "a customer's or a machine's name");
  assert.deepEqual(mergeDocumentLists([customers, machines], "newest", 2, 2).map((item) => item.id), ["c-1"], "the second page of the merged list");
  const machine = machines[0]!;
  assert.equal(documentWhereLine(machine), "Hall A › Press");
  assert.equal(documentWhereLine(customers[0]!), "Elbolaget AB");
  const placeHref = (customerId: string, placeId: string) => `/c/${customerId}/${placeId}`;
  assert.equal(documentOwnerHref(machine, placeHref), "/?view=maintenance&part=p1");
  assert.equal(documentOwnerHref(customers[0]!, placeHref), "/?view=customers&customerId=c1&tab=dokument", "the customer's own document leads to its tab Dokument (2026-12-21)");
  assert.equal(machineDocumentOwnerName({ name: "Motor", parent: { name: "Press" } }), "Press › Motor");
  assert.deepEqual(documentListQuerySchema.parse({ source: "machines", machinePartId: "p1" }), { source: "machines", machinePartId: "p1", sort: "newest", filter: "all", page: 1, limit: 25 });
  assert.equal(documentListQuerySchema.safeParse({ source: "andra" }).success, false);
});

test("the list's server: each kind keeps its own checks; the machines' only with Underhåll's read right, and a key's tasks:read", () => {
  const list = read("lib/documents/list-server.ts");
  const machines = read("lib/documents/machine-server.ts");
  const route = read("app/api/documents/route.ts");
  assert.match(route, /listAllDocuments\(ctx, documentListQuerySchema\.parse\(params\)\)/);
  assert.match(route, /allDocumentFacets\(ctx,/);
  assert.match(list, /const customers = documentsAccess\(ctx\)\.read, machines = machineDocumentsVisible\(ctx\);/);
  assert.match(list, /requireCloudStorage\(ctx\);\s+const shown = documentKinds\(ctx\);\s+if \(!shown\.any\) throw new ApiError\(403/);
  assert.match(list, /listDocuments\(ctx, /, "the customers' list with its own checks");
  assert.match(machines, /export function machineDocumentsVisible[\s\S]*?machineDocumentsAccess\(ctx\)\.read && \(!ctx\.integration \|\| ctx\.integration\.scopes\.includes\(MACHINE_DOCUMENTS_API_SCOPE\)\)/);
  assert.match(machines, /MACHINE_DOCUMENTS_API_SCOPE = "tasks:read"/);
  const search = machines.slice(machines.indexOf("export async function searchMachineDocuments"), machines.indexOf("export async function machineDocumentFacets"));
  assert.match(search, /organizationId: ctx\.organizationId/);
  assert.match(search, /query\.filter === "trash"\) return \{ items: \[\]/, "no papperskorg for a machine's files");
  assert.match(machines, /machineDocumentFacets[\s\S]*?where: \{ organizationId: ctx\.organizationId, documents: \{ some: \{\} \} \}/);
  const page = read("features/documents/documents-page.tsx");
  assert.match(page, /key: "source", label: "Hör till"/);
  assert.match(page, /key: "machine", label: "Maskin"/);
  assert.match(page, /const editable = \(item: DocumentView\) => item\.machinePartId \? Boolean\(listing\?\.canEditMachines\) : canEdit;/);
  assert.match(page, /tas bort från maskinen för gott/);
  // The menu: whoever reads Underhåll finds Mer › Dokument too.
  const only = (grant: string): WorkflowPermissionProfile => ({ version: 1, grants: [grant] as WorkflowPermissionProfile["grants"] });
  assert.equal(menuItemAllowed("documents", { memberRole: "MEMBER", workflowPermissions: only("maintenance:read") }), true);
  assert.equal(menuItemAllowed("documents", { memberRole: "MEMBER", workflowPermissions: noWorkflowPermissionProfile() }), false);
  assert.ok(workflowPermissionPresets.length > 0);
});

test("Workflow AI's list_documents: a machine's document with the machine and its place, the link to the machine, never the file", () => {
  assert.ok("machinePartId" in TOOL_CATALOG.list_documents.input.shape);
  const registry = read("lib/tools/registry.ts");
  const body = registry.slice(registry.indexOf("list_documents: async"), registry.indexOf("list_planned_activities: async"));
  assert.match(body, /\["id", "name", "machinePartId", "machineName", "machinePlaceName", "mimeType"\]/);
  assert.doesNotMatch(body, /"href"|readStoredFile|read\(/);
  const { answer, citations } = formatRuleAnswer("list_documents", "Dokument", { documents: [{ id: "m1", name: "Manual.pdf", machinePartId: "p1", machineName: "Press", machinePlaceName: "Hall A", uploadedAt: "2026-12-02" }], total: 1 });
  assert.match(answer, /Manual\.pdf – Press, Hall A \(2026-12-02\)/);
  assert.equal(citations.find((item) => item.resourceType === "DOCUMENT")?.href, "/?view=maintenance&part=p1");
});

test("the logs: upload, rename and Ta bort write the company's log and the machine's Ändringshistorik (field Dokument)", () => {
  const server = read("lib/documents/machine-server.ts");
  for (const action of ["maintenance_document_uploaded", "maintenance_document_renamed", "maintenance_document_removed"]) assert.match(server, new RegExp(`"${action}"`), action);
  assert.match(server, /await audit\(db, callerOf\(ctx\), action, `Underhåll: \$\{detail\}`\);/);
  assert.match(server, /recordChange\(db, \{ organizationId: ctx\.organizationId, entityType: "MACHINE", entityId: machine\.id, actorId: ctx\.user\.id, action: "UPDATED", before: \{ document: change\.from \}, after: \{ document: change\.to \} \}\)/);
  assert.equal((server.match(/await logChange\(tx, /g) ?? []).length, 3, "each change logs in its own transaction");
  assert.equal(CHANGE_FIELDS.MACHINE.document?.label, "Dokument");
  const added = diffRecord("MACHINE", { document: null }, { document: "Manual.pdf" });
  assert.deepEqual(added, [{ field: "document", from: null, to: "Manual.pdf" }]);
  assert.equal(changeLines("MACHINE", added, {})[0]?.label, "Dokument");
  assert.deepEqual(diffRecord("MACHINE", { document: "Manual.pdf" }, { document: null }), [{ field: "document", from: "Manual.pdf", to: null }]);
});

test("the company's closure counts both the customers' and the machines' documents among its files", () => {
  const closure = read("lib/company-closure/server.ts");
  assert.match(closure, /SELECT count\(\*\) FROM "CustomerDocument" WHERE "organizationId" = \$\{organizationId\} AND "storagePath" IS NOT NULL/);
  assert.match(closure, /SELECT count\(\*\) FROM "MachineDocument" WHERE "organizationId" = \$\{organizationId\} AND "storagePath" IS NOT NULL/);
  assert.match(read("lib/maintenance/remove-unplaced.ts"), /db\.machineDocument\.count\(\{ where \}\)/, "the clean-up script names them too");
});
