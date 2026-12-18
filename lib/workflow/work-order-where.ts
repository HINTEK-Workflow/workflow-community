/**
 * Var (2026-12-02, beslut 2): one field for where a work order – and a new round's work order – is done. It is one of
 * three: a customer's place (CustomerFacility, as before), a machine in Underhåll (MachinePart: the machine's place is the
 * physical place and the work order shows in the machine's history), or a new machine made right in the field (a name and where
 * it stands, a MaintenancePlace). The registers are never merged: a customer's place and a machine are kept apart, and choosing
 * one clears the other. Pure rules shared by the pages and the tests.
 */
export type WhereValue = { customerId: string | null; facilityId: string | null; machinePartId: string | null };
export type WhereKind = "place" | "machine";
export const WHERE_KIND_LABELS: Record<WhereKind, string> = { place: "Kundens plats", machine: "Maskin i Underhåll" };

/** Which kind the value is: a machine when one is chosen, else the customer's place (also when none is chosen yet). */
export const whereKind = (value: Pick<WhereValue, "machinePartId">): WhereKind => value.machinePartId ? "machine" : "place";

/** A customer's place chosen: the machine is let go. */
export const withPlace = (customerId: string | null, facilityId: string | null): WhereValue => ({ customerId, facilityId, machinePartId: null });

/** A machine chosen: the customer's place is let go; the machine's owner (its customer, or the company's own) becomes the customer. */
export const withMachine = (value: WhereValue, machine: { id: string; customerId: string | null } | null): WhereValue =>
  machine ? { customerId: machine.customerId, facilityId: null, machinePartId: machine.id } : { ...value, machinePartId: null };

type Part = { id: string; parentId: string | null; placeId: string | null; name: string; marking?: string; isActive?: boolean; latitude?: number | null; longitude?: number | null };
type Place = { id: string; parentId: string | null; name: string; latitude?: number | null; longitude?: number | null };

/**
 * Where a work order at a machine is done, as the lists, the map and the reports show it. `fieldText` is the machine as a
 * protocol's Maskinen field starts from it (ärende #15): its way from the machine and the part's marking, "Truck 2 (T2)".
 */
export type MachinePlace = { partId: string; machineName: string; placePath: string; label: string; fieldText: string; position: { latitude: number; longitude: number } | null };

const positionOf = (row: { latitude?: number | null; longitude?: number | null } | undefined) =>
  row && typeof row.latitude === "number" && typeof row.longitude === "number" ? { latitude: row.latitude, longitude: row.longitude } : null;

/**
 * A machine as a place (Var, 2026-12-02): its way from the machine ("Truck 3 › Lyftaggregat"), where the machine stands in
 * Underhåll's place tree, the label the lists show ("Truck 3 · Lagret › Hall 2") and its position on the map – the machine's own
 * pin, else its place's or the nearest place above with one (lib/maintenance/location.ts). Null when the part is not known.
 */
export function machinePlace(parts: readonly Part[], places: readonly Place[], partId: string | null | undefined): MachinePlace | null {
  const part = partId ? parts.find((item) => item.id === partId) : undefined;
  if (!part) return null;
  const root = machineOf(parts, part.id) ?? part;
  const names: string[] = [];
  const seen = new Set<string>();
  let current: Part | undefined = part;
  while (current && !seen.has(current.id)) { seen.add(current.id); names.unshift(current.name); current = current.parentId ? parts.find((item) => item.id === current!.parentId) : undefined; }
  const placePath = maintenancePlacePath(places, root.placeId);
  let position = positionOf(root);
  const visited = new Set<string>();
  for (let place = root.placeId ? places.find((item) => item.id === root.placeId) : undefined; !position && place && !visited.has(place.id); place = place.parentId ? places.find((item) => item.id === place!.parentId) : undefined) {
    visited.add(place.id);
    position = positionOf(place);
  }
  const machineName = names.join(" › ");
  const fieldText = `${machineName}${part.marking?.trim() ? ` (${part.marking.trim()})` : ""}`;
  return { partId: part.id, machineName, placePath, label: placePath ? `${machineName} · ${placePath}` : machineName, fieldText, position };
}

/** A place's way from the top ("Fabriken › Hall 2"). */
export function maintenancePlacePath(places: readonly Place[], placeId: string | null | undefined): string {
  const names: string[] = [];
  const seen = new Set<string>();
  let current = placeId ? places.find((place) => place.id === placeId) : undefined;
  while (current && !seen.has(current.id)) { seen.add(current.id); names.unshift(current.name); current = current.parentId ? places.find((place) => place.id === current!.parentId) : undefined; }
  return names.join(" › ");
}

/** The machine a part belongs to (its root). */
export function machineOf(parts: readonly Part[], partId: string): Part | null {
  const seen = new Set<string>();
  let current = parts.find((part) => part.id === partId);
  while (current?.parentId && !seen.has(current.id)) {
    seen.add(current.id);
    const parent = parts.find((part) => part.id === current!.parentId);
    if (!parent) break;
    current = parent;
  }
  return current ?? null;
}

/** A machine or part as the choice shows it: its way from the machine, its marking, and where the machine stands. */
export function machineChoiceLabel(parts: readonly Part[], places: readonly Place[], partId: string): string {
  const part = parts.find((item) => item.id === partId);
  if (!part) return "";
  const names: string[] = [];
  const seen = new Set<string>();
  let current: Part | undefined = part;
  while (current && !seen.has(current.id)) { seen.add(current.id); names.unshift(current.name); current = current.parentId ? parts.find((item) => item.id === current!.parentId) : undefined; }
  const root = machineOf(parts, partId);
  const where = maintenancePlacePath(places, root?.placeId);
  return `${names.join(" › ")}${part.marking ? ` (${part.marking})` : ""}${where ? ` · ${where}` : ""}`;
}

/** The machines and parts to choose among: active ones (and the chosen one), machines first in name order, each with its parts under it. */
export function machineChoices(parts: readonly Part[], places: readonly Place[], chosen: string | null = null): { id: string; label: string; depth: number }[] {
  const out: { id: string; label: string; depth: number }[] = [];
  const shown = (part: Part) => part.isActive !== false || part.id === chosen;
  const walk = (parentId: string | null, depth: number, seen: Set<string>) => {
    for (const part of parts.filter((item) => item.parentId === parentId && shown(item)).sort((a, b) => a.name.localeCompare(b.name, "sv"))) {
      if (seen.has(part.id) || depth > 6) continue;
      seen.add(part.id);
      out.push({ id: part.id, label: depth ? `${part.name}${part.marking ? ` (${part.marking})` : ""}` : machineChoiceLabel(parts, places, part.id), depth });
      walk(part.id, depth + 1, seen);
    }
  };
  walk(null, 0, new Set());
  return out;
}
