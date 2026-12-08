import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/kfid/server";
import { visibleFormsWhere } from "@/lib/kfid/form-scope";
import { formPermissionArea, hasWorkflowPermission } from "@/lib/workflow/permissions";
import { protocolFindings } from "@/lib/workflow/round-follow-up";
import { PART_LIMIT, type MaintenanceCaller } from "./model";
import { audit, requireMaintenance, type Db } from "./server";
import {
  imageMapInputSchema, imageMapTargetProblem, mapAbove, ownerChain, ownerExists, ownerKey, roundTargets, subtreePartIds, subtreeTargets, targetKey,
  type ImageMap, type MapAbove, type MapBackground, type MapElement, type MapOwner, type MapTree, type RoundPoint, type StoredImageMap,
} from "./image-map";
import { floorPlanSchema, type FloorPlan } from "./floor-plan";
import { companySymbolsOf } from "./map-symbols-server";
import type { CompanySymbol } from "./map-symbols";

/**
 * Bildkarta on the server (2026-12-05; the rules: ./image-map.ts). One optional map per node of Underhåll's tree, kept in
 * MaintenanceImageMap (migration 20261205130000_maintenance_image_maps) with its uploaded backgrounds in MaintenanceMapImage.
 *
 * Who: everyone who may read Underhåll sees the maps; only who may change Underhåll saves or removes one (requireMaintenance). The
 * route (app/api/maintenance) checks the session, the company, Cloud write access, the test account's limits and Origin. Every query
 * is bound to the caller's company, and the database binds a map to its owner and its picture through [id, organizationId].
 *
 * The server checks each target on save (imageMapTargetProblem): a button, area or symbol only in the owner's subtree, Förråd or a
 * driftrond done there; Gå till anywhere in the company's tree; nothing from another company. A saved map carries a version, so two
 * people saving at once never overwrite each other.
 */

const OWNER_NOT_FOUND = "Platsen, maskinen eller delen hittades inte.";
const STALE = "Bildkartan har ändrats av någon annan. Läs in den igen.";
/** An uploaded picture no map uses any longer is removed after this long (the editor may still be choosing). */
export const MAP_IMAGE_GRACE_MS = 24 * 60 * 60 * 1000;
/** At most this many maps per company (the tree holds at most 5 000 parts and 2 000 places). */
export const IMAGE_MAP_LIMIT = 2000;
const ROUND_LIMIT = 60;

export const imageMapOwnerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("all") }),
  z.object({ kind: z.literal("place"), id: z.string().trim().min(1).max(100) }),
  z.object({ kind: z.literal("part"), id: z.string().trim().min(1).max(100) }),
]);
/** The owner from the address: `scope=all`, `scope=place&id=` or `scope=part&id=`. */
export function imageMapOwnerOf(scope: string | null, id: string | null): MapOwner {
  const parsed = imageMapOwnerSchema.safeParse(scope === "all" ? { kind: "all" } : { kind: scope, id: id ?? "" });
  if (!parsed.success) throw new ApiError(400, "Okänd bildkarta.");
  return parsed.data;
}

/**
 * `plan` (migration 20261207120000_maintenance_image_map_plan): the drawn floor plan and the scale as JSON, null for a map without.
 * Read through this type so the code also compiles against a client generated before the column (the build generates it).
 */
type Row = Prisma.MaintenanceImageMapGetPayload<object> & { plan?: unknown };
/** A stored plan, or null when there is none or it cannot be read (the map then opens without it). */
const planOf = (raw: unknown): FloorPlan | null => {
  if (raw === null || raw === undefined) return null;
  const parsed = floorPlanSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
};
const ownerWhere = (organizationId: string, owner: MapOwner): Prisma.MaintenanceImageMapWhereInput =>
  owner.kind === "all" ? { organizationId, scope: "ALL" } : owner.kind === "place" ? { organizationId, scope: "PLACE", placeId: owner.id } : { organizationId, scope: "PART", partId: owner.id };
const rowOwner = (row: Pick<Row, "scope" | "placeId" | "partId">): MapOwner =>
  row.scope === "PLACE" && row.placeId ? { kind: "place", id: row.placeId } : row.scope === "PART" && row.partId ? { kind: "part", id: row.partId } : { kind: "all" };

/** The company's tree, light: names and parents only. */
export async function mapTreeOf(db: Db, organizationId: string): Promise<MapTree> {
  const [places, parts] = await Promise.all([
    db.maintenancePlace.findMany({ where: { organizationId }, select: { id: true, parentId: true, name: true }, take: 2000 }),
    db.machinePart.findMany({ where: { organizationId }, select: { id: true, parentId: true, placeId: true, name: true }, take: PART_LIMIT }),
  ]);
  return { places, parts };
}

/** What the tab shows: the map as the server keeps it, and whether its picture is gone (removed under Bilder). */
export type ImageMapView = StoredImageMap & { backgroundGone: boolean };
async function viewsOf(organizationId: string, rows: readonly Row[]): Promise<Map<string, ImageMapView>> {
  const partImageIds = rows.flatMap((row) => row.partImageId ? [row.partImageId] : []);
  const mapImageIds = rows.flatMap((row) => row.mapImageId ? [row.mapImageId] : []);
  const [partImages, mapImages] = await Promise.all([
    partImageIds.length ? prisma.machinePartImage.findMany({ where: { organizationId, id: { in: partImageIds } }, select: { id: true, filename: true } }) : [],
    mapImageIds.length ? prisma.maintenanceMapImage.findMany({ where: { organizationId, id: { in: mapImageIds } }, select: { id: true, filename: true } }) : [],
  ]);
  const names = new Map([...partImages, ...mapImages].map((image) => [image.id, image.filename]));
  const out = new Map<string, ImageMapView>();
  for (const row of rows) {
    const parsed = imageMapInputSchema.shape.elements.safeParse(row.elements);
    const background: MapBackground = row.backgroundKind === "part_image" && row.partImageId ? { kind: "image", imageId: row.partImageId, name: names.get(row.partImageId) ?? "" }
      : row.backgroundKind === "upload" && row.mapImageId ? { kind: "upload", imageId: row.mapImageId, name: names.get(row.mapImageId) ?? "" }
      : row.backgroundKind === "plan" ? { kind: "plan" }
      : row.backgroundKind === "site" ? { kind: "sample", drawing: "site" } : { kind: "sample" };
    const gone = (background.kind === "image" || background.kind === "upload") && !names.has(background.imageId);
    out.set(ownerKey(rowOwner(row)), { background, aspect: row.aspect, elements: parsed.success ? parsed.data as MapElement[] : [], plan: planOf(row.plan), version: row.version, backgroundGone: gone });
  }
  return out;
}

/**
 * The driftronder done on these machines and parts (a work order of the round stands on one of them; `"all"`: on any machine),
 * with how the latest protocol went. `readable`: only rounds of forms the person may read (what the map shows); without it, every
 * round of the company (what a save may keep).
 */
export async function roundsOf(caller: MaintenanceCaller, partIds: readonly string[] | "all", readable = true): Promise<RoundPoint[]> {
  if (partIds !== "all" && !partIds.length) return [];
  const orders = await prisma.workflowTask.findMany({
    where: { organizationId: caller.organizationId, kind: "WORK_ORDER", roundScheduleId: { not: null }, machinePartId: partIds === "all" ? { not: null } : { in: [...partIds] } },
    select: { roundScheduleId: true }, distinct: ["roundScheduleId"], take: 500,
  });
  const ids = orders.flatMap((order) => order.roundScheduleId ? [order.roundScheduleId] : []);
  if (!ids.length) return [];
  const schedules = await prisma.formSchedule.findMany({ where: { organizationId: caller.organizationId, id: { in: ids }, deletedAt: null }, select: { id: true, title: true, templateId: true }, orderBy: { title: "asc" }, take: ROUND_LIMIT });
  let shown = schedules;
  if (readable && !caller.admin) {
    const templates = await prisma.formTemplate.findMany({ where: { id: { in: [...new Set(schedules.map((row) => row.templateId))] }, ...visibleFormsWhere(caller.organizationId) }, select: { id: true, permissionArea: true } });
    const area = new Map(templates.map((template) => [template.id, template.permissionArea]));
    shown = schedules.filter((row) => hasWorkflowPermission(caller.permissions, formPermissionArea(area.get(row.templateId)), "read"));
  }
  if (!shown.length) return [];
  // The latest protocol of each round (its occurrence day, then the last change): done, and whether a brist is still open.
  const latest = await prisma.$queryRaw<{ scheduleId: string; occurrence: string | null; data: unknown }[]>`
    select distinct on (sid) sid as "scheduleId", occurrence, data from (
      select t.data #>> '{details,values,round,scheduleId}' as sid, t.data #>> '{details,values,round,occurrence}' as occurrence, t.data, t."updatedAt"
      from "WorkflowTask" t
      where t."organizationId" = ${caller.organizationId} and t.kind = 'FORM' and t.status <> 'CANCELLED'
        and t.data #>> '{details,values,round,scheduleId}' = any(${shown.map((row) => row.id)}::text[])
    ) p order by sid, occurrence desc nulls last, "updatedAt" desc`;
  const byRound = new Map(latest.map((row) => [row.scheduleId, row]));
  return shown.map((row): RoundPoint => {
    const protocol = byRound.get(row.id);
    if (!protocol) return { id: row.id, title: row.title, status: "unchecked", day: null };
    const open = protocolFindings(protocol.data).some((finding) => !finding.fixedOnSite && !finding.workOrderId);
    return { id: row.id, title: row.title, status: open ? "fault" : "checked", day: protocol.occurrence };
  });
}
const roundPartsOf = (owner: MapOwner, tree: MapTree): string[] | "all" => owner.kind === "all" ? "all" : subtreePartIds(owner, tree);

export type ImageMapAnswer = {
  /** The node's own map, or null. */
  map: ImageMapView | null;
  /** Without a map of its own: the nearest map above that draws the node (or a node on the way down), with that map's driftronder. */
  above: (MapAbove<ImageMapView> & { rounds: RoundPoint[] }) | null;
  /** The nodes that have a map of their own ("all", "place.<id>", "part.<id>"): the small map mark. */
  owners: string[];
  /** The driftronder done on the node's subtree, with their status. */
  rounds: RoundPoint[];
  canEdit: boolean;
  /** Egna symboler (2026-12-07): the company's own symbols and their list's version (./map-symbols-server.ts). */
  symbols: CompanySymbol[];
  symbolsVersion: number;
};

/** A node's Bildkarta: its own map, else the nearest map above that draws it; for whoever may read Underhåll. */
export async function imageMapOf(caller: MaintenanceCaller, owner: MapOwner): Promise<ImageMapAnswer> {
  const access = requireMaintenance(caller, "read");
  const tree = await mapTreeOf(prisma, caller.organizationId);
  if (!ownerExists(owner, tree)) throw new ApiError(404, OWNER_NOT_FOUND);
  const keys = await prisma.maintenanceImageMap.findMany({ where: { organizationId: caller.organizationId }, select: { scope: true, placeId: true, partId: true }, take: IMAGE_MAP_LIMIT });
  const owners = keys.map((row) => ownerKey(rowOwner(row)));
  const has = new Set(owners);
  // The node's own map and those of the nodes above it (the fallback), read at once.
  const chain = (has.has(ownerKey(owner)) ? [owner] : ownerChain(owner, tree).map((step) => step.owner)).filter((node) => has.has(ownerKey(node)));
  const rows = chain.length ? await prisma.maintenanceImageMap.findMany({ where: { OR: chain.map((node) => ownerWhere(caller.organizationId, node)) }, take: 100 }) : [];
  const views = await viewsOf(caller.organizationId, rows);
  const own = views.get(ownerKey(owner)) ?? null;
  const found = own ? null : mapAbove(owner, tree, (node) => views.get(ownerKey(node)) ?? null);
  const [rounds, aboveRounds, symbols] = await Promise.all([
    roundsOf(caller, roundPartsOf(owner, tree)),
    found ? roundsOf(caller, roundPartsOf(found.owner, tree)) : Promise.resolve([]),
    companySymbolsOf(caller.organizationId),
  ]);
  return { map: own, above: found ? { ...found, rounds: aboveRounds } : null, owners, rounds, canEdit: access.edit, symbols: symbols.symbols, symbolsVersion: symbols.version };
}
/**
 * Spara (the map's editor): the whole map at once. `version` is the one the editor started from, null for a new map. The background
 * must be the company's (a part picture or an uploaded one), every target passes imageMapTargetProblem, and an older version is
 * refused. Returns the saved map's new version.
 */
export async function saveImageMap(caller: MaintenanceCaller, owner: MapOwner, version: number | null, raw: unknown): Promise<{ version: number; removedFiles: string[] }> {
  requireMaintenance(caller, "edit");
  const parsed = imageMapInputSchema.safeParse(raw);
  if (!parsed.success) throw new ApiError(422, parsed.error.issues[0]?.message || "Bildkartan kunde inte läsas.");
  const input = parsed.data as ImageMap;
  const organizationId = caller.organizationId;
  const tree = await mapTreeOf(prisma, organizationId);
  if (!ownerExists(owner, tree)) throw new ApiError(404, OWNER_NOT_FOUND);
  const saved = await prisma.maintenanceImageMap.findFirst({ where: ownerWhere(organizationId, owner) });
  if (saved && version === null) throw new ApiError(409, STALE);
  if (!saved && version !== null) throw new ApiError(409, STALE);

  // The background: the company's own picture, or the same one the saved map already had.
  const background = input.background;
  const savedBackground = saved ? (saved.backgroundKind === "part_image" ? saved.partImageId : saved.backgroundKind === "upload" ? saved.mapImageId : null) : null;
  if (background.kind === "image" && background.imageId !== savedBackground && !(await prisma.machinePartImage.count({ where: { organizationId, id: background.imageId } })))
    throw new ApiError(404, "Bilden hittades inte. Välj en ny bakgrundsbild.");
  if (background.kind === "upload" && !(await prisma.maintenanceMapImage.count({ where: { organizationId, id: background.imageId } })))
    throw new ApiError(404, "Bilden hittades inte. Välj en ny bakgrundsbild.");

  // The targets: the subtree, the whole tree for Gå till, the driftronder done there, and what the saved map already pointed at.
  const everything = subtreeTargets({ kind: "all" }, tree);
  const targets = owner.kind === "all" ? everything : subtreeTargets(owner, tree);
  const rounds = await roundsOf(caller, roundPartsOf(owner, tree), false);
  const before = new Map<string, string>();
  for (const element of saved ? imageMapInputSchema.shape.elements.safeParse(saved.elements).data ?? [] : []) if (element.type !== "line" && element.target) before.set(element.id, targetKey(element.target));
  const roundIds = await prisma.formSchedule.findMany({ where: { organizationId, id: { in: [...before.values()].flatMap((key) => key.startsWith("round:") ? [key.slice(6)] : []) } }, select: { id: true } });
  const keysOf = (items: readonly { kind: string; id: string }[]) => new Set(items.map((item) => `${item.kind}:${item.id}`));
  const problem = imageMapTargetProblem(input.elements, {
    targets: keysOf(targets), everything: keysOf(everything), rounds: keysOf(roundTargets(rounds)),
    stillOurs: new Set([...keysOf(everything), ...roundIds.map((row) => `round:${row.id}`)]), before,
  });
  if (problem) throw new ApiError(422, problem);

  const data = {
    backgroundKind: background.kind === "sample" ? (background.drawing === "site" ? "site" : "sample") : background.kind === "plan" ? "plan" : background.kind === "image" ? "part_image" : "upload",
    partImageId: background.kind === "image" ? background.imageId : null,
    mapImageId: background.kind === "upload" ? background.imageId : null,
    aspect: input.aspect, elements: input.elements as unknown as Prisma.InputJsonValue, updatedById: caller.userId,
    // The floor plan and the scale (checked by the schema: walls, doors and gates on existing walls, room names); DbNull for none.
    plan: input.plan ? input.plan as unknown as Prisma.InputJsonValue : Prisma.DbNull,
  };
  const scope = owner.kind === "all" ? "ALL" : owner.kind === "place" ? "PLACE" : "PART";
  const next = await prisma.$transaction(async (tx) => {
    if (!saved) {
      if (await tx.maintenanceImageMap.count({ where: { organizationId } }) >= IMAGE_MAP_LIMIT) throw new ApiError(422, `Högst ${IMAGE_MAP_LIMIT} bildkartor per företag.`);
      try {
        await tx.maintenanceImageMap.create({ data: { organizationId, scope, placeId: owner.kind === "place" ? owner.id : null, partId: owner.kind === "part" ? owner.id : null, ...data, createdById: caller.userId } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ApiError(409, STALE);
        throw error;
      }
      await audit(tx, caller, "maintenance_image_map_created", `Bildkarta skapad: ${ownerKey(owner)}`);
      return 1;
    }
    const changed = await tx.maintenanceImageMap.updateMany({ where: { id: saved.id, organizationId, version: version ?? -1 }, data: { ...data, version: { increment: 1 } } });
    if (!changed.count) throw new ApiError(409, STALE);
    await audit(tx, caller, "maintenance_image_map_saved", `Bildkarta sparad: ${ownerKey(owner)}`);
    return (version ?? 0) + 1;
  });
  // A background the map no longer uses goes when no other map has it.
  const letGo = saved?.mapImageId && saved.mapImageId !== data.mapImageId ? [saved.mapImageId] : [];
  return { version: next, removedFiles: letGo.length ? await unusedMapImages(organizationId, MAP_IMAGE_GRACE_MS, letGo) : [] };
}

/** Börja om: the node's map goes (after the editor's question). Returns the pictures no map uses any longer, to remove from storage. */
export async function deleteImageMap(caller: MaintenanceCaller, owner: MapOwner, version: number): Promise<{ removedFiles: string[] }> {
  requireMaintenance(caller, "edit");
  const saved = await prisma.maintenanceImageMap.findFirst({ where: ownerWhere(caller.organizationId, owner), select: { id: true, mapImageId: true } });
  if (!saved) throw new ApiError(404, "Bildkartan hittades inte.");
  await prisma.$transaction(async (tx) => {
    const removed = await tx.maintenanceImageMap.deleteMany({ where: { id: saved.id, organizationId: caller.organizationId, version } });
    if (!removed.count) throw new ApiError(409, STALE);
    await audit(tx, caller, "maintenance_image_map_deleted", `Bildkarta borttagen: ${ownerKey(owner)}`);
  });
  return { removedFiles: await unusedMapImages(caller.organizationId, MAP_IMAGE_GRACE_MS, saved.mapImageId ? [saved.mapImageId] : []) };
}

// ---------- uploaded backgrounds (bytes in lib/kfid/storage.ts, the route app/api/maintenance/map-images) ----------

/** Who may upload a background: who may change Underhåll. */
export function requireMapImageUpload(caller: MaintenanceCaller) {
  requireMaintenance(caller, "edit");
}
export async function addMapImage(caller: MaintenanceCaller, file: { filename: string; storagePath: string; mimeType: string; size: number }) {
  requireMaintenance(caller, "edit");
  const row = await prisma.maintenanceMapImage.create({ data: { organizationId: caller.organizationId, ...file, createdById: caller.userId }, select: { id: true, filename: true } });
  return { id: row.id, name: row.filename };
}
/** A background for the app: the caller's company and the read right. */
export async function readableMapImage(caller: MaintenanceCaller, id: string) {
  requireMaintenance(caller, "read");
  const image = await prisma.maintenanceMapImage.findFirst({ where: { id, organizationId: caller.organizationId } });
  if (!image) throw new ApiError(404, "Bilden hittades inte.");
  return image;
}
/**
 * The company's uploaded backgrounds that no map uses and that are older than `graceMs` (an editor may still be choosing one that is
 * newer): their rows go, and their files are returned for the caller to remove from storage.
 */
export async function unusedMapImages(organizationId: string, graceMs = MAP_IMAGE_GRACE_MS, also: readonly string[] = []): Promise<string[]> {
  const before = new Date(Date.now() - graceMs);
  // `also`: pictures a map has just let go of (a new background, or the map removed) go at once when nothing else uses them.
  const unused = await prisma.maintenanceMapImage.findMany({
    where: { organizationId, maps: { none: {} }, OR: [{ createdAt: { lte: before } }, ...(also.length ? [{ id: { in: [...also] } }] : [])] }, select: { id: true, storagePath: true }, take: 200,
  });
  if (!unused.length) return [];
  // Removed one by one: a map that took the picture in between keeps it (the database refuses that delete).
  const files: string[] = [];
  for (const image of unused) {
    try {
      const removed = await prisma.maintenanceMapImage.deleteMany({ where: { id: image.id, organizationId, maps: { none: {} } } });
      if (removed.count) files.push(image.storagePath);
    } catch { /* still in use */ }
  }
  return files;
}
