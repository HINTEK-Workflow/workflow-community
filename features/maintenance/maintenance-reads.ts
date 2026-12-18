import { api } from "@/features/kfid/api";
import type { PagedList } from "@/lib/paged-list";
import { documentAddresses } from "@/lib/documents/model";
import { DEFAULT_KEY_FIGURE_PERIOD, type KeyFigurePeriod } from "@/lib/machine/key-figures";
import type { MapBackground, MapOwner } from "@/lib/maintenance/image-map";
import { PLACE_ALL, PLACE_NONE } from "@/lib/maintenance/place-model";
import type { MachineRound } from "@/lib/workflow/round-work-orders";
import { forgetWorkspaceCache, invalidateWorkspaceCache } from "@/lib/workflow/workspace-cache";
import type { AnyViewRead, ViewRead } from "@/lib/workflow/view-reads";
import type { TaskListSource } from "@/features/workflow/work-list-items";
import { mapImageUrl, type ImageMapAnswer } from "./image-map/image-map-api";
import type { MachineCheck } from "./machine-checks";
import { partImageUrl, type Cost, type FollowUp, type PartDetail, type StoreArticleCard, type StorePlaceCard, type Tree } from "./maintenance-api";

/**
 * What Underhåll's views read, by name (2026-12-14: "bara det som behöver laddas in"). Each view makes its read with
 * useViewRead and the page knows beforehand what a machine, a place, a tab or a shelf needs (partReads, placeReads …), so the new one is
 * drawn when all of it has come (features/kfid/use-held-view.ts) – and at once when it is kept since before. The key is the address, so
 * the kept answers belong to one person in one company and are read again after every change.
 */
const gone = (cause: unknown) => [403, 404, 410].includes((cause as { status?: number } | null)?.status ?? 0);
const address = <T,>(key: string, then?: (answer: T) => readonly AnyViewRead[]): ViewRead<T> => ({
  key, then,
  read: async (signal) => {
    try { return await api<T>(key, { cache: "no-store", signal }, { change: false }); }
    // Taken away, or no longer this person's to read: what was kept of it goes too.
    catch (cause) { if (gone(cause)) forgetWorkspaceCache(key); throw cause; }
  },
});
const maintenance = <T,>(query: string, then?: (answer: T) => readonly AnyViewRead[]) => address<T>(`/api/maintenance?${query}`, then);
const id = encodeURIComponent;
/** After a change: everything on the page that reads from Underhåll, the work orders or the rounds reads again, and shows what it has meanwhile. */
export function refreshMaintenance() {
  for (const prefix of ["/api/maintenance", "/api/work-items", "/api/form-schedules"]) invalidateWorkspaceCache(prefix);
}

/**
 * A picture the view shows, held so that it is drawn together with the rest. One that cannot be read is left to the view; a slow one
 * (PICTURE_PATIENCE_MS) is not waited for.
 */
const PICTURE_PATIENCE_MS = 1500;
export const pictureRead = (url: string): ViewRead<unknown> => ({
  key: `picture ${url}`,
  read: () => new Promise((resolve) => {
    const image = new Image();
    const done = () => resolve(image);
    image.src = url;
    image.decode().then(done, done);
    setTimeout(done, PICTURE_PATIENCE_MS);
  }),
});

export const treeRead = maintenance<Tree>("part=tree");
export const detailRead = (partId: string) => maintenance<PartDetail>(`part=detail&id=${id(partId)}`, (detail) => {
  const main = detail.images.find((image) => image.isMain);
  return main ? [pictureRead(partImageUrl(main.id))] : [];
});
export const costRead = (partId: string) => maintenance<Cost>(`part=cost&id=${id(partId)}`);
export const placeCostRead = (choice: string) => maintenance<Cost>(`part=place_cost&id=${id(choice)}`);
export const keyFiguresRead = <T,>(partId: string, days: KeyFigurePeriod = DEFAULT_KEY_FIGURE_PERIOD) => maintenance<T>(`part=kpi&id=${id(partId)}&days=${days}`);
export const eventsRead = <T,>(partId: string, page = 1) => maintenance<T>(`part=events&id=${id(partId)}&page=${page}`);
export const plansRead = <T,>(partId: string) => maintenance<T>(`part=plans&id=${id(partId)}`, (answer) => (answer as { plans: unknown[] }).plans.length ? [followUpRead("part", partId)] : []);
export const historyAddress = (partId: string) => `/api/maintenance?${new URLSearchParams({ part: "history", id: partId })}`;
export const followUpRowsAddress = (scope: "part" | "place", of: string, list: "late" | "soon") => `/api/maintenance?${new URLSearchParams({ part: "follow_up_rows", scope, id: of, list })}`;
/** Förfallet is open from the start on a place's card, so its first rows belong to the card. */
export const followUpRead = (scope: "part" | "place", of: string) => maintenance<FollowUp>(`part=follow_up&scope=${scope}&id=${id(of)}`,
  (answer) => scope === "place" && answer.lateCount ? [address<PagedList<unknown>>(followUpRowsAddress(scope, of, "late"))] : []);

/** The machine's work orders and rounds say whether their tabs are shown and how many there are, so a "no" is an answer too. */
export type WorkOrderPage = { items: TaskListSource[]; total: number; page: number; pages: number };
const WORK_ORDER_PAGE = 12;
export const workOrdersAddress = (partId: string, page = 1) => `/api/work-items?${new URLSearchParams({ kind: "WORK_ORDER", scope: "all", filter: "all", sort: "updated", machine: partId, page: String(page), limit: String(WORK_ORDER_PAGE) })}`;
export const workOrdersRead = (partId: string): ViewRead<{ denied: boolean; page: WorkOrderPage | null }> => {
  const own = address<WorkOrderPage>(workOrdersAddress(partId));
  return { key: own.key, read: async (signal) => {
    try { return { denied: false, page: await own.read(signal) }; }
    catch (cause) { if ((cause as { status?: number }).status === 403) return { denied: true, page: null }; throw cause; }
  } };
};
export type RoundsAnswer = { checks: MachineCheck[]; rounds: MachineRound[] | null };
export const roundsRead = (partId: string): ViewRead<RoundsAnswer> => {
  const own = address<{ checks: MachineCheck[]; rounds?: MachineRound[] | null }>(`/api/form-schedules?machine=${id(partId)}`);
  return { key: own.key, read: async (signal) => {
    try { const answer = await own.read(signal); return { checks: answer.checks, rounds: answer.rounds ?? null }; }
    catch (cause) { if ((cause as { status?: number }).status === 403) return { checks: [], rounds: null }; throw cause; }
  } };
};

const backgroundOf = (map: { background: MapBackground; backgroundGone: boolean } | null | undefined) => !map || map.backgroundGone || map.background.kind === "sample" || map.background.kind === "plan" ? []
  : [pictureRead(map.background.kind === "image" ? partImageUrl(map.background.imageId) : mapImageUrl(map.background.imageId))];
export const imageMapRead = (owner: MapOwner) => maintenance<ImageMapAnswer>(`part=image_map&${owner.kind === "all" ? "scope=all" : `scope=${owner.kind}&id=${id(owner.id)}`}`,
  (answer) => backgroundOf(answer.map ?? answer.above?.map));

/** The documents a machine's tab Dokument shows: its own and, with an owner and the module Kunder, the customer's. */
const DOCUMENT_PAGE = 25;
export const documentsRead = (owner: { machinePartId: string } | { customerId: string }) => address<unknown>(documentAddresses(owner).list(DOCUMENT_PAGE));

/** A tab of a machine or part, beyond what the card itself reads. */
export function partTabReads(tab: string, partId: string, machine?: { id: string; customerId: string | null } | null): readonly AnyViewRead[] {
  switch (tab) {
    case "Översikt": return [costRead(partId), keyFiguresRead(partId)];
    case "Kostnad": return [costRead(partId)];
    case "Historik": return [address(historyAddress(partId))];
    case "Händelser": return [eventsRead(partId)];
    case "Underhållsplaner": return [plansRead(partId)];
    case "Bildkarta": return [imageMapRead({ kind: "part", id: partId })];
    case "Dokument": return machine ? [documentsRead({ machinePartId: machine.id }), ...(machine.customerId ? [documentsRead({ customerId: machine.customerId })] : [])] : [];
    default: return [];
  }
}
/** A machine or part opened on a tab: its card, the two lists behind its tabs' numbers, and the tab. */
export const partReads = (partId: string, tab = "Översikt"): readonly AnyViewRead[] => [detailRead(partId), workOrdersRead(partId), roundsRead(partId), ...partTabReads(tab, partId)];
/** A place (Alla platser and Utan plats too) opened on a tab. */
export const placeReads = (choice: string, owner: MapOwner | null, tab = "Översikt"): readonly AnyViewRead[] => tab === "Bildkarta" && owner ? [imageMapRead(owner)] : [placeCostRead(choice), followUpRead("place", choice)];

/** What the address chooses in Anläggning, as one word: a machine or part, or a place (Alla platser and Utan plats too). */
export const partKey = (partId: string) => `part:${partId}`;
export const placeKey = (choice: string) => `place:${choice}`;
export const partOfKey = (key: string) => key.startsWith("part:") ? key.slice(5) : null;
/** The node whose Bildkarta a place's card shows; Utan plats is no node of its own. */
export const placeOwner = (choice: string): MapOwner | null => choice === PLACE_NONE ? null : choice === PLACE_ALL ? { kind: "all" } : { kind: "place", id: choice };
export function nodeReads(key: string, onMap: boolean): readonly AnyViewRead[] {
  const part = partOfKey(key);
  const tab = onMap ? "Bildkarta" : "Översikt";
  if (part) return partReads(part, tab);
  const choice = key.slice("place:".length);
  return placeReads(choice, placeOwner(choice), tab);
}

// ---------- Förråd ----------

/** The list of articles at a place; the tree of places and the chips' counts come with it. */
export const storeListAddress = ({ filter = "all", sort, store, q = "" }: { filter?: string; sort: string; store: string | null; q?: string }) =>
  `/api/maintenance?${new URLSearchParams({ part: "store", filter, sort, ...(store ? { store } : {}), ...(q.trim() ? { q: q.trim() } : {}) })}`;
export const storePlaceRead = (store: string | null) => maintenance<StorePlaceCard>(store ? `part=store_place&id=${id(store)}` : "part=store_place");
export const storeArticleRead = (article: string) => maintenance<StoreArticleCard>(`part=store_article&id=${id(article)}`);
export const storeLogAddress = (of: { itemId?: string; store?: string | null }) => {
  const params = new URLSearchParams(of.itemId ? { itemId: of.itemId } : of.store ? { store: of.store } : {});
  return `/api/maintenance?part=log${params.size ? `&${params}` : ""}`;
};
export const storeReads = ({ list, store, article, log }: { list: string; store: string | null; article: string | null; /** The open tab is Uttag och händelser. */ log: boolean }): readonly AnyViewRead[] => [
  address(list), article ? storeArticleRead(article) : storePlaceRead(store), ...(log ? [address(storeLogAddress(article ? { itemId: article } : { store }))] : []),
];
export const storeLogRead = (of: { itemId?: string; store?: string | null }) => address<unknown>(storeLogAddress(of));
