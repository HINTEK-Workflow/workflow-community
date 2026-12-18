import * as maintenanceRoute from "@/app/api/maintenance/route";
import { callRoute, pick, ToolError } from "@/lib/tools/call-route";
import type { MAINTENANCE_TOOL_CATALOG } from "@/lib/tools/catalog-maintenance";

/**
 * The runners of lib/tools/catalog-maintenance.ts (#62 etapp 5), spread into the registry's runners. Each runs Underhåll's own
 * route (app/api/maintenance) with its own actions in the person's session, so the session, the company, the module, Cloud write
 * access and Underhåll's rights are the route's. A change that saves a whole record (a part, a place, an item, a plan, a store
 * place) reads it first and sends it back with only the given fields changed, the way the pages do, with the version it read.
 */
type Input = Record<string, unknown>;
type Row = Record<string, unknown>;
const q = (value: unknown) => encodeURIComponent(String(value ?? ""));
const rows = (value: unknown) => (Array.isArray(value) ? (value as Row[]) : []);
const given = (input: Input, keys: readonly string[]) => Object.fromEntries(keys.filter((key) => input[key] !== undefined).map((key) => [key, input[key]]));
const partUrl = (id: unknown) => `/?view=maintenance&part=${encodeURIComponent(String(id))}`;
const MAINTENANCE_URL = "/?view=maintenance";
const PLANS_URL = "/?view=rounds&tab=plans";

const post = (body: Row) => callRoute(maintenanceRoute.POST, "POST", "/api/maintenance", body);

// ---------- the saves as the pages send them (pure, so the tests read the same) ----------

/** A part as update_part saves it: what it has, with the given fields; the place only when given (left out = unchanged), no pin. */
export function partSaveBody(part: Row, input: Input) {
  return {
    parentId: part.parentId ?? null, customerId: part.customerId ?? null, name: part.name, partType: part.partType ?? "", marking: part.marking ?? "", status: part.status, notes: part.notes ?? "",
    ...given(input, ["name", "partType", "marking", "status", "notes", "runHours"]),
    ...(input.placeId !== undefined && !part.parentId ? { placeId: input.placeId } : {}),
  };
}

/** A place of Underhåll's tree as update_place saves it (parent and level as they are unless given; no pin = unchanged). */
export function placeSaveBody(place: Row, input: Input) {
  return { parentId: place.parentId ?? null, name: place.name, level: place.level, notes: place.notes ?? "", ...given(input, ["name", "level", "notes"]) };
}

const FACT_KEYS = ["type", "priority", "criticality", "marking", "fault", "cause", "causeNote", "reportedAt", "stoppedAt", "restoredAt"] as const;
/** An item as update_item saves it: its facts, status and work order, with the given ones; the checklist is never sent (a person ticks it). */
export function itemSaveBody(item: Row, input: Input) {
  return {
    ...Object.fromEntries(FACT_KEYS.map((key) => [key, item[key] ?? (key.endsWith("At") ? null : "")])), status: item.status, workOrderId: item.workOrderId ?? null,
    ...given(input, [...FACT_KEYS, "status", "workOrderId"]),
  };
}

const PLAN_KEYS = ["name", "description", "unit", "every", "startDate", "estimatedMinutes", "isActive", "checklist", "intervalMode"] as const;
/** A plan as update_plan saves it: what it has, with the given fields; its articles are left out (unchanged), Första vid only when given. */
export function planSaveBody(plan: Row, input: Input) {
  const person = input.assignedToUserId !== undefined;
  return {
    partId: plan.partId, ...Object.fromEntries(PLAN_KEYS.map((key) => [key, plan[key]])),
    assignedToUserId: person ? input.assignedToUserId : plan.assignedToUserId ?? null,
    // A person given takes the place of the plan's group (Ansvarig is a person or a group).
    assignedGroupId: person ? null : plan.assignedGroupId ?? null,
    roundScheduleId: input.roundScheduleId !== undefined ? input.roundScheduleId : (plan.round as Row | null | undefined)?.id ?? null,
    firstRunHours: typeof input.firstRunHours === "number" ? input.firstRunHours : null,
    ...given(input, PLAN_KEYS),
  };
}

/** A new plan as create_plan takes it. */
export function newPlanBody(input: Input) {
  return { partId: input.partId, ...given(input, [...PLAN_KEYS, "firstRunHours", "assignedToUserId", "roundScheduleId"]) };
}

/** A store place as update_location saves it: its own name, kind and whether it is active; the parent and the series stay. */
export function locationSaveBody(location: Row, input: Input) {
  return { name: input.name ?? location.label ?? location.name, kind: location.kind ?? "STORE", isActive: input.isActive ?? location.isActive ?? true };
}

/** The places of Underhåll's tree with their whole way, filtered by name. */
export function maintenancePlacesView(places: readonly Row[], query: string, limit: number) {
  const byId = new Map(places.map((place) => [String(place.id), place]));
  const pathOf = (place: Row) => {
    const names: string[] = [];
    const seen = new Set<string>();
    let at: Row | undefined = place;
    while (at && !seen.has(String(at.id))) { seen.add(String(at.id)); names.unshift(String(at.name)); at = at.parentId ? byId.get(String(at.parentId)) : undefined; }
    return names.join(" › ");
  };
  const words = query.toLocaleLowerCase("sv").split(/\s+/).filter(Boolean);
  const matching = places.map((place) => ({ place, path: pathOf(place) })).filter((row) => words.every((word) => row.path.toLocaleLowerCase("sv").includes(word)))
    .sort((a, b) => a.path.localeCompare(b.path, "sv"));
  return { total: matching.length, places: matching.slice(0, limit).map((row) => ({ ...pick(row.place, ["id", "name", "level", "parentId", "notes"]), path: row.path })), url: MAINTENANCE_URL };
}

async function readPart(partId: unknown) {
  const detail = await callRoute(maintenanceRoute.GET, "GET", `/api/maintenance?part=detail&id=${q(partId)}`);
  const part = detail.part as Row | undefined;
  if (!part?.id) throw new ToolError(404, "Maskinen eller delen hittades inte.");
  return part;
}
async function readItem(itemId: unknown) {
  const item = (await callRoute(maintenanceRoute.GET, "GET", `/api/maintenance?part=item&id=${q(itemId)}`)).item as Row | undefined;
  if (!item?.id) throw new ToolError(404, "Underhållsposten hittades inte.");
  return item;
}
async function readTree() {
  return callRoute(maintenanceRoute.GET, "GET", "/api/maintenance?part=tree");
}
async function readStoreLocation(locationId: unknown) {
  const store = await callRoute(maintenanceRoute.GET, "GET", "/api/maintenance?part=store");
  const location = rows(store.locations).find((row) => row.id === locationId);
  if (!location) throw new ToolError(404, "Förrådsplatsen hittades inte.");
  return location;
}

export const maintenanceRunners: Record<keyof typeof MAINTENANCE_TOOL_CATALOG, (input: Input) => Promise<unknown>> = {
  // ---------- read ----------
  list_maintenance_places: async ({ query, limit }) => maintenancePlacesView(rows((await readTree()).places), String(query ?? ""), typeof limit === "number" ? limit : 100),
  get_maintenance_item: async ({ maintenanceItemId }) => {
    const item = await readItem(maintenanceItemId);
    return {
      item: { ...pick(item, ["id", "partId", "partName", "status", "source", "type", "priority", "criticality", "marking", "fault", "cause", "causeNote", "reportedAt", "stoppedAt", "restoredAt", "downtimeMinutes", "workOrderId", "instruction", "checklist", "planDue", "createdAt"]),
        path: Array.isArray(item.partPath) ? (item.partPath as string[]).join(" › ") : "", workOrder: item.workOrder ?? null, plan: item.plan ?? null, url: partUrl(item.partId) },
      withdrawals: rows(item.withdrawals).map((row) => pick(row, ["id", "itemName", "unit", "quantity", "locationName", "at", "byName", "returned"])),
      openWorkOrders: rows(item.workOrders).slice(0, 20).map((row) => pick(row, ["id", "title", "status"])),
    };
  },
  list_store_items: async ({ query, filter, page }) => {
    const skip = (Math.max(1, Number(page ?? 1)) - 1) * 25;
    const store = await callRoute(maintenanceRoute.GET, "GET", `/api/maintenance?part=store&filter=${q(filter ?? "all")}${query ? `&q=${q(query)}` : ""}${skip ? `&cursor=${skip}` : ""}`);
    return {
      total: store.total, counts: store.counts, hasMore: Boolean(store.next),
      items: rows(store.items).map((item) => pick(item, ["id", "ownNumber", "name", "unit", "articleNo", "supplierName", "shelfText", "fromRegister", "minQuantity", "total", "low", "balances", "parts"])),
      ...(store.locations ? { locations: rows(store.locations).map((row) => pick(row, ["id", "parentId", "name", "label", "kind", "isActive"])) } : {}),
      url: MAINTENANCE_URL,
    };
  },

  // ---------- machines and parts ----------
  create_maintenance_part: async (input) => {
    const created = await post({ action: "create_part", part: { parentId: input.parentId ?? null, customerId: input.parentId ? null : input.customerId ?? null, ...(input.parentId ? {} : { placeId: input.placeId ?? null }),
      ...given(input, ["name", "partType", "marking", "status", "notes", "runHours"]) } });
    return { id: created.id, url: partUrl(created.id) };
  },
  update_maintenance_part: async (input) => {
    const part = await readPart(input.partId);
    const saved = await post({ action: "update_part", id: part.id, version: part.version, part: partSaveBody(part, input) });
    return { id: part.id, version: saved.version, url: partUrl(part.id) };
  },
  link_spare_part: async ({ partId, storeItemId, quantity }) => {
    const linked = await post({ action: "link_spare", partId, itemId: storeItemId, quantity: quantity ?? 1 });
    return { partId, storeItemId: linked.itemId, url: partUrl(partId) };
  },

  // ---------- places of Underhåll ----------
  create_maintenance_place: async (input) => {
    const created = await post({ action: "create_place", place: { parentId: input.parentId ?? null, name: input.name, ...given(input, ["level", "notes"]) } });
    return { id: created.id, url: MAINTENANCE_URL };
  },
  update_maintenance_place: async (input) => {
    const place = rows((await readTree()).places).find((row) => row.id === input.maintenancePlaceId);
    if (!place) throw new ToolError(404, "Platsen hittades inte.");
    const saved = await post({ action: "update_place", id: place.id, version: place.version, place: placeSaveBody(place, input) });
    return { id: place.id, version: saved.version, url: MAINTENANCE_URL };
  },

  // ---------- fault reports and items ----------
  report_machine_fault: async ({ partId, fault, priority, stopped }) => {
    const created = await post({ action: "report_fault", report: { partId, fault, priority: priority ?? "", stopped: stopped === true } });
    return { id: created.id, url: partUrl(partId) };
  },
  create_maintenance_item: async (input) => {
    const created = await post({ action: "create_item", item: { partId: input.partId, workOrderId: input.workOrderId ?? null, ...given(input, FACT_KEYS) } });
    return { id: created.id, url: partUrl(input.partId) };
  },
  update_maintenance_item: async (input) => {
    const item = await readItem(input.maintenanceItemId);
    const saved = await post({ action: "update_item", id: item.id, version: item.version, item: itemSaveBody(item, input) });
    return { id: item.id, version: saved.version, url: partUrl(item.partId) };
  },

  // ---------- plans and their work orders ----------
  create_maintenance_plan: async (input) => {
    const created = await post({ action: "create_plan", plan: newPlanBody(input) });
    return { id: created.id, workOrdersMade: created.created ?? 0, next: created.next ?? null, url: PLANS_URL };
  },
  update_maintenance_plan: async (input) => {
    const form = await callRoute(maintenanceRoute.GET, "GET", `/api/maintenance?part=plan_form&id=${q(input.planId)}`);
    const plan = form.plan as Row | null;
    if (!plan?.id) throw new ToolError(404, "Underhållsplanen hittades inte.");
    const saved = await post({ action: "update_plan", id: plan.id, version: plan.version, plan: planSaveBody(plan, input) });
    return { id: plan.id, version: saved.version, url: PLANS_URL };
  },
  activate_maintenance_order: async ({ workOrderId }) => {
    const result = await post({ action: "activate_order", id: workOrderId });
    return { id: workOrderId, changed: result.changed ?? false };
  },
  postpone_maintenance_order: async ({ workOrderId, day }) => {
    await post({ action: "postpone_order", id: workOrderId, day });
    return { id: workOrderId, day };
  },

  // ---------- the store ----------
  add_store_item: async (input) => {
    const article = input.articleId
      ? { articleRef: input.articleId, ...given(input, ["storeId", "shelfText"]) }
      : { name: input.name, ...given(input, ["unit", "articleNo", "supplierName", "storeId", "shelfText"]) };
    const added = await post({ action: "add_store_item", article });
    return { id: added.id, ownNumber: added.ownNumber ?? null, created: added.created ?? true, url: MAINTENANCE_URL };
  },
  update_store_item: async (input) => {
    await post({ action: "update_store_item", id: input.storeItemId, item: given(input, ["minQuantity", "shelfText", "articleNo", "supplierName", "name", "unit"]) });
    return { id: input.storeItemId, url: MAINTENANCE_URL };
  },
  create_store_location: async (input) => {
    const created = await post({ action: "create_location", location: { name: input.name, parentId: input.parentId ?? null, kind: input.kind ?? "STORE", isActive: true } });
    return { id: created.id, url: MAINTENANCE_URL };
  },
  update_store_location: async (input) => {
    const location = await readStoreLocation(input.locationId);
    await post({ action: "update_location", id: location.id, location: locationSaveBody(location, input) });
    return { id: location.id, url: MAINTENANCE_URL };
  },
  receive_store_item: async (input) => {
    const result = await post({ action: "receive", move: { itemId: input.storeItemId, locationId: input.locationId, quantity: input.quantity, note: input.note ?? "" } });
    return { storeItemId: input.storeItemId, balance: result.balance };
  },
  withdraw_spare_part: async (input) => {
    const result = await post({ action: "withdraw", move: { itemId: input.storeItemId, workOrderId: input.workOrderId, quantity: input.quantity, note: input.note ?? "", ...given(input, ["locationId", "maintenanceItemId"]) } });
    return { id: result.id, balance: result.balance, text: result.text, url: `/?view=workflow_task&taskId=${encodeURIComponent(String(input.workOrderId))}&taskType=WORK_ORDER` };
  },
  return_spare_part: async ({ withdrawalId }) => {
    await post({ action: "return", id: withdrawalId });
    return { id: withdrawalId, returned: true };
  },
  order_store_item: async ({ storeItemId, quantity }) => {
    const purchase = await post({ action: "order", id: storeItemId, ...(quantity !== undefined ? { quantity } : {}) });
    return { id: purchase.id, label: purchase.label ?? null, url: `/?view=purchase&purchaseId=${encodeURIComponent(String(purchase.id))}` };
  },

  // ---------- remove ----------
  delete_maintenance_part: async ({ partId }) => post({ action: "delete_part", id: partId }),
  delete_maintenance_place: async ({ maintenancePlaceId }) => post({ action: "delete_place", id: maintenancePlaceId }),
  delete_maintenance_item: async ({ maintenanceItemId }) => post({ action: "delete_item", id: maintenanceItemId }),
  delete_maintenance_plan: async ({ planId }) => post({ action: "delete_plan", id: planId }),
  delete_store_item: async ({ storeItemId }) => post({ action: "delete_store_item", id: storeItemId }),
  delete_store_location: async ({ locationId }) => post({ action: "delete_location", id: locationId }),
  unlink_spare_part: async ({ linkId }) => post({ action: "unlink_spare", id: linkId }),
};
