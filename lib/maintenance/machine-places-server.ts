import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { PLACE_LIMIT } from "./place-model";
import { machinePlace, type MachinePlace } from "@/lib/workflow/work-order-where";

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Where the work orders at machines are done (Var, 2026-12-02), for the lists, the map, Planering, the search and the reports: each
 * machine's way, the place it stands on in Underhåll and its position. Read within the company only; the names are shown to anyone
 * who may read the work order, as a customer's place is – they say where the work is, nothing more of Underhåll.
 */
export async function loadMachinePlaces(organizationId: string, partIds: readonly (string | null | undefined)[], db: Db = prisma): Promise<Map<string, MachinePlace>> {
  const wanted = [...new Set(partIds.filter((id): id is string => Boolean(id)))];
  const result = new Map<string, MachinePlace>();
  if (!wanted.length) return result;
  const select = { id: true, parentId: true, placeId: true, name: true, marking: true, latitude: true, longitude: true } as const;
  const parts = await db.machinePart.findMany({ where: { organizationId, id: { in: wanted } }, select });
  // The machines above the parts (a part stands where its machine stands); a tree is a few levels deep.
  let missing = parts.flatMap((part) => part.parentId ? [part.parentId] : []);
  for (let depth = 0; missing.length && depth < 8; depth += 1) {
    const known = new Set(parts.map((part) => part.id));
    const ids = [...new Set(missing.filter((id) => !known.has(id)))];
    if (!ids.length) break;
    const above = await db.machinePart.findMany({ where: { organizationId, id: { in: ids } }, select });
    parts.push(...above);
    missing = above.flatMap((part) => part.parentId ? [part.parentId] : []);
  }
  const places = parts.some((part) => part.placeId) ? await db.maintenancePlace.findMany({ where: { organizationId }, take: PLACE_LIMIT, select: { id: true, parentId: true, name: true, latitude: true, longitude: true } }) : [];
  for (const id of wanted) { const place = machinePlace(parts, places, id); if (place) result.set(id, place); }
  return result;
}
