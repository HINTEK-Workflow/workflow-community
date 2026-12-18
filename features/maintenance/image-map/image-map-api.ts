"use client";

import { api } from "@/features/kfid/api";
import type { ImageMap, MapAbove, MapOwner, RoundPoint, StoredImageMap } from "@/lib/maintenance/image-map";
import type { CompanySymbol } from "@/lib/maintenance/map-symbols";
import { maintenanceGet, maintenancePost } from "../maintenance-api";

/** Bildkarta: the answer of ?part=image_map (lib/maintenance/image-map-server.ts imageMapOf). */
export type ImageMapView = StoredImageMap & { backgroundGone: boolean };
export type ImageMapAnswer = {
  map: ImageMapView | null;
  above: (MapAbove<ImageMapView> & { rounds: RoundPoint[] }) | null;
  owners: string[];
  rounds: RoundPoint[];
  canEdit: boolean;
  /** Egna symboler: the company's own symbols and their list's version. */
  symbols: CompanySymbol[];
  symbolsVersion: number;
};

const ownerQuery = (owner: MapOwner) => owner.kind === "all" ? "scope=all" : `scope=${owner.kind}&id=${encodeURIComponent(owner.id)}`;
export const imageMapGet = (owner: MapOwner) => maintenanceGet<ImageMapAnswer>(`part=image_map&${ownerQuery(owner)}`);
export const imageMapSave = (owner: MapOwner, version: number | null, map: ImageMap) => maintenancePost<{ version: number }>({ action: "save_image_map", owner, version, map });
export const imageMapDelete = (owner: MapOwner, version: number) => maintenancePost<{ ok: true }>({ action: "delete_image_map", owner, version });

/** A picture from the computer as a background (app/api/maintenance/map-images): stored at once, used when the map is saved. */
export async function uploadMapImage(file: File) {
  const form = new FormData();
  form.set("file", file);
  return api<{ id: string; name: string }>("/api/maintenance/map-images", { method: "POST", body: form });
}
export const mapImageUrl = (id: string) => `/api/maintenance/map-images/${encodeURIComponent(id)}`;
