"use client";

import { plural } from "@/lib/plural";
import { useModuleOn } from "@/features/workflow/use-modules";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Activity, Boxes, CalendarClock, ChevronsDownUp, ClipboardCheck, ChevronsUpDown, ClipboardList, Cog, Factory, FileText, Gauge, History, ImageIcon, Layers, LayoutTemplate, ListTree, MapPin, Move, PackageMinus, Pencil, Plus, Repeat, Rows3, Trash2, Wallet, type LucideIcon,
} from "lucide-react";
import { IconActionBar } from "@/components/icon-action-bar";
import { useEntryState } from "@/components/history-nav";
import { listSearchMatches } from "@/lib/list-filter";
import { ListFilterBar, StatusGrid, useListPrefs } from "@/components/list-filter-bar";
import { ListSearch } from "@/components/list-search";
import { PageBackButton, PageHeader, PageSkeleton } from "@/components/page-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { listMarksHead, markFirst, markOne, MarkBox, MarkedButton } from "@/components/list-marks";
import { ListGroup, ListRow, NativeActions, NativePickerRow } from "@/components/native/list";
import { useNativeTopBar } from "@/components/native/top-bar";
import { DialogActions, Empty, Field, FormPage, FormPanel, Modal, PanelAreaProvider, RowsSkeleton, ShowMore } from "@/features/kfid/ui";
import { DocumentsSection } from "@/features/documents/documents-panel";
import { InPageTabs, type InPageTab } from "@/features/workflow/in-page-tabs";
import { countedTabLabel, countedTabMeasure } from "@/lib/workflow/tabs-in-row";
import { SubMenu } from "@/components/sub-menu";
import { useConfirm } from "@/features/kfid/confirm";
import { markedNames, useListMarks } from "@/features/kfid/use-list-marks";
import { removeEach } from "@/lib/kfid/bulk-selection";
import { PartMachineEvents, PartMachineKeyFigures } from "@/features/integrations/machine-status";
import { indicatorBadge } from "@/features/workflow/indicator-tone";
import { placeIcon, placeParentIds, PlaceTreeView, typeIcon, type PlaceTreeDrag, type PlaceTreeLevel } from "@/features/workflow/place-tree";
import { useNativeMode } from "@/features/workflow/use-detail-level";
import { ArticleSearchField } from "@/features/workflow/catalogue-picker";
import { PhotoPicker } from "@/features/self-inspection/deviation-photos";
import { formatSwedish } from "@/lib/swedish-time";
import { announce } from "@/lib/workflow/toast";
import { cn } from "@/lib/utils";
import { useHeldView, useReadIntent, useViewRead } from "@/features/kfid/use-held-view";
import { formatDowntime, MAINTENANCE_PRIORITY_LABELS, MAINTENANCE_TYPE_LABELS, type MaintenancePriority, type MaintenanceType } from "@/lib/workflow/maintenance";
import {
  ITEM_SOURCE_LABELS, ITEM_STATUS_LABELS, PART_STATUS_LABELS, PART_STATUS_TONES, PART_STATUSES, partIsActive, partPath, quantityText, rootOf, spareQuantityTexts, rootsOf, subtreeIds, type PartListItem, type PartStatus,
} from "@/lib/maintenance/model";
import {
  childLevelName, machinesAt, nextPlaceLevel, partLevelName, partRollups, PLACE_ALL, placeChoice, PLACE_LEVEL_LABELS, PLACE_NONE, placeLevelsUnder, placePath, placeProblem, placeRollups, placeSubtree, rollupBadges,
  type PlaceLevel, type PlaceListItem, type PlaceRollup,
} from "@/lib/maintenance/place-model";
import { filterPartTree, PART_FILTER_LABEL, PART_FILTERS, type PartFilter } from "@/lib/maintenance/tree-filter";
import { moveBody, placesHolding, planTreeDrop, treeAncestors, wholeTreeParent, type WholeTreeItem } from "@/lib/maintenance/tree-move";
import { runHoursHeldText } from "@/lib/machine/run-hours";
import { notesWithFacts, plantTemplate, plantTemplateNotes, recentPlantTemplateKeys } from "@/lib/maintenance/plant-templates";
import { PlantTemplatePicker, readRecentTemplates, rememberRecentTemplate, SINGLE_OBJECT } from "./plant-template-picker";
import { PART_CHILDREN_REFUSAL, partRemovalStep } from "@/lib/maintenance/removal";
import { hoursText, kronor, maintenanceGet, maintenancePost, partImageUrl, partRemovalOf, uploadPartImage, type Cost, type ItemRow, type PartDetail, type Spare, type Tree } from "./maintenance-api";
import { MaintenanceItemEditor, NewItemDialog, WithdrawDialog } from "./maintenance-item-editor";
import { MaintenanceViewTabs, MaintenanceHeader, NEW_BUTTON_WIDTH, type MaintenanceView } from "./maintenance-header";
import { StoreView } from "./maintenance-store";
import { PartPlans } from "./maintenance-plans";
import { MachineChecks, type MachineCheck } from "./machine-checks";
import { MachineRounds, useMachineRounds } from "./machine-rounds";
import { MachineWorkOrders, useMachineWorkOrders } from "./machine-work-orders";
import { PlanFollowUpCard } from "./maintenance-follow-up";
import { PartHistoryTab } from "./maintenance-history";
import { FigureBox } from "./maintenance-figures";
import { partOptions } from "./part-picker";
import { useSetQuery } from "./use-set-query";
import { IMAGE_MAP_ICON, IMAGE_MAP_TAB_PARAM, IMAGE_MAP_TAB_VALUE, ImageMapTab } from "./image-map/image-map-tab";
import { MAP_NODE_MIME } from "./image-map/image-map-canvas";
import { ownerKey, type MapTree } from "@/lib/maintenance/image-map";
import { confirmLeave } from "@/lib/workflow/leave-guard";
import { aboveOf, MachinePositionFields, useMachineMap, useMachinesMap, usePositionFieldset } from "./maintenance-location";
import { positionFact } from "@/lib/maintenance/location";
import { EditorMoreMenu } from "@/components/editor-ribbon";
import { STORE_FILTERS, STORE_SORTS } from "@/lib/maintenance/store-list";
import { allowedFilter } from "@/lib/url-filters";
import { costRead, detailRead, nodeReads, partKey, partOfKey, partTabReads, placeCostRead, placeKey, placeOwner, placeReads, refreshMaintenance, storeListAddress, storeReads, treeRead } from "./maintenance-reads";
import { HeldSign } from "./held-sign";
import { PaneTabs } from "./pane-tabs";
import { TabTop } from "./part-tab";

/**
 * Underhåll (2026-10-30; the look of the proposal app/design-lab/arbetsorder-hallare, view underhall): the module's
 * own page – Anläggning (2026-11-02: left one tree, places with their machines and parts folding out, rows can be dragged;
 * right the machine's card with the tab Delar, a part opens its own card, the light icon menu over them) and Förråd. A maintenance item opens as a
 * page of its own (`&item=`). Cloud only; the server decides who sees and changes what. Återkommande underhåll (2026-10-30) is
 * the part's tab Planer (./maintenance-plans.tsx); its work orders show in Planering → Kalender. The page's head and filter
 * row follow Projekt (2026-10-31): ./maintenance-header.tsx and the shared ListFilterBar.
 */
// Historik (2026-11-27): everything that happened on the part and below in one list, next to the overview.
// Dokument (2026-12-01): the owner's documents beside the pictures. The row is the shared InPageTabs (role="tab", arrow keys).
// Bildkarta (2026-12-04, a real tab since 2026-12-05; ./image-map/README.md): a picture of the plant that leads into the tree.
// Allt om en maskin på ett ställe (beslut 2026-12-11): the six first – Översikt, Arbetsordrar (the machine's work orders as the work order
// list draws them), Ronder (the rounds standing at the machine), Underhållsplaner (before: Planer), Dokument (documents and pictures;
// before: Bilder and Dokument) and Bildkarta. What the card had beside them stays after them, so nothing is lost; the tabs that do
// not fit go under Mer, as before. A tab the person may not read (work orders, rounds) is not shown.
const TABS = ["Översikt", "Arbetsordrar", "Ronder", "Underhållsplaner", "Dokument", "Bildkarta", "Delar", "Historik", "Händelser", "Reservdelar", "Underhållsposter", "Kostnad"] as const;
type Tab = (typeof TABS)[number];
const TAB_ICONS: Record<Tab, LucideIcon> = { Översikt: Gauge, Arbetsordrar: ClipboardCheck, Ronder: Repeat, Underhållsplaner: CalendarClock, Dokument: FileText, Bildkarta: IMAGE_MAP_ICON, Delar: ListTree, Historik: History, Händelser: Activity, Reservdelar: Boxes, Underhållsposter: ClipboardList, Kostnad: Wallet };
// Bildkarta on a place and on Alla platser (the main map, 2026-12-05): the place's card gets the same tab row, Översikt and Bildkarta.
// On a phone Kostnad is a choice of its own too (2026-12-21, the page was too long); its sum stays on Översikt.
type PlaceTab = "Översikt" | "Kostnad" | "Bildkarta";
const PLACE_TABS: readonly InPageTab<PlaceTab>[] = [{ key: "Översikt", label: "Översikt", icon: Gauge }, { key: "Bildkarta", label: "Bildkarta", icon: IMAGE_MAP_ICON }];
const NATIVE_PLACE_TABS: readonly PlaceTab[] = ["Översikt", "Kostnad", "Bildkarta"];
/**
 * The tab in the address (Bildkarta, 2026-12-05: Bakåt must work): `&flik=bildkarta` opens a node on its Bildkarta, and the
 * address follows when the tab is changed (the entry is replaced, as a choice in the tree). Another tab is only kept on the page, as
 * before. A map being edited with changes not saved asks first (Spara-regeln: a tab is a way out too).
 */
function useMapTabInAddress<T extends string>(start: T, mapTab: T, /** The address as it was for what is drawn (useHeldView). */ onMap: boolean): [T, (next: T) => void] {
  const setQuery = useSetQuery();
  const [tab, setTab] = useState<T>(onMap ? mapTab : start);
  // Adjusted while rendering: Bakåt or a link to the map changed the address.
  const [seen, setSeen] = useState(onMap);
  if (onMap !== seen) {
    setSeen(onMap);
    if (onMap) setTab(mapTab); else if (tab === mapTab) setTab(start);
  }
  const choose = (next: T) => {
    if (next === tab) return;
    void confirmLeave().then((ok) => {
      if (!ok) return;
      setTab(next);
      if ((next === mapTab) !== onMap) setQuery({ [IMAGE_MAP_TAB_PARAM]: next === mapTab ? IMAGE_MAP_TAB_VALUE : null });
    });
  };
  return [tab, choose];
}
/** Ny maskin, Ny del and Redigera are a page of their own (2026-12-01: the popup was too narrow for the map): `&machine=`. */
const MACHINE_FORMS = ["new", "child", "edit"] as const;
type MachineForm = (typeof MACHINE_FORMS)[number];
const machineFormOf = (value: string | null): MachineForm | null => (MACHINE_FORMS as readonly string[]).includes(value ?? "") ? value as MachineForm : null;
const when = (value: string) => formatSwedish(value, { dateStyle: "short", timeStyle: "short" });
const asTreeItem = (part: PartListItem) => ({ ...part, customerId: part.customerId ?? "", address: "", postalCode: "", city: "", description: "", objectType: part.partType });
type TreeItem = ReturnType<typeof asTreeItem>;
const partIcon = (part: Pick<TreeItem, "name" | "partType">, level: PlaceTreeLevel): LucideIcon => /linje/i.test(part.partType) ? Rows3 : placeIcon({ name: part.name, objectType: part.partType }, level === "address" ? "object" : level);
/**
 * A machine (a part without a parent) has the factory, unless its type or name says what it is (2026-11-02: a press is a
 * hammer, not a cog). The tree and the part card use the same rule, so they always agree.
 */
const machineIcon = (part: Pick<TreeItem, "name" | "partType">): LucideIcon => /linje/i.test(part.partType) ? Rows3 : typeIcon(`${part.partType} ${part.name}`) ?? Factory;
/**
 * Where to begin, in the words the page shows (betatestrapporten #23: "Börja med Ny plats" while the bar showed Ny plats as a pin
 * only, its label hidden below 64 rem): on a computer Ny maskin and Ny plats in the bar top right; on a phone Ny maskin is the bar's + and Ny plats a row at the bottom.
 */
const startHint = (native: boolean) => native ? "Börja med Ny plats längst ned, eller Ny maskin med plusset uppe till höger."
  : "Börja med Ny maskin uppe till höger. En plats, till exempel Fabriken, lägger du till med Ny plats i samma rad.";

// The place tree: the same row as the customers' places, and "Alla platser" and "Utan plats" as rows of their own around it.
const asPlaceItem = (place: PlaceListItem) => ({ ...place, customerId: "", address: "", postalCode: "", city: "", description: "", isActive: true });
type PlaceTreeItem = ReturnType<typeof asPlaceItem>;
const pseudoPlace = (id: string, name: string): PlaceTreeItem => asPlaceItem({ id, parentId: null, name, level: "SITE", notes: "", version: 0, latitude: null, longitude: null });
const ALL_PLACES = pseudoPlace(PLACE_ALL, "Alla platser");
const NO_PLACE = pseudoPlace(PLACE_NONE, "Utan plats");
const EMPTY_SET: ReadonlySet<string> = new Set();
const placeTreeIcon = (item: PlaceTreeItem): LucideIcon => item.id === PLACE_ALL ? Layers : item.id === PLACE_NONE ? Boxes : MapPin;

// The whole tree (2026-11-02): a row is a place, Utan plats, a machine or a part, and each keeps the look it has elsewhere.
type WholeRow = (PlaceTreeItem | TreeItem) & WholeTreeItem;
const wholePlaceRow = (place: PlaceTreeItem): WholeRow => ({ ...place, treeKind: place.id === PLACE_NONE ? "none" : "place" });
const wholePartRow = (part: TreeItem, placeIds: ReadonlySet<string>): WholeRow => part.parentId ? { ...part, treeKind: "part" } : { ...part, parentId: wholeTreeParent(part, placeIds), treeKind: "machine" };
const wholeIcon = (row: WholeRow, level: PlaceTreeLevel): LucideIcon => row.treeKind === "machine" ? machineIcon(row as TreeItem) : row.treeKind === "part" ? partIcon(row as TreeItem, level) : placeTreeIcon(row as PlaceTreeItem);

export function MaintenancePage({ personId = "" }: { /** Whose list choices these are (Förrådets Förhandsvisning, PROV 2026-12-20). */ personId?: string }) {
  const search = useSearchParams();
  const itemId = search.get("item");
  const view: MaintenanceView = search.get("tab") === "store" ? "store" : "machines";
  const setQuery = useSetQuery();
  const native = useNativeMode();
  const { sort } = useListPrefs("store", "", { sorts: STORE_SORTS });
  // Anläggning and Förråd: the view one leaves stays until the other's tree and first card have come (a phone's screen changes at once).
  const onMap = search.get(IMAGE_MAP_TAB_PARAM) === IMAGE_MAP_TAB_VALUE;
  const part = search.get("part"), store = search.get("store");
  const held = useHeldView({ key: view, hold: !native, reads: view === "store"
    ? storeReads({ list: storeListAddress({ filter: allowedFilter(search.get("filter"), STORE_FILTERS) ?? "all", sort, store: store === "all" ? null : store }), store: store === "all" ? null : store, article: search.get("article"), log: false })
    : [treeRead, ...nodeReads(part ? partKey(part) : placeKey(search.get("place") ?? PLACE_ALL), onMap)] });
  if (itemId) return <MaintenanceItemEditor key={itemId} itemId={itemId} onClose={(partId) => { setQuery({ item: null, part: partId ?? search.get("part") }); }} />;
  return <PanelAreaProvider area="maintenance"><div data-testid="maintenance-page">
    {held.shown === "store" ? <StoreView leaving={held.waiting} personId={personId} /> : <MachinesView partId={part} placeParam={search.get("place")} onMap={onMap} form={machineFormOf(search.get("machine"))} leaving={held.waiting} />}
  </div></PanelAreaProvider>;
}

// ---------- Anläggning: the two trees ----------

function MachinesView({ partId, placeParam, onMap, form, leaving }: { partId: string | null; placeParam: string | null; onMap: boolean; form: MachineForm | null; /** Förråd has been chosen and is on its way: nothing is changed here meanwhile. */ leaving: boolean }) {
  const native = useNativeMode();
  const setQuery = useSetQuery();
  const { data: tree = null, error: treeError, fetching: treeFetching, reload: loadTree } = useViewRead(treeRead);
  const error = tree ? "" : treeError;
  const [open, setOpen] = useState<ReadonlySet<string> | null>(null);
  const [filterFolded, setFilterFolded] = useState<ReadonlySet<string>>(EMPTY_SET);
  const [q, setQ] = useEntryState("maintenance.q", "");
  const [filter, setFilter] = useEntryState<PartFilter>("maintenance.status", "all");
  const [editing, setEditing] = useState<{ mode: "place" | "edit-place" } | { mode: "move" } | null>(null);
  // Undermenyn (beslut 2026-12-11): the tree is the page's sub-menu (components/sub-menu.tsx), which folds to a rail and remembers it
  // on this device under the key the tree had before ("maintenance.tree"). Beside the sub-menu the page is a pane of its own;
  // narrower, the column is the first screen and the chosen node the second (a new entry, so Bakåt leads to the column).
  const paneRef = useRef<HTMLDivElement | null>(null);
  const setPane = useCallback((element: HTMLDivElement | null) => { paneRef.current = element; }, []);
  const beside = useCallback(() => !paneRef.current || getComputedStyle(paneRef.current).overflowY === "auto", []);
  // Ny maskin, Ny del and Redigera open the form's own page (a new entry, so Bakåt and Avbryt lead back here).
  const openForm = useCallback((mode: MachineForm) => setQuery({ machine: mode, tab: null }, true), [setQuery]);
  const [confirm, confirmElement] = useConfirm();
  const places = useMemo(() => tree?.places ?? [], [tree]);
  const parts = useMemo(() => tree?.parts ?? [], [tree]);
  const items = useMemo(() => parts.map(asTreeItem), [parts]);
  // Senast använda in the template picker counts the templates the company's machines already are (their Typ).
  const machineTypes = useMemo(() => parts.filter((row) => !row.parentId).map((row) => row.partType), [parts]);
  const rollups = useMemo(() => partRollups(parts), [parts]);
  // Bildkarta: the whole tree, for what each node's map may point at and the way down to it, with each machine's type (the symbol a
  // machine dragged onto the map gets) and what is wrong on it or under it (the dot on its symbol; 2026-12-07) – no extra reading.
  const mapTree: MapTree = useMemo(() => ({ places, parts: parts.map((part) => {
    const sum = rollups.get(part.id);
    return { ...part, alert: sum && (sum.reported || sum.outOfService) ? "danger" as const : sum?.serviceSoon ? "warning" as const : null };
  }) }), [places, parts, rollups]);
  const placeSums = useMemo(() => placeRollups(places, parts.filter((part) => !part.parentId).map((part) => ({ ...part, rollup: rollups.get(part.id) ?? { reported: 0, outOfService: 0, serviceSoon: 0, worst: "IN_SERVICE" as const } }))), [parts, places, rollups]);
  const rootIds = useMemo(() => rootsOf(items), [items]);
  // What the address asks for. A part just made is not in the tree until the tree has been read again: it is waited for, not passed by.
  const asked = partId && (items.some((item) => item.id === partId) || !tree || treeFetching) ? partId : null;
  const askedKey = asked ? partKey(asked) : placeKey(placeChoice(placeParam, places, undefined));
  // What is drawn (2026-12-14): the node one looks at stays, whole – its name, its buttons, its tabs – until the next one has come.
  // On a phone the tree comes back at once; only a machine's screen waits for its content.
  const held = useHeldView({ key: askedKey, group: "node", value: onMap ? "map" : "", reads: nodeReads(askedKey, onMap), hold: !native || Boolean(asked) });
  const busy = held.waiting || leaving;
  const chosen = partOfKey(held.shown);
  const chosenItem = chosen ? items.find((item) => item.id === chosen) ?? null : null;
  const chosenRoot = chosen ? items.find((item) => item.id === rootIds.get(chosen)) ?? null : null;
  const choice = chosen ? placeChoice(null, places, chosenRoot ? chosenRoot.placeId : null) : placeChoice(held.shown.slice("place:".length), places, undefined);
  const realPlace = places.find((place) => place.id === choice) ?? null;
  // Search and Driftstatus work on the whole tree: a match stays with everything above it, folded out so that it is seen.
  const listed = useMemo(() => filterPartTree(items, { filter, q }), [items, filter, q]);
  const placeItems = useMemo(() => places.map(asPlaceItem), [places]);
  const placeIds = useMemo(() => new Set(places.map((place) => place.id)), [places]);
  // The rows are the same while the tree and the filter are, so choosing in the tree builds nothing anew.
  const { placeRows, noneRows } = useMemo(() => {
    const shownPlaces = listed.filtering ? placesHolding(placeItems, listed.shown.filter((item) => !item.parentId).map((item) => item.placeId)) : placeItems;
    const shownParts = listed.shown.map((item) => wholePartRow(item, placeIds));
    const unplaced = new Set(shownParts.filter((row) => row.treeKind === "machine" && row.parentId === PLACE_NONE).map((row) => row.id));
    const inUnplaced = (row: WholeRow) => unplaced.has(rootIds.get(row.id) ?? row.id);
    return {
      placeRows: [...shownPlaces.map(wholePlaceRow), ...shownParts.filter((row) => !inUnplaced(row))] as WholeRow[],
      noneRows: (unplaced.size ? [wholePlaceRow(NO_PLACE), ...shownParts.filter(inUnplaced)] : []) as WholeRow[],
    };
  }, [listed, placeItems, placeIds, rootIds]);
  const { data: detail = null, error: detailError, reload: loadDetail } = useViewRead(chosen ? detailRead(chosen) : null);
  // The machine is gone, or no longer this person's to see: the tree is read again, so its row goes too.
  const detailGone = Boolean(chosen && !detail && detailError);
  useEffect(() => { if (detailGone) void loadTree(); }, [detailGone, loadTree]);
  // Something new begins at its top; the pane one looks in is its own to scroll, so nothing else moves.
  const shownBefore = useRef(held.shown);
  useLayoutEffect(() => {
    if (shownBefore.current === held.shown) return;
    shownBefore.current = held.shown;
    if (paneRef.current && beside()) paneRef.current.scrollTop = 0;
  }, [held.shown, beside]);
  const intent = useReadIntent((key) => nodeReads(key, onMap));
  // On the phone a part is a screen of its own (a new entry, so Bakåt leads to the tree); beside the tree it replaces the entry.
  const selectPart = useCallback((id: string) => setQuery({ part: id, place: null, tab: null }, native || !beside()), [beside, native, setQuery]);
  // Alla platser has no address of its own beside the tree; as a screen of its own (narrow, and the phone since 2026-12-21) it is
  // named, so the screen opens – a new entry, so Bakåt leads to the tree.
  const selectPlace = (id: string) => { const screen = native || !beside(); setQuery({ place: id === PLACE_ALL && !screen ? null : id, part: null, tab: null }, screen); };
  const parents = [...placeParentIds(placeRows), ...placeParentIds(noneRows)];
  // From the start the places and Utan plats are folded out, the machines folded; the chosen row is always reachable (below).
  const startOpen = [PLACE_NONE, ...placeIds];
  const baseOpen: ReadonlySet<string> = open ?? new Set(startOpen);
  const treeOpen: ReadonlySet<string> = listed.filtering ? new Set(parents.filter((id) => !filterFolded.has(id))) : baseOpen;
  const toggle = (id: string) => {
    if (listed.filtering) { setFilterFolded((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; }); return; }
    setOpen((current) => { const next = new Set(current ?? startOpen); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  };
  // A part chosen from the card, a link or the search is shown in the tree: what is above it folds out, once for each choice.
  const allRows = useMemo(() => [...places.map((place) => ({ id: place.id, parentId: place.parentId })), ...items.map((item) => ({ id: item.id, parentId: wholeTreeParent(item, placeIds) }))], [places, items, placeIds]);
  const [unfoldedFor, setUnfoldedFor] = useState<string | null>(null);
  const inTree = asked && items.some((item) => item.id === asked) ? asked : null;
  if (inTree !== unfoldedFor) {
    setUnfoldedFor(inTree);
    if (inTree) setOpen((current) => new Set([...(current ?? startOpen), ...treeAncestors(allRows, inTree)]));
  }
  const canEdit = Boolean(tree?.canEdit);
  const part = detail && detail.part.id === chosen ? detail : null;
  const pathOf = (place: string | null) => placePath(places, place);
  // Ta bort on a part (2026-12-01): parts under it make the button grey with the reason; history is said before, and the
  // question offers Avveckla (it stays with its history, as Avvecklad) instead of a red Ta bort that fails after the click.
  const partHasChildren = Boolean(part && parts.some((row) => row.parentId === part.part.id));
  const removePart = async () => {
    if (!part) return;
    const { part: row } = part;
    try {
      // The question names the pictures and documents that go with the part (0.98.0): nothing is removed without saying so first.
      const answer = await partRemovalOf(row.id);
      const step = partRemovalStep(row, answer.removal, answer.files);
      if (step.act === "blocked") { announce(step.reason, true); return; }
      if (step.act === "keep") {
        if (!(await confirm({ title: step.title, message: step.message, confirmLabel: step.confirmLabel, tone: "default" }))) return;
        await maintenancePost({ action: "update_part", id: row.id, version: row.version, part: { ...moveBody(row, { parentId: row.parentId, placeId: row.placeId }), status: "DECOMMISSIONED", isActive: false } });
        announce(`${row.name} är avvecklad.`);
        await reload();
        return;
      }
      if (!(await confirm({ title: step.title, message: step.message, confirmLabel: "Ta bort", tone: "danger" }))) return;
      await maintenancePost({ action: "delete_part", id: row.id });
      announce(`${row.name} togs bort.`);
      setQuery({ part: row.parentId });
      await loadTree();
    } catch (cause) { announce((cause as Error).message, true); }
  };
  // Ta bort on a place (2026-12-01: "kan inte ta bort"): with places or machines under it the button is grey with the reason
  // beforehand (never a dead button), instead of a question that says no and still offers Ta bort. The server keeps the same rule.
  const placeHasContent = Boolean(realPlace && (places.some((item) => item.parentId === realPlace.id) || parts.some((item) => item.placeId === realPlace.id)));
  const removePlace = async () => {
    if (!realPlace) return;
    if (!(await confirm({ title: `Ta bort ${realPlace.name}?`, message: "Platsen tas bort. Det går inte att ångra.", confirmLabel: "Ta bort", tone: "danger" }))) return;
    try {
      await maintenancePost({ action: "delete_place", id: realPlace.id });
      announce(`${realPlace.name} togs bort.`);
      setQuery({ place: realPlace.parentId, part: null });
      await loadTree();
    } catch (cause) { announce((cause as Error).message, true); }
  };
  const reload = async () => { refreshMaintenance(); await Promise.all([loadTree(), loadDetail()]); };
  // Dra och släpp (2026-11-02): the same rules and the same actions as Flytta and Redigera. Spara-regeln (2026-12-02): a drop is
  // saved at once and the toast offers Ångra, which moves it back where it lay (read anew, so a change made meanwhile is kept).
  const dragged = useRef<WholeRow | null>(null);
  const latestPlaces = useRef(places);
  useEffect(() => { latestPlaces.current = places; });
  const dropOn = (target: WholeRow) => dragged.current ? planTreeDrop({ parts, places, dragged: dragged.current, targetId: target.id }) : ({ act: "same" } as const);
  const moveTo = async (row: WholeRow, target: WholeRow) => {
    const plan = planTreeDrop({ parts, places, dragged: row, targetId: target.id });
    if (plan.act === "same") return;
    if (plan.act === "refuse") { announce(plan.reason, true); return; }
    try {
      let undo: () => Promise<void>;
      if (plan.act === "place") {
        const place = places.find((item) => item.id === row.id)!;
        await maintenancePost({ action: "update_place", id: place.id, version: place.version, place: { parentId: plan.parentId, name: place.name, level: place.level, notes: place.notes } });
        undo = async () => {
          const now = latestPlaces.current.find((item) => item.id === place.id) ?? place;
          await maintenancePost({ action: "update_place", id: now.id, version: now.version, place: { parentId: place.parentId ?? null, name: now.name, level: now.level, notes: now.notes } });
        };
      } else {
        // The tree holds no versions or notes: the part is read as Flytta has it, so a part changed meanwhile is also moved as it is now.
        const fresh = await maintenanceGet<PartDetail>(`part=detail&id=${encodeURIComponent(row.id)}`);
        await maintenancePost({ action: "update_part", id: row.id, version: fresh.part.version, part: moveBody(fresh.part, plan) });
        undo = async () => {
          const now = await maintenanceGet<PartDetail>(`part=detail&id=${encodeURIComponent(row.id)}`);
          await maintenancePost({ action: "update_part", id: row.id, version: now.part.version, part: moveBody({ ...now.part, customerId: fresh.part.customerId }, { parentId: fresh.part.parentId ?? null, placeId: fresh.part.placeId ?? null }) });
        };
      }
      announce(`${row.name} är flyttad.`, false, [{ label: "Ångra", run: () => void undo().then(async () => { announce(`${row.name} ligger där den låg.`); await reload(); }, (cause: Error) => announce(cause.message, true)) }]);
      if (target.id !== PLACE_ALL) setOpen((current) => new Set([...(current ?? startOpen), target.id]));
      await reload();
    } catch (cause) { announce((cause as Error).message, true); }
  };
  const treeDrag: PlaceTreeDrag<WholeRow> | undefined = canEdit && !native ? {
    canDrag: (row) => row.treeKind !== "none" && row.id !== PLACE_ALL,
    start: (row) => { dragged.current = row; },
    end: () => { dragged.current = null; },
    active: () => dragged.current !== null,
    verdict: (target) => { const plan = dropOn(target); return plan.act === "same" ? "same" : plan.act === "refuse" ? "refused" : "ok"; },
    drop: (target) => { const row = dragged.current; dragged.current = null; if (row) void moveTo(row, target); },
    // Bildkarta (2026-12-07): the same drag onto a map being edited – a machine or part becomes a symbol or links one, a place a Gå till.
    data: (row): Record<string, string> | null => {
      if (row.treeKind === "machine" || row.treeKind === "part") return { [MAP_NODE_MIME.part]: JSON.stringify({ kind: "part", id: row.id, name: row.name, partType: (row as TreeItem).partType ?? "" }) };
      return row.treeKind === "place" && row.id !== PLACE_ALL ? { [MAP_NODE_MIME.place]: JSON.stringify({ kind: "place", id: row.id, name: row.name, partType: "" }) } : null;
    },
  } : undefined;
  // While a chosen part is read, Redigera and Ta bort wait for it: they must never fall back to the place it stands on.
  const noEdit = canEdit ? null : "Du får inte ändra i Underhåll.";
  const partPending = chosen && !part ? "Hämtar delen…" : null;
  const newLabel = part ? `Ny ${childLevelName(part.part.depth).toLowerCase()}` : "Ny maskin";

  // Level 1 (the phone): a part is a screen of its own, pushed on top of the trees (as the customer card's place); the shell's
  // back leads to them. The screen has the part's name as its heading, no view choice and no filter row.
  const partScreen = native && Boolean(chosen);
  // So is a place (2026-12-21): the tree first, and what is said about a place – or about all of them – on the screen it opens.
  const placeScreen = native && !chosen && Boolean(placeParam);
  // The same + as every list on the phone (2026-12-24).
  useNativeTopBar(native && !partScreen && !placeScreen && !form ? { title: "Underhåll", add: canEdit ? { label: "Ny maskin", onClick: () => openForm("new"), testId: "maintenance-new-root" } : null } : null);
  const partActions = { onEdit: () => openForm("edit"), onMove: () => setEditing({ mode: "move" }), onRemove: () => void removePart(), removeRefusal: partHasChildren ? PART_CHILDREN_REFUSAL : null } as const;
  const newMachine = <Button type="button" className={NEW_BUTTON_WIDTH} data-testid="maintenance-new-root" onClick={() => openForm("new")}
    disabledReason={!tree ? "Hämtar anläggningen…" : noEdit}><Plus />Ny maskin</Button>;
  const top = partScreen ? null : <>
    <MaintenanceHeader view="machines" action={newMachine} />
    <ListFilterBar testId="maintenance-tree-filter"
      chips={{ label: "Driftstatus för maskiner och delar", chips: PART_FILTERS.map((value) => ({ value, label: PART_FILTER_LABEL[value], count: tree ? listed.counts[value] : null })), value: filter, onChange: setFilter, testId: "maintenance-status-filter" }}
      search={{ label: "Sök bland maskiner och delar", placeholder: "Sök namn, typ eller märkning", value: q, onChange: setQ, testId: "maintenance-search" }} />
  </>;
  const rootClass = native ? "space-y-2" : "space-y-5";
  // The sub-menu's tools stand still over the tree: the views, the search, the tree's two fold buttons and the status filter.
  const tools = <div className="space-y-2" data-testid="maintenance-tree-filter">
    <MaintenanceViewTabs />
    <div className="flex items-center gap-1">
      <ListSearch label="Sök bland maskiner och delar" placeholder="Sök namn, typ eller märkning" value={q} onChange={setQ} testId="maintenance-search" />
      <IconActionBar variant="row" label="Fäll trädet" testId="maintenance-tree-folds" groups={[]} end={[
        // One button that turns (2026-12-15: "gör en toggelknapp"): with a branch closed it opens them all, else it folds them all.
        parents.some((id) => !treeOpen.has(id))
          ? { key: "open-all", label: "Fäll ut alla", icon: ChevronsUpDown, iconOnly: true, disabledReason: parents.every((id) => treeOpen.has(id)) ? "Allt i trädet är redan utfällt." : null, onClick: () => { setFilterFolded(EMPTY_SET); setOpen(new Set(parents)); } }
          : { key: "fold-all", label: "Fäll ihop alla", icon: ChevronsDownUp, iconOnly: true, disabledReason: parents.some((id) => treeOpen.has(id)) ? null : "Allt i trädet är redan hopfällt.", onClick: () => { setFilterFolded(new Set(parents)); setOpen(new Set()); } },
      ]} />
    </div>
    <StatusGrid label="Driftstatus för maskiner och delar" chips={PART_FILTERS.map((value) => ({ value, label: PART_FILTER_LABEL[value], count: tree ? listed.counts[value] : null }))} value={filter} onChange={setFilter} testId="maintenance-status-filter" />
    {/* Alone on a narrow screen the column has Ny maskin too; beside the page it stands in the page's top row. */}
    <div className="split-panes-narrow"><Button type="button" className="w-full" data-testid="maintenance-new-root-first" onClick={() => openForm("new")} disabledReason={!tree ? "Hämtar anläggningen…" : noEdit}><Plus />Ny maskin</Button></div>
  </div>;
  // The page beside the sub-menu: a top row with the chosen node's name and its actions, then the node's tabs and content.
  // One column: the tree is the screen one stands on until the chosen node has come (its row says so if it takes a while).
  const addressed = Boolean(partId || placeParam);
  const [lastScreen, setLastScreen] = useState(addressed);
  if (!held.waiting && lastScreen !== addressed) setLastScreen(addressed);
  const fromColumn = !lastScreen;
  const frame = (list: React.ReactNode, rail: React.ReactNode, title: React.ReactNode, actions: React.ReactNode, pane: React.ReactNode) => <SubMenu title="Underhåll" name="trädet" label="Platser och maskiner" foldKey="maintenance.tree"
    chosen={Boolean(partId || placeParam) && !(held.waiting && fromColumn)} testId="maintenance-explorer" contentRef={setPane} tools={tools} list={list} rail={rail}
    ids={{ nav: "maintenance-sub-menu", title: "maintenance-title", top: "maintenance-sub-menu-top", fold: "side-tree-fold", unfold: "side-tree-unfold", scroll: "maintenance-tree-scroll", rail: "side-tree-rail" }}>
    <div className="split-panes-narrow mb-4"><PageBackButton href="/?view=maintenance" label="Underhåll" testId="maintenance-back" /></div>
    <PageHeader title={title} actions={actions} />
    {pane}
  </SubMenu>;
  if (error) return native ? <div className={rootClass}>{top}<p role="alert" className="notice text-destructive">{error}</p></div>
    : frame(null, null, "Underhåll", newMachine, <p role="alert" className="notice text-destructive">{error}</p>);
  if (!tree) return native ? <div className={rootClass}>{top}<PageSkeleton title={false} label="Hämtar anläggningen…" /></div>
    : frame(<RowsSkeleton rows={6} label="Hämtar anläggningen…" />, null, "Underhåll", newMachine, <PageSkeleton title={false} label="Hämtar anläggningen…" />);
  const choiceName = choice === PLACE_ALL ? "Alla platser" : choice === PLACE_NONE ? "Utan plats" : realPlace?.name ?? "";
  const askedName = asked ? items.find((item) => item.id === asked)?.name ?? "maskinen" : askedKey === placeKey(PLACE_ALL) ? "Alla platser" : askedKey === placeKey(PLACE_NONE) ? "Utan plats" : places.find((place) => placeKey(place.id) === askedKey)?.name ?? "platsen";
  const selectedLine = chosen && chosenItem
    ? [...pathOf(chosenRoot?.placeId ?? null), ...partPath(items, chosen), chosenItem.name].join(" › ")
    : realPlace ? pathOf(realPlace.id).join(" › ") : choiceName;
  const bar = <IconActionBar variant="row" label="Hantera anläggning" line={`Vald: ${selectedLine}`} testId="maintenance-actions"
    groups={[
      [
        { key: "new-place", label: "Ny plats", icon: MapPin, testId: "maintenance-new-place", disabledReason: noEdit, onClick: () => setEditing({ mode: "place" }) },
        // Ny maskin is the head's (one template for page tops, 2026-11-02); here what goes under the chosen machine or part.
        { key: "new-part", label: part ? newLabel : "Ny del", icon: Plus, testId: "maintenance-new-part", disabledReason: noEdit ?? (part ? null : "Välj en maskin eller del först."), onClick: () => openForm("child") },
      ],
      [
        { key: "move", label: "Flytta", icon: Move, testId: "maintenance-move", disabledReason: noEdit ?? (part ? null : "Välj en maskin eller del först."), onClick: () => setEditing({ mode: "move" }) },
        { key: "edit", label: "Redigera", icon: Pencil, testId: "maintenance-edit", disabledReason: noEdit ?? partPending ?? (part || realPlace ? null : "Välj en plats, maskin eller del först."), onClick: () => { if (part) openForm("edit"); else setEditing({ mode: "edit-place" }); } },
        { key: "delete", label: "Ta bort", icon: Trash2, tone: "danger", testId: "maintenance-delete", disabledReason: noEdit ?? partPending ?? (part || realPlace ? null : "Välj en plats, maskin eller del först.") ?? (!part && realPlace && placeHasContent ? "Platsen har platser eller maskiner under sig. Flytta dem först med Flytta." : null) ?? (partHasChildren ? PART_CHILDREN_REFUSAL : null), onClick: () => void (part ? removePart() : removePlace()) },
      ],
    ]}
    />;
  const rowLine = (row: WholeRow) => {
    if (row.treeKind === "machine" || row.treeKind === "part") {
      const part = row as TreeItem;
      return <StatusLine text={[part.partType, part.status !== "IN_SERVICE" ? PART_STATUS_LABELS[part.status] : ""].filter(Boolean).join(" · ")} sum={rollups.get(row.id)} />;
    }
    const sum = placeSums.get(row.id);
    return <StatusLine text={row.treeKind === "none" || row.id === PLACE_ALL ? plural(sum?.machines ?? 0, "maskin", "maskiner") : PLACE_LEVEL_LABELS[(row as PlaceTreeItem).level]} sum={sum} />;
  };
  // A row of the tree is a way out of a Bildkarta being edited: changes not saved are asked about first (Spara-regeln, byte av rad).
  const openRow = (row: WholeRow) => void confirmLeave().then((ok) => { if (!ok) return; if (row.treeKind === "machine" || row.treeKind === "part") selectPart(row.id); else selectPlace(row.id); });
  // The pressed row is marked at once, also while what it opens is on its way.
  const treeSelected = native && !asked && !placeParam ? "" : asked ?? askedKey.slice("place:".length);
  // Folded, a row is its icon; what is wrong on it or under it is a dot on the icon (red: Ur drift, yellow: Felanmäld or Service snart).
  const railMark = (row: WholeRow) => {
    const sum = row.treeKind === "machine" || row.treeKind === "part" ? rollups.get(row.id) : placeSums.get(row.id);
    return sum?.outOfService ? "danger" as const : sum?.reported || sum?.serviceSoon ? "warning" as const : null;
  };
  const treeProps = { selected: treeSelected, icon: wholeIcon, line: rowLine, onOpen: openRow, drag: treeDrag, railMark, busy: held.slow ? treeSelected : null,
    onIntent: native ? undefined : (row: WholeRow | null) => intent(!row ? null : row.treeKind === "machine" || row.treeKind === "part" ? partKey(row.id) : placeKey(row.id)) } as const;
  // The folded tree's rail (2026-12-07): the same rows as icons, so they can still be opened and dragged onto a map.
  const railTree = <>
    <PlaceTreeView<WholeRow> {...treeProps} rail places={[{ ...ALL_PLACES, treeKind: "place" }]} open={EMPTY_SET} onToggle={() => undefined} label="Alla platser" testId="maintenance-rail-all" />
    {placeRows.length ? <PlaceTreeView<WholeRow> {...treeProps} rail places={placeRows} open={treeOpen} onToggle={toggle} label="Platser, maskiner och delar" testId="maintenance-rail-places" /> : null}
    {noneRows.length ? <PlaceTreeView<WholeRow> {...treeProps} rail places={noneRows} open={treeOpen} onToggle={toggle} label="Utan plats" testId="maintenance-rail-none" /> : null}
  </>;
  const placeTree = <>
    <PlaceTreeView<WholeRow> {...treeProps} places={[{ ...ALL_PLACES, treeKind: "place" }]} open={EMPTY_SET} onToggle={() => undefined} label="Alla platser" testId="maintenance-place-all" />
    {placeRows.length ? <PlaceTreeView<WholeRow> {...treeProps} places={placeRows} open={treeOpen} onToggle={toggle} label="Platser, maskiner och delar" testId="maintenance-places" /> : null}
    {noneRows.length ? <PlaceTreeView<WholeRow> {...treeProps} places={noneRows} open={treeOpen} onToggle={toggle} label="Utan plats" testId="maintenance-place-none" /> : null}
    {listed.filtering && !listed.shown.length ? <Empty compact title="Inget matchar" description="Ändra sökningen eller filtret." />
      : !items.length && !places.length ? <Empty compact title="Inga maskiner än" description={startHint(native)} /> : null}
  </>;
  const dialog = !editing ? null
    : editing.mode === "place" || editing.mode === "edit-place" ? <PlaceDialog place={editing.mode === "edit-place" ? realPlace : null} parent={editing.mode === "place" ? realPlace : null} places={places} onClose={() => setEditing(null)}
      onSaved={async (id) => { setEditing(null); setQuery({ place: id, part: null }); await reload(); }} />
    : part ? <MovePartDialog detail={part} parts={parts} places={places} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await reload(); }} /> : null;
  const placePane = <PlacePane choice={choice} place={realPlace} sum={placeSums.get(choice)} name={choiceName} path={realPlace ? pathOf(realPlace.parentId) : []} native={native} empty={!places.length && !parts.length} mapTree={mapTree}
    machines={machinesAt(parts, places, choice)} places={places} onMap={held.value === "map"} busy={busy} />;
  const partProps = { parts, mapTree, onChanged: reload, onOpenPart: selectPart, onNewChild: () => openForm("child"), onMap: held.value === "map", busy, ...partActions };
  const partMissing = detailError ? <p role="alert" className="notice text-destructive">{detailError}</p> : <RowsSkeleton rows={4} label="Hämtar delen…" />;

  // The chosen node's name in the page's top row, a machine's main picture before it.
  const mainPicture = part?.images.find((image) => image.isMain) ?? null;
  const nodeTitle = <>
    {/* eslint-disable-next-line @next/next/no-img-element -- the company's own picture */}
    {mainPicture ? <img src={partImageUrl(mainPicture.id)} alt="" className="size-8 shrink-0 rounded-md border object-cover" data-testid="maintenance-part-thumb" /> : null}
    <span className="min-w-0 truncate" data-testid="maintenance-node-name">{chosen ? chosenItem?.name ?? part?.part.name ?? "Maskin" : choiceName}</span>
    <HeldSign slow={held.slow} what={askedName} />
  </>;
  const treeList = <div data-testid="maintenance-tree">
    {placeTree}
    {tree.truncated ? <p className="mt-2 text-xs text-muted-foreground">Bara de första 5 000 delarna visas.</p> : null}
  </div>;
  const newPlace = <Button type="button" variant="ghost" onClick={() => setEditing({ mode: "place" })} data-testid="maintenance-new-place"><MapPin />Ny plats</Button>;
  const newActions = <>
    {newPlace}
    <Button type="button" variant="ghost" onClick={() => openForm("new")} data-testid="maintenance-new-root"><Factory />Ny maskin</Button>
  </>;
  const view = native ? (placeScreen ? <div className="space-y-2" data-testid="maintenance-place-screen">
      <PageHeader title={choiceName} />
      {placePane}
      {canEdit ? <NativeActions>
        {realPlace ? <Button type="button" variant="ghost" onClick={() => setEditing({ mode: "edit-place" })} data-testid="maintenance-edit"><Pencil />Redigera {realPlace.name}</Button> : null}
        {newActions}
      </NativeActions> : null}
      {dialog}{confirmElement}
    </div> : !partScreen ? <div className={rootClass} data-testid="maintenance-explorer">
      {top}
      <ListGroup title="Platser och maskiner"><div role="listitem"><nav aria-label="Platser och maskiner" className="p-2">{placeTree}</nav></div></ListGroup>
      {canEdit ? <NativeActions>{newPlace}</NativeActions> : null}
      {dialog}{confirmElement}
    </div> : <div className="space-y-2" data-testid="maintenance-part-screen">
      <PageHeader title={part?.part.name ?? "Maskin"} />
      {part ? <PartPane key={part.part.id} detail={part} native {...partProps} /> : partMissing}
      {dialog}{confirmElement}
    </div>) : frame(treeList, <div className="w-full" data-testid="side-tree-rail-icons">{railTree}</div>, nodeTitle, <><div className="contents" inert={busy}>{bar}</div>{newMachine}</>, <>
      {part ? <PartPane key={part.part.id} detail={part} {...partProps} />
        : chosen ? partMissing
        : placePane}
      {dialog}{confirmElement}
    </>);
  if (!form) return view;
  // The form's page (2026-12-01, docs/ui-system.md Popupstorlek): Avbryt goes one step back, Spara to the machine.
  const backHref = `/?${new URLSearchParams({ view: "maintenance", ...(chosen ? { part: chosen } : placeParam ? { place: placeParam } : {}) })}`;
  const needsPart = form !== "new";
  // The place the address asks for: Ny maskin opened with a link is on it at once, not on what the page behind still shows.
  const formPlaceId = asked ? items.find((item) => item.id === rootIds.get(asked))?.placeId : askedKey.slice("place:".length);
  const formPlace = places.find((place) => place.id === formPlaceId) ?? null;
  const formTitle = form === "new" ? "Ny maskin" : !part || held.waiting ? "Hämtar delen…" : form === "child" ? `Ny ${childLevelName(part.part.depth).toLowerCase()} under ${part.part.name}` : `Redigera ${part.part.name}`;
  return <FormPage title={formTitle} back={backHref} behind={view} testId="maintenance-part-page">
    {(controls) => !canEdit ? <p role="status" className="text-sm text-muted-foreground">Du får inte ändra i Underhåll.</p>
      : needsPart && (!part || held.waiting) ? <RowsSkeleton rows={4} label="Hämtar delen…" />
      : <PartForm mode={form === "new" ? "machine" : form} detail={part} place={formPlace} owners={tree.owners} places={places} machineTypes={machineTypes} onCancel={controls.cancel}
        onSaved={async (id) => { controls.done(`/?view=maintenance&part=${encodeURIComponent(id)}`); await reload(); }} />}
  </FormPage>;
}

/** The second line of a row: a short text, and the worst status from what is under it (Felanmäld with its count). */
function StatusLine({ text, sum }: { text: string; sum?: { reported: number; outOfService: number; serviceSoon: number } }) {
  const badges = sum ? rollupBadges(sum) : [];
  if (!badges.length) return text ? <span title={text}>{text}</span> : null;
  // Avklippta texter (#49.8, 2026-12-08: "… · Ur d…" in the tree on a wide screen): what a badge already says (the machine's own Ur
  // drift or Service snart, counted in its sum) is not said again in the text; the text goes under the badges when it does not fit
  // beside them, and is whole on hover.
  const said = new Set(badges.map((badge) => badge.label.replace(/ \(\d+\)$/, "")));
  const rest = text.split(" · ").filter((part) => part && !said.has(part)).join(" · ");
  return <span className="flex max-w-full flex-wrap items-center gap-x-1 gap-y-0.5" data-testid="maintenance-rollup">
    {badges.map((badge) => <span key={badge.label} className={cn("shrink-0 rounded px-1 text-xs font-medium", indicatorBadge(badge.tone))}>{badge.label}</span>)}
    {rest ? <span className="min-w-0 max-w-full truncate" title={rest} data-menu-text="">{rest}</span> : null}
  </span>;
}

/** Ny plats and Redigera: the fixed level names, only the levels that may lie here. */
function PlaceDialog({ place, parent, places, onClose, onSaved }: { place: PlaceListItem | null; parent: PlaceListItem | null; places: PlaceListItem[]; onClose: () => void; onSaved: (id: string) => Promise<void> }) {
  const initialParent = place ? place.parentId : parent && nextPlaceLevel(parent) ? parent.id : null;
  const [draft, setDraft] = useState({ name: place?.name ?? "", parentId: initialParent ?? "", level: (place?.level ?? nextPlaceLevel(places.find((row) => row.id === initialParent) ?? null) ?? "SITE") as PlaceLevel, notes: place?.notes ?? "",
    latitude: place?.latitude ?? null, longitude: place?.longitude ?? null });
  const [busy, setBusy] = useState(false);
  // Kartnål (0.92.0): the place's own pin; without one the place above's is shown grey.
  const { positionFieldset } = usePositionFieldset({ value: draft, onChange: (next) => setDraft((current) => ({ ...current, ...next })), above: aboveOf(places, draft.parentId || null),
    name: draft.name, testIdPrefix: "maintenance-place", pinLabel: draft.name || "Platsen", mapLabel: "Karta för platsens position" });
  const chosenParent = places.find((row) => row.id === draft.parentId) ?? null;
  const levels = placeLevelsUnder(chosenParent);
  const below = place ? placeSubtree(places, place.id) : [];
  const parentChoices = places.filter((row) => !below.includes(row.id) && placeLevelsUnder(row).length);
  const problem = placeProblem(places, place?.id ?? null, { parentId: draft.parentId || null, level: draft.level });
  const save = async () => {
    setBusy(true);
    try {
      const body = { parentId: draft.parentId || null, name: draft.name, level: draft.level, notes: draft.notes, latitude: draft.latitude, longitude: draft.longitude };
      const made = place ? await maintenancePost<{ id: string }>({ action: "update_place", id: place.id, version: place.version, place: body }) : await maintenancePost<{ id: string }>({ action: "create_place", place: body });
      announce("Platsen är sparad.");
      await onSaved(made.id);
    } catch (cause) { announce((cause as Error).message, true); } finally { setBusy(false); }
  };
  return <Modal open onOpenChange={(next) => { if (!next) onClose(); }} title={place ? `Redigera ${place.name}` : "Ny plats"} size="form">
    <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void save(); }} data-testid="maintenance-place-form">
      <Field id="mpl-name" label="Namn" required value={draft.name} placeholder="Till exempel Hall 2" onChange={(name) => setDraft({ ...draft, name })} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="mpl-parent" label="Ligger under" value={draft.parentId} options={["", ...parentChoices.map((row) => row.id)]} optionLabels={Object.fromEntries([["", "Översta nivån"], ...parentChoices.map((row) => [row.id, placePath(places, row.id).join(" › ")])])}
          onChange={(parentId) => { const next = placeLevelsUnder(places.find((row) => row.id === parentId) ?? null); setDraft({ ...draft, parentId, level: next.includes(draft.level) ? draft.level : next[0] ?? draft.level }); }} />
        <Field id="mpl-level" label="Nivå" value={draft.level} options={[...levels]} optionLabels={PLACE_LEVEL_LABELS} onChange={(level) => setDraft({ ...draft, level: level as PlaceLevel })} />
      </div>
      <Field id="mpl-notes" label="Anteckningar" multiline value={draft.notes} onChange={(notes) => setDraft({ ...draft, notes })} />
      {positionFieldset}
      {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
      <DialogActions cancel={{ onClick: onClose }} primary={{ label: place ? "Spara" : "Skapa", type: "submit", busy, busyLabel: "Sparar…", disabledReason: !draft.name.trim() ? "Skriv ett namn först." : problem || null, testId: "maintenance-place-save" }} />
    </form>
  </Modal>;
}

/**
 * Ny maskin (on the chosen place), Ny komponent or Ny del (under the chosen part) and Redigera – one form, the same fields. A page of
 * its own (2026-12-01): full width, the map beside the fields from 1024 px. Pausad is gone: Status Avvecklad is the one word.
 */
function PartForm({ mode, detail, place, owners, places, machineTypes, onCancel, onSaved }: { mode: "machine" | "child" | "edit"; detail: PartDetail | null; place: PlaceListItem | null; owners: Tree["owners"]; places: PlaceListItem[]; machineTypes: readonly string[]; onCancel: () => void; onSaved: (id: string) => Promise<void> }) {
  const current = mode === "edit" ? detail?.part ?? null : null;
  const [draft, setDraft] = useState({
    name: current?.name ?? "", partType: current?.partType ?? "", marking: current?.marking ?? "", status: (current?.status ?? "IN_SERVICE") as PartStatus,
    notes: current?.notes ?? "", runHours: current?.runHours === null || current?.runHours === undefined ? "" : String(current.runHours), customerId: current?.customerId ?? "",
    placeId: current?.placeId ?? place?.id ?? "",
    latitude: current?.latitude ?? null, longitude: current?.longitude ?? null,
  });
  const [busy, setBusy] = useState(false);
  // Skapa från mall (2026-11-28, lib/maintenance/plant-templates.ts): only a new machine; the template fills Typ and the notes, the parts follow on save.
  // Ärende #13 (2026-12-03): the picker with search and trades (./plant-template-picker.tsx), the template's facts (Uppgifter) first in
  // the notes, and Ensamt objekt: only Namn and Plats until Fler uppgifter.
  const [templateKey, setTemplateKey] = useState("");
  const template = mode === "machine" ? plantTemplate(templateKey) : null;
  const [recent] = useState(() => mode === "machine" ? recentPlantTemplateKeys(readRecentTemplates(), machineTypes) : []);
  const [facts, setFacts] = useState<Record<string, string>>({});
  const [more, setMore] = useState(false);
  const short = mode === "machine" && templateKey === SINGLE_OBJECT && !more;
  const chooseTemplate = (key: string) => {
    const next = plantTemplate(key);
    const previous = plantTemplate(templateKey);
    setTemplateKey(key);
    setMore(false);
    setDraft((now) => ({ ...now,
      // What the earlier template wrote is replaced; what the person wrote stays.
      partType: !now.partType || now.partType === previous?.name ? next?.name ?? "" : now.partType,
      notes: !now.notes || (previous && now.notes === plantTemplateNotes(previous)) ? next ? plantTemplateNotes(next) : "" : now.notes }));
  };
  const machine = mode === "machine" || (mode === "edit" && !current?.parentId);
  const parentId = mode === "child" ? detail?.part.id ?? null : current?.parentId ?? null;
  const level = mode === "machine" ? "Maskin" : mode === "child" ? childLevelName(detail?.part.depth ?? 0) : partLevelName(current?.depth ?? 0);
  const save = async () => {
    const runHours = draft.runHours.trim() === "" ? null : Number(draft.runHours.replace(",", "."));
    if (runHours !== null && !(Number.isFinite(runHours) && runHours >= 0)) { announce("Drifttimmar ska vara ett tal.", true); return; }
    const notes = template ? notesWithFacts(template, facts, draft.notes) : draft.notes;
    if (notes.length > 2000) { announce("Anteckningarna blir för långa. Korta anteckningarna eller uppgifterna.", true); return; }
    setBusy(true);
    try {
      const hoursEdited = draft.runHours.trim() !== (current?.runHours === null || current?.runHours === undefined ? "" : String(current.runHours));
      const body = { parentId, placeId: machine ? draft.placeId || null : null, customerId: machine && draft.customerId ? draft.customerId : null, name: draft.name, partType: draft.partType, marking: draft.marking, status: draft.status, notes, ...(hoursEdited ? { runHours } : {}), isActive: partIsActive(draft.status),
        // Kartnål (0.92.0): only a machine; null = Samma som platsen.
        ...(machine ? { latitude: draft.latitude, longitude: draft.longitude } : {}) };
      if (current) { await maintenancePost({ action: "update_part", id: current.id, version: current.version, part: body }); announce(`${level}en är sparad.`); await onSaved(current.id); }
      else if (template) {
        const made = await maintenancePost<{ id: string }>({ action: "create_from_template", template: template.key, part: body });
        rememberRecentTemplate(template.key);
        announce(template.parts.length ? `${level}en är skapad med ${plural(template.parts.length, "del", "delar")}.` : `${level}en är skapad.`);
        await onSaved(made.id);
      }
      else { const made = await maintenancePost<{ id: string }>({ action: "create_part", part: body }); announce(`${level}en är skapad.`); await onSaved(made.id); }
    } catch (cause) { announce((cause as Error).message, true); } finally { setBusy(false); }
  };
  // Ny maskin, Ny del and Redigera in the standard form page (2026-12-07: "väldigt konstigt utseende"): the page's title and
  // Avbryt/Skapa top right (FormPage, DialogActions), and the fields in cards with the grey band – Mall, Uppgifter, Position.
  const setField = (key: keyof typeof draft) => (value: string) => setDraft((now) => ({ ...now, [key]: value }));
  return <form className="space-y-6" onSubmit={(event) => { event.preventDefault(); void save(); }} data-testid="maintenance-part-form">
    {mode === "machine" ? <FormPanel title="Mall" icon={LayoutTemplate} description="Börja från en anläggning med delar och rondpunkter, eller välj Ensamt objekt för bara namn och plats.">
      <PlantTemplatePicker value={templateKey} onChange={chooseTemplate} recent={recent} />
    </FormPanel> : null}
    <FormPanel title="Uppgifter" icon={machine ? Factory : Cog} testId="maintenance-part-fields">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="mp-name" label="Namn" required value={draft.name} placeholder={machine ? "Till exempel Press 4" : "Till exempel Hydraulpump"} onChange={setField("name")} />
        {machine ? <Field id="mp-place" label="Plats" value={draft.placeId} options={["", ...places.map((row) => row.id)]} optionLabels={Object.fromEntries([["", "Utan plats"], ...places.map((row) => [row.id, placePath(places, row.id).join(" › ")])])} onChange={setField("placeId")} /> : null}
        {/* A company without a customer register never sees the owner: its machines are its own. */}
        {machine && !short && (owners.length || draft.customerId) ? <Field id="mp-owner" label="Ägare" value={draft.customerId} options={["", ...owners.map((owner) => owner.id)]} optionLabels={Object.fromEntries([["", "Eget"], ...owners.map((owner) => [owner.id, owner.name])])}
          onChange={setField("customerId")} help="Kunden ser inte maskinen." /> : null}
        {short ? null : <>
          <Field id="mp-type" label="Typ" value={draft.partType} placeholder="Pump, Motor, Fläkt …" suggestions={["Press", "Pump", "Motor", "Fläkt", "Kompressor", "Transportband", "Växellåda", "Ventil", "Värmeväxlare", "Transformator", "Givare"]} onChange={setField("partType")} />
          <Field id="mp-marking" label="Märkning" value={draft.marking} placeholder="Till exempel P4-HP1" onChange={setField("marking")} />
          <Field id="mp-status" label="Status" value={draft.status} options={[...PART_STATUSES]} optionLabels={PART_STATUS_LABELS} onChange={(status) => setDraft({ ...draft, status: status as PartStatus })}
            help={draft.status === "DECOMMISSIONED" ? "Den ligger kvar med sin historik, och planerna skapar inga nya tillfällen." : undefined} />
          <Field id="mp-hours" label="Drifttimmar" value={draft.runHours} type="text" placeholder="Valfritt" onChange={setField("runHours")} help={detail?.part.runHoursFeed && current ? `Följer ${detail.part.runHoursFeed.signalName}. Det du skriver gäller från nu.` : undefined} />
        </>}
      </div>
      {short ? <div><Button type="button" variant="outline" size="sm" onClick={() => setMore(true)} data-testid="maintenance-more-fields"><Plus />Fler uppgifter</Button></div> : null}
      {!short && template?.facts.length ? <fieldset className="grid gap-3" data-testid="maintenance-template-facts">
        <legend className="field-label mb-1 text-xs font-medium">Från mallen</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          {template.facts.map((fact, index) => <Field key={fact} id={`mp-fact-${index}`} label={fact} value={facts[fact] ?? ""} onChange={(value) => setFacts((now) => ({ ...now, [fact]: value }))} />)}
        </div>
        <p className="text-xs leading-5 text-muted-foreground">Skrivs först i anteckningarna. Det du lämnar tomt hoppas över.</p>
      </fieldset> : null}
      {short ? null : <Field id="mp-notes" label="Anteckningar" multiline value={draft.notes} onChange={setField("notes")} />}
    </FormPanel>
    {machine ? <FormPanel title="Position" icon={MapPin} description="Var maskinen visas på kartan.">
      <MachinePositionFields value={draft} onChange={(next) => setDraft((state) => ({ ...state, ...next }))} places={places} placeId={draft.placeId || null} name={draft.name} />
    </FormPanel> : null}
    <DialogActions cancel={{ onClick: onCancel }} primary={{ label: current ? "Spara" : "Skapa", type: "submit", busy, busyLabel: "Sparar…", disabledReason: draft.name.trim() ? null : "Skriv ett namn först.", testId: "maintenance-part-save" }} />
  </form>;
}

/**
 * Flytta: a machine to another place (or Utan plats), or a part to lie under another. Choosing a place makes it a machine, so an older
 * tree where a hall or a line stood as the top can be put right by hand. Everything under it follows, and its history stays.
 */
function MovePartDialog({ detail, parts, places, onClose, onSaved }: { detail: PartDetail; parts: readonly PartListItem[]; places: PlaceListItem[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const { part } = detail;
  const start = part.parentId ? `part:${part.parentId}` : part.placeId ? `place:${part.placeId}` : PLACE_NONE;
  const [target, setTarget] = useState(start);
  const [busy, setBusy] = useState(false);
  const below = subtreeIds(parts, part.id);
  const partChoices = partOptions(parts, null, places).filter((row) => !below.includes(row.id));
  const options = [PLACE_NONE, ...places.map((row) => `place:${row.id}`), ...partChoices.map((row) => `part:${row.id}`)];
  const labels = Object.fromEntries<string>([[PLACE_NONE, "Utan plats (som maskin)"], ...places.map((row): [string, string] => [`place:${row.id}`, `Plats: ${placePath(places, row.id).join(" › ")}`]),
    ...partChoices.map((row): [string, string] => [`part:${row.id}`, `Under: ${row.label}`])]);
  const save = async () => {
    setBusy(true);
    try {
      const parentId = target.startsWith("part:") ? target.slice(5) : null;
      const placeId = target.startsWith("place:") ? target.slice(6) : null;
      await maintenancePost({ action: "update_part", id: part.id, version: part.version, part: moveBody(part, { parentId, placeId }) });
      announce(`${part.name} är flyttad.`);
      await onSaved();
    } catch (cause) { announce((cause as Error).message, true); } finally { setBusy(false); }
  };
  return <Modal open onOpenChange={(next) => { if (!next) onClose(); }} title={`Flytta ${part.name}`} size="form">
    <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void save(); }} data-testid="maintenance-move-form">
      <Field id="mm-target" label="Till" value={target} options={options} optionLabels={labels} onChange={setTarget} help="Allt under följer med. Historiken finns kvar." />
      <DialogActions cancel={{ onClick: onClose }} primary={{ label: "Flytta", type: "submit", busy, busyLabel: "Flyttar…", disabledReason: target === start ? "Välj vart den ska flyttas." : null, testId: "maintenance-move-save" }} />
    </form>
  </Modal>;
}

/** The place's card (Alla platser and Utan plats too): how many machines, what is wrong under it, and the cost summed upward. */
function PlacePane({ choice, place, sum, name, path, native, empty, mapTree, machines, places, onMap, busy }: { /** The address asks for its Bildkarta. */ onMap: boolean; /** The next node is on its way: nothing here can be pressed. */ busy: boolean; choice: string; place: PlaceListItem | null; sum?: PlaceRollup; name: string; path: string[]; native: boolean; empty: boolean; mapTree: MapTree; machines: readonly PartListItem[]; places: readonly PlaceListItem[] }) {
  const { data: cost = null, error: costError } = useViewRead(placeCostRead(choice));
  // Visa på karta in the card's head (2026-12-07: the card's buttons together, the same words as on a machine).
  const machineMap = useMachinesMap({ machines, places, label: `Maskinerna på karta: ${name}` });
  const badges = sum ? rollupBadges(sum) : [];
  const costBody = <CostBody cost={cost} error={costError} scopeText="Allt på platsen och under den." />;
  const content = empty ? <Empty compact title="Inget här än" description={startHint(native)} /> : <div className="@container space-y-[var(--section-gap)]" data-testid="maintenance-place">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {badges.map((badge) => <Badge key={badge.label} variant="outline" className={indicatorBadge(badge.tone)} data-testid="maintenance-place-status">{badge.label}</Badge>)}
      {!badges.length && sum?.machines ? <Badge variant="outline" className={indicatorBadge("success")} data-testid="maintenance-place-status">Inget fel</Badge> : null}
      {place ? <span>{PLACE_LEVEL_LABELS[place.level]}</span> : null}
      {path.length ? <span>{path.join(" › ")}</span> : null}
    </div>
    <dl className="grid grid-cols-2 gap-3 text-sm @2xl:grid-cols-4">
      <FigureBox label="Maskiner" value={String(sum?.machines ?? 0)} testId="maintenance-place-machines" />
      <FigureBox label="Felanmälda" value={String(sum?.reported ?? 0)} testId="maintenance-place-reported" />
      <FigureBox label="Ur drift" value={String(sum?.outOfService ?? 0)} />
      <FigureBox label="Kostnad" value={cost ? (cost.pricesVisible ? kronor(cost.totals.total) : hoursText(cost.totals.hours)) : "…"} hint={cost ? plural(cost.totals.orders, "arbetsorder", "arbetsordrar") : undefined} testId="maintenance-place-cost" />
    </dl>
    {choice === PLACE_NONE ? <p className="text-xs text-muted-foreground" data-testid="maintenance-none-help">Maskiner som inte står på någon plats. Välj en och flytta den med Flytta, eller ta bort den.</p> : null}
    {place?.notes ? <p className="whitespace-pre-wrap text-sm">{place.notes}</p> : null}
    {machineMap.map}
    {/* Its own key, the place's (2026-12-01: two siblings with one key left a map button behind on every choice). */}
    <PlanFollowUpCard key={`plan-${choice}`} scope="place" id={choice} />
    {native ? null : costBody}
  </div>;
  // Bildkarta (2026-12-05): Alla platser (the main map) and every place have the tab too, as a machine has; Utan plats is no
  // node of its own and keeps its card as it is. Who may change the map, the server says.
  const mapOwner = placeOwner(choice);
  const [tab, setTab] = useMapTabInAddress<PlaceTab>("Översikt", "Bildkarta", onMap);
  // The tab pressed is marked at once; what the tab before shows stays until the new one has come.
  const pressed: PlaceTab = tab === "Bildkarta" && !mapOwner ? "Översikt" : tab;
  const heldTab = useHeldView({ key: `${choice} ${pressed}`, group: choice, value: pressed, reads: placeReads(choice, mapOwner, pressed), hold: !native });
  const shown = heldTab.value as PlaceTab;
  const tabIntent = useReadIntent((key) => placeReads(choice, mapOwner, key));
  // Bildkartan is edited under the card, not in it (2026-12-11: in the page, no card in a card).
  const [mapHost, setMapHost] = useState<HTMLElement | null>(null);
  const body = shown === "Bildkarta" && mapOwner ? <ImageMapTab key={ownerKey(mapOwner)} owner={mapOwner} tree={mapTree} native={native} editorHost={native ? undefined : mapHost} /> : shown === "Kostnad" ? costBody : content;
  if (native) return <div className="space-y-2">
    <ListGroup>
      <NativePickerRow label="Visa" display={shown} testId="maintenance-place-tab-picker">
        <select aria-label="Platsens flik" value={shown} onChange={(event) => setTab(event.target.value as PlaceTab)}>{NATIVE_PLACE_TABS.filter((item) => item !== "Bildkarta" || mapOwner).map((item) => <option key={item} value={item}>{item}</option>)}</select>
      </NativePickerRow>
    </ListGroup>
    {machineMap.button && shown === "Översikt" ? <div className="px-1">{machineMap.button}</div> : null}
    <div className="native-group p-4">{body}</div>
  </div>;
  // Beside the sub-menu (beslut 2026-12-11): no card – the page's top row has the name, and the tabs come directly under it.
  return <>{mapOwner ? <>
    <PaneTabs busy={busy} className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="min-w-0 flex-1"><InPageTabs label="Platsens flikar" tabs={PLACE_TABS} current={pressed} onSelect={setTab} onIntent={tabIntent} idBase="maintenance-place" testId="maintenance-place-tabs" tabTestId={(key) => `maintenance-place-tab-${key}`} className="w-full" /></div>
      {!empty && shown === "Översikt" ? machineMap.button : null}
    </PaneTabs>
    <div className="relative min-h-80 has-[[data-map-editing]]:min-h-0" role="tabpanel" id="maintenance-place-panel" aria-labelledby={`maintenance-place-tab-${pressed}`} inert={busy || heldTab.waiting} data-testid="maintenance-place-content">{body}<HeldSign corner slow={heldTab.slow} what={pressed} /></div>
    <div ref={setMapHost} inert={busy || heldTab.waiting} className="map-editor-host mt-3 empty:hidden" data-map-editor-host data-testid="image-map-editor-host" />
  </> : <>{!empty && machineMap.button ? <div className="mb-3 flex justify-end">{machineMap.button}</div> : null}<div inert={busy}>{content}</div></>}</>;
}

// ---------- the chosen part ----------

function PartPane({ detail, parts, mapTree, native = false, onChanged, onOpenPart, onEdit, onMove, onRemove, removeRefusal, onNewChild, onMap, busy }: { /** The address asks for its Bildkarta. */ onMap: boolean; /** The next node is on its way: nothing here can be pressed. */ busy: boolean; detail: PartDetail; parts: readonly PartListItem[]; mapTree: MapTree; native?: boolean; onChanged: () => Promise<void>; onOpenPart: (id: string) => void; onEdit: () => void; onMove: () => void;
  onRemove: () => void; /** Why Ta bort cannot be done now (parts under it), said when it is chosen. */ removeRefusal: string | null; onNewChild: () => void }) {
  const [chosenTab, setTab] = useMapTabInAddress<Tab>("Översikt", "Bildkarta", onMap);
  const [bigImage, setBigImage] = useState<PartDetail["images"][number] | null>(null);
  // Bildkartan is edited under the card, not in it (2026-12-11: in the page, no card in a card).
  const [mapHost, setMapHost] = useState<HTMLElement | null>(null);
  const [confirmImage, confirmImageElement] = useConfirm();
  const { part } = detail;
  const main = detail.images.find((image) => image.isMain) ?? null;
  const rollup = useMemo(() => partRollups(parts).get(part.id), [parts, part.id]);
  // The part keeps its own status; what is reported on it or under it stands beside (Felanmäld with its count).
  const ownBadges = rollup ? rollupBadges({ reported: rollup.reported, outOfService: 0, serviceSoon: 0 }) : [];
  const levelName = partLevelName(part.depth);
  // The way down: every step opens its own card; the place is only said.
  const way = useMemo(() => {
    const byId = new Map(parts.map((row) => [row.id, row]));
    const steps: { id: string; name: string }[] = [];
    const seen = new Set<string>([part.id]);
    let current = part.parentId ? byId.get(part.parentId) : undefined;
    while (current && !seen.has(current.id)) { seen.add(current.id); steps.unshift({ id: current.id, name: current.name }); current = current.parentId ? byId.get(current.parentId) : undefined; }
    return steps;
  }, [parts, part.id, part.parentId]);
  const facts = <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground" data-testid="maintenance-part-facts">
    <Badge variant="outline" className={indicatorBadge(PART_STATUS_TONES[part.status])} data-testid="maintenance-part-status">{PART_STATUS_LABELS[part.status]}</Badge>
    {ownBadges.map((badge) => <Badge key={badge.label} variant="outline" className={indicatorBadge(badge.tone)} data-testid="maintenance-part-reported">{badge.label}</Badge>)}
    <span data-testid="maintenance-part-level">{levelName}</span>
    <span className="inline-flex flex-wrap items-center gap-x-1" data-testid="maintenance-part-way">
      <span>{part.placePath.length ? part.placePath.join(" › ") : "Utan plats"}</span>
      {way.map((step) => <span key={step.id} className="inline-flex items-center gap-x-1"><span aria-hidden="true">›</span><button type="button" className="underline-offset-2 hover:underline" onClick={() => onOpenPart(step.id)} data-testid="maintenance-part-up">{step.name}</button></span>)}
      <span aria-hidden="true">›</span><span className="font-medium text-foreground">{part.name}</span>
    </span>
    {part.marking ? <span>Märkning {part.marking}</span> : null}
    {!part.parentId && part.ownerName ? <span>Kund: {part.ownerName}</span> : null}
    <span className="inline-flex items-center gap-1" data-testid="maintenance-position-text"><MapPin className="size-3.5" aria-hidden="true" />{positionFact(part.position ?? null, Boolean(part.parentId))}</span>
  </div>;
  // The machine's own buttons (2026-12-07, "Knappar uppe till höger": the object's actions at the object): Redigera, Visa på
  // karta and Mer with Flytta and Ta bort – under the facts on a phone; never loose in a tab. On a computer Redigera, Flytta and Ta bort are the page's top row's (beslut 2026-12-11), and Visa på karta stands beside the facts.
  const machineMap = useMachineMap({ position: part.position ?? null, name: part.name });
  const actions = detail.canEdit || machineMap.button ? <div className="flex flex-wrap items-center gap-2" data-testid="maintenance-part-actions">
    {detail.canEdit ? <Button type="button" variant="outline" size="sm" onClick={onEdit} data-testid="maintenance-part-edit"><Pencil />Redigera</Button> : null}
    {machineMap.button}
    {detail.canEdit ? <EditorMoreMenu label="Mer" testId="maintenance-part-more" items={[
      { label: "Flytta", icon: Move, onSelect: onMove, testId: "maintenance-part-move" },
      { label: "Ta bort", icon: Trash2, danger: true, onSelect: () => { if (removeRefusal) announce(removeRefusal, true); else onRemove(); }, testId: "maintenance-part-delete" },
    ]} /> : null}
  </div> : null;
  const mainImage = <div className="h-40 overflow-hidden rounded-lg border bg-muted/40 sm:h-52" data-testid="maintenance-main-image">
    {main ? <button type="button" className="block size-full" onClick={() => setBigImage(main)} aria-label={`Visa ${main.name}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- the company's own picture, read through the server's access check */}
      <img src={partImageUrl(main.id)} alt={main.name} className="size-full object-cover" />
    </button> : <button type="button" className="flex size-full flex-col items-center justify-center gap-1 text-sm text-muted-foreground" onClick={() => setTab("Dokument")}>
      <ImageIcon className="size-6" aria-hidden="true" />Ingen bild – lägg till under Dokument</button>}
  </div>;
  // Read once when the machine is opened: its work orders and its rounds, so their tabs can say how many there are.
  const workOrders = useMachineWorkOrders(part.id);
  const rounds = useMachineRounds(part.id);
  const hidden = new Set<Tab>([...(workOrders.denied ? ["Arbetsordrar" as const] : []), ...(rounds.denied ? ["Ronder" as const] : [])]);
  // The counts come late; until then the tab keeps room for one (countedTabMeasure), so Bildkarta does not jump under Mer (2026-12-16).
  const counts: Partial<Record<Tab, number | null>> = { Arbetsordrar: workOrders.page ? workOrders.page.total : null, Ronder: rounds.rounds ? rounds.rounds.length : null };
  const partTabs: InPageTab<Tab>[] = TABS.filter((key) => !hidden.has(key)).map((key) => {
    const count = counts[key];
    return count === undefined ? { key, label: key, icon: TAB_ICONS[key] } : { key, label: countedTabLabel(key, count), measure: countedTabMeasure(key, count), icon: TAB_ICONS[key] };
  });
  // The tab pressed is marked at once; what the tab before shows stays until the new one has come.
  const pressed: Tab = hidden.has(chosenTab) ? "Översikt" : chosenTab;
  const machine = parts.find((row) => row.id === rootOf(parts, part.id)) ?? null;
  const customersOn = useModuleOn("customers");
  const tabReads = (key: string) => partTabReads(key, part.id, machine ? { id: machine.id, customerId: customersOn ? machine.customerId : null } : null);
  const heldTab = useHeldView({ key: `${part.id} ${pressed}`, group: part.id, value: pressed, reads: tabReads(pressed), hold: !native });
  const tab = heldTab.value as Tab;
  const tabIntent = useReadIntent(tabReads);
  const content = tab === "Översikt" ? <Overview detail={detail} checks={rounds.checks} onChanged={onChanged} />
    : tab === "Arbetsordrar" ? <MachineWorkOrders name={part.name} state={workOrders} />
    : tab === "Ronder" ? <MachineRounds name={part.name} state={rounds} />
    : tab === "Historik" ? <PartHistoryTab partId={part.id} />
    : tab === "Delar" ? <PartsTab detail={detail} parts={parts} onOpenPart={onOpenPart} onNewChild={onNewChild} />
    : tab === "Bildkarta" ? <ImageMapTab key={ownerKey({ kind: "part", id: part.id })} owner={{ kind: "part", id: part.id }} tree={mapTree} images={detail.images} native={native} editorHost={native ? undefined : mapHost} />
    : tab === "Dokument" ? <div className="space-y-6">
      <section className="space-y-3" aria-label="Bilder"><h3 className="text-sm font-semibold">Bilder</h3><Images detail={detail} onChanged={onChanged} onOpen={setBigImage} /></section>
      <section className="space-y-3" aria-label="Dokument"><h3 className="text-sm font-semibold">Dokument</h3><PartDocuments parts={parts} partId={part.id} native={native} /></section>
    </div>
    : tab === "Händelser" ? <PartMachineEvents partId={part.id} />
    : tab === "Reservdelar" ? <Spares detail={detail} onChanged={onChanged} />
    : tab === "Underhållsposter" ? <Items detail={detail} onChanged={onChanged} />
    : tab === "Underhållsplaner" ? <PartPlans partId={part.id} />
    : <CostTab partId={part.id} />;
  // Spara-regeln (2026-12-02: inget tas bort utan fråga): a removed picture cannot be brought back, so Ta bort asks first.
  const removeImage = async (image: PartDetail["images"][number]) => {
    if (!(await confirmImage({ title: "Ta bort bilden?", message: `”${image.name}” tas bort från delen. Det går inte att ångra.`, confirmLabel: "Ta bort", tone: "danger" }))) return;
    try { await maintenancePost({ action: "delete_image", id: image.id }); setBigImage(null); announce("Bilden togs bort."); await onChanged(); } catch (cause) { announce((cause as Error).message, true); }
  };
  const big = <Modal open={Boolean(bigImage)} onOpenChange={(value) => { if (!value) setBigImage(null); }} title={bigImage?.name ?? "Bild"}>
    {confirmImageElement}
    {bigImage ? <div className="space-y-3">
      {/* eslint-disable-next-line @next/next/no-img-element -- the company's own picture */}
      <img src={partImageUrl(bigImage.id)} alt={bigImage.name} className="max-h-[70dvh] w-full rounded-lg border object-contain" data-testid="maintenance-big-image" />
      {detail.canEdit ? <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabledReason={bigImage.isMain ? "Bilden är redan huvudbild." : null} onClick={async () => {
          try { await maintenancePost({ action: "main_image", id: bigImage.id }); setBigImage(null); announce("Huvudbilden är bytt."); await onChanged(); } catch (cause) { announce((cause as Error).message, true); }
        }}>Gör till huvudbild</Button>
        <Button type="button" variant="outline" className="text-destructive" onClick={() => void removeImage(bigImage)}><Trash2 />Ta bort</Button>
      </div> : null}
    </div> : null}
  </Modal>;
  if (native) return <div className="space-y-2" data-testid="maintenance-part">
    <div className="space-y-2 px-1">{facts}{actions}</div>
    {machineMap.map}
    {mainImage}
    <ListGroup>
      <NativePickerRow label="Visa" display={pressed} testId="maintenance-tab-picker">
        <select aria-label="Delens flik" value={pressed} onChange={(event) => setTab(event.target.value as Tab)}>{partTabs.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select>
      </NativePickerRow>
    </ListGroup>
    <div className="native-group min-h-80 p-4" data-testid="maintenance-part-content">{content}</div>
    {big}
  </div>;
  // Beside the sub-menu (beslut 2026-12-11): the page's top row has the name, Redigera, Flytta and Ta bort; here the tabs come first,
  // then the facts with Visa på karta, and the main picture on Översikt.
  return <><div data-testid="maintenance-part" inert={busy}>
    <PaneTabs><InPageTabs label="Delens flikar" tabs={partTabs} current={pressed} onSelect={setTab} onIntent={tabIntent} idBase="maintenance-part" testId="maintenance-tabs" tabTestId={(key) => `maintenance-tab-${key}`} className="w-full" /></PaneTabs>
    <div className="mb-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">{facts}{machineMap.button ? <div className="flex flex-wrap items-center gap-2" data-testid="maintenance-part-actions">{machineMap.button}</div> : null}</div>
    {machineMap.map ? <div className="mb-4">{machineMap.map}</div> : null}
    {tab === "Översikt" ? <div className="mb-4">{mainImage}</div> : null}
    <div className="relative min-h-80 has-[[data-map-editing]]:min-h-0" role="tabpanel" id="maintenance-part-panel" aria-labelledby={`maintenance-part-tab-${pressed}`} inert={heldTab.waiting} data-testid="maintenance-part-content">{content}<HeldSign corner slow={heldTab.slow} what={pressed} /></div>
  </div>{big}<div ref={setMapHost} inert={busy || heldTab.waiting} className="map-editor-host mt-3 empty:hidden" data-map-editor-host data-testid="image-map-editor-host" /></>;
}

/** The tab Delar: everything under the part as a tree. A row opens that part's own card; the arrow folds. */
function PartsTab({ detail, parts, onOpenPart, onNewChild }: { detail: PartDetail; parts: readonly PartListItem[]; onOpenPart: (id: string) => void; onNewChild: () => void }) {
  const { part } = detail;
  const items = useMemo(() => {
    const below = new Set(subtreeIds(parts, part.id));
    below.delete(part.id);
    return parts.filter((row) => below.has(row.id)).map(asTreeItem);
  }, [parts, part.id]);
  const rollups = useMemo(() => partRollups(parts), [parts]);
  const parents = useMemo(() => placeParentIds(items), [items]);
  const [open, setOpen] = useState<ReadonlySet<string> | null>(null);
  const shown = open ?? new Set(parents);
  const newLabel = `Ny ${childLevelName(part.depth).toLowerCase()}`;
  const add = (top: boolean) => detail.canEdit ? <Button type="button" variant={top ? "outline" : "default"} size={top ? "sm" : "default"} onClick={onNewChild} data-testid="maintenance-part-add"><Plus />{newLabel}</Button> : null;
  if (!items.length) return <div data-testid="maintenance-parts-tab"><Empty title="Inga delar än" description="Lägg till de delar du vill följa var för sig, till exempel en motor eller en pump.">{add(false)}</Empty></div>;
  return <div className="space-y-3" data-testid="maintenance-parts-tab">
    <TabTop help="Tryck på en del för att öppna den.">{add(true)}</TabTop>
    <PlaceTreeView places={items} open={shown} onToggle={(id) => setOpen((current) => { const next = new Set(current ?? parents); if (next.has(id)) next.delete(id); else next.add(id); return next; })} icon={partIcon} label={`Delar på ${part.name}`} testId="maintenance-parts"
      line={(item, depth) => <StatusLine text={[partLevelName(part.depth + 1 + depth), item.partType, item.status !== "IN_SERVICE" ? PART_STATUS_LABELS[item.status] : ""].filter(Boolean).join(" · ")} sum={rollups.get(item.id)} />}
      onOpen={(item) => onOpenPart(item.id)} />
  </div>;
}

/** Where the hours came from: the machine (with the signal, while it still feeds them) or a person. */
function hoursHint(part: PartDetail["part"]) {
  if (!part.runHoursAt) return part.runHoursFeed ? `Följer ${part.runHoursFeed.signalName}` : "Från en person eller en signal";
  if (part.runHoursOrigin !== "machine") return `Angivet ${when(part.runHoursAt)}`;
  return `Från maskinen ${when(part.runHoursAt)}${part.runHoursFeed ? ` · ${part.runHoursFeed.sourceName}, ${part.runHoursFeed.signalName}` : ""}`;
}

function Overview({ detail, checks, onChanged }: { detail: PartDetail; /** Kontroller vid användning, read with the machine's rounds. */ checks: readonly MachineCheck[] | null; onChanged: () => Promise<void> }) {
  const { part } = detail;
  const { data: cost = null } = useViewRead(costRead(part.id));
  return <div className="@container space-y-[var(--section-gap)]">
    <dl className="grid grid-cols-2 gap-3 text-sm @2xl:grid-cols-4">
      <FigureBox label="Drifttimmar" value={part.runHours === null ? "–" : `${part.runHours.toLocaleString("sv-SE")} h`} hint={hoursHint(part)} testId="maintenance-run-hours" />
      <FigureBox label="Stillestånd i år" value={cost ? formatDowntime(cost.downtime.year.minutes) || "0 min" : "…"} hint={cost?.downtime.year.ongoingStops ? `Står nu: ${formatDowntime(cost.downtime.year.ongoingMinutes)}` : "Från underhållsposterna"} testId="maintenance-downtime-year" />
      <FigureBox label="Kostnad" value={cost ? (cost.pricesVisible ? kronor(cost.totals.total) : hoursText(cost.totals.hours)) : "…"} hint={cost ? plural(cost.totals.orders, "arbetsorder", "arbetsordrar") : undefined} testId="maintenance-cost-total" />
      <FigureBox label="Signaler" value={detail.signals.length ? String(detail.signals.length) : "–"} hint={detail.signals.length ? detail.signals.map((signal) => signal.name).join(", ") : "Ingen kopplad"} />
    </dl>
    {part.runHoursHeld ? <div className="notice flex flex-wrap items-center gap-x-3 gap-y-2 text-sm" role="status" data-testid="maintenance-hours-held">
      <span className="min-w-0 flex-1 basis-56">{runHoursHeldText({ held: part.runHoursHeld.value, reason: part.runHoursHeld.reason, current: part.runHours })}{part.runHoursHeld.at ? ` ${when(part.runHoursHeld.at)}.` : ""}</span>
      {detail.canEdit ? <Button type="button" variant="outline" size="sm" data-testid="maintenance-hours-accept" onClick={async () => {
        try {
          await maintenancePost({ action: "update_part", id: part.id, version: part.version, part: { ...moveBody(part, { parentId: part.parentId, placeId: part.placeId }), runHours: part.runHoursHeld!.value } });
          announce("Drifttimmarna är ändrade.");
          await onChanged();
        } catch (cause) { announce((cause as Error).message, true); }
      }}>Använd värdet</Button> : null}
    </div> : null}
    {part.notes ? <p className="whitespace-pre-wrap text-sm">{part.notes}</p> : null}
    {/* Kontroller vid användning (release B): the machine's usage controls with what holds now and Starta kontroll. the edit and move buttons and the map pin sit in the header (maskinsidan). */}
    <MachineChecks checks={checks} />
    <PartMachineKeyFigures partId={part.id} />
  </div>;
}

function Images({ detail, onChanged, onOpen }: { detail: PartDetail; onChanged: () => Promise<void>; onOpen: (image: PartDetail["images"][number]) => void }) {
  const [busy, setBusy] = useState(false);
  const add = async (files: File[]) => {
    setBusy(true);
    try { for (const file of files) await uploadPartImage(detail.part.id, file); announce(files.length === 1 ? "Bilden lades till." : `${files.length} bilder lades till.`); await onChanged(); }
    catch (cause) { announce((cause as Error).message, true); } finally { setBusy(false); }
  };
  // Ta foto, Välj bilder and the drop are the shared picker's (the same as Avvikelser and Felanmälan); the tab's head says the rest.
  const picker = detail.canEdit ? <PhotoPicker files={[]} onChange={(files) => void add(files)} disabled={busy} label="" /> : null;
  if (!detail.images.length) return <div data-testid="maintenance-images"><Empty title="Inga bilder än" description={detail.canEdit ? "Ta ett foto eller välj bilder. Den första blir huvudbild." : "Ingen har lagt till bilder på delen."}>{picker}</Empty></div>;
  return <div className="space-y-4" data-testid="maintenance-images">
    <TabTop help="Klicka på en bild för att se den större eller göra den till huvudbild.">{picker}</TabTop>
    <ul className="flex flex-wrap gap-3">{detail.images.map((image) => <li key={image.id} className="relative">
      <button type="button" className="block" onClick={() => onOpen(image)} aria-label={`Visa ${image.name}`} data-testid="maintenance-image-thumb">
        {/* eslint-disable-next-line @next/next/no-img-element -- the company's own picture */}
        <img src={partImageUrl(image.id)} alt={image.name} className="size-20 rounded-md border object-cover" />
      </button>
      {image.isMain ? <Badge variant="outline" className={cn(indicatorBadge("info"), "absolute bottom-1 left-1 px-1 py-0 text-xs")}>Huvudbild</Badge> : null}
    </li>)}</ul>
  </div>;
}

/**
 * Dokument (2026-12-01, 2026-12-02): two lists, clearly apart, with the shared DocumentsSection (features/documents/).
 * First the machine's own documents (Dokument på maskinen, lib/documents/machine-server.ts): filed directly on the machine, also when
 * it has no customer, under Underhåll's rights. Then the documents of the machine's owner (the customer under Ägare), the same list
 * and upload as on the customer card, so such a file is stored once, at the customer. A part shows its machine's.
 */
function PartDocuments({ parts, partId, native }: { parts: readonly PartListItem[]; partId: string; native: boolean }) {
  const machine = parts.find((row) => row.id === rootOf(parts, partId)) ?? null;
  const customersOn = useModuleOn("customers");
  if (!machine) return null;
  const variant = native ? "native" : "inline";
  const customer = !machine.customerId ? <p className="text-xs text-muted-foreground" data-testid="maintenance-documents-own">Maskinen har ingen kund som ägare. Välj kunden som Ägare under Redigera för att också se kundens dokument här.</p>
    : !customersOn ? <p className="text-xs text-muted-foreground" data-testid="maintenance-documents-off">Kundens dokument finns i modulen Kunder, som inte är påslagen för företaget.</p>
    : <div data-testid="maintenance-documents">
      <DocumentsSection key={machine.customerId} customerId={machine.customerId} variant={variant} title={`Dokument hos ${machine.ownerName || "kunden"}`} description="Samma dokument som på kundkortet. En fil som laddas upp här sparas en gång, hos kunden." />
    </div>;
  return <div className="space-y-6" data-testid="maintenance-documents-tab">
    <div data-testid="maintenance-documents-machine">
      <DocumentsSection key={machine.id} machinePartId={machine.id} variant={variant} title={machine.id === partId ? "Dokument på maskinen" : `Dokument på maskinen ${machine.name}`}
        description="Manualer, ritningar och andra filer som hör till maskinen. De behöver ingen kund." empty="Inga dokument på maskinen än." />
    </div>
    {customer}
  </div>;
}

function Spares({ detail, onChanged }: { detail: PartDetail; onChanged: () => Promise<void> }) {
  const router = useRouter();
  // Företagets moduler (0.39.0): the store orders through a purchase, so Beställ follows Inköp och artiklar.
  const canOrder = useModuleOn("purchasing") && detail.canOrder;
  const [adding, setAdding] = useState(false);
  const [taking, setTaking] = useState<Spare | null>(null);
  const [ordering, setOrdering] = useState(false);
  const order = async (spare: Spare) => {
    setOrdering(true);
    try {
      const made = await maintenancePost<{ id: string; label: string }>({ action: "order", id: spare.itemId });
      announce(`Inköp ${made.label} skapades med ${spare.name}.`, false, [{ label: "Öppna", run: () => router.push(`/?view=purchase&purchaseId=${encodeURIComponent(made.id)}`) }]);
    } catch (cause) { announce((cause as Error).message, true); } finally { setOrdering(false); }
  };
  // Markera flera (2026-12-21: never a button on each row): what can be done with a spare part stands once, in the list's head.
  const [confirm, confirmElement] = useConfirm();
  const list = useListMarks({ items: detail.spares, idOf: (spare) => spare.linkId, nameOf: (spare) => spare.name, can: () => detail.canEdit || detail.canWithdraw || canOrder });
  const { marked } = list;
  const names = markedNames(marked.map((spare) => spare.name));
  // Each article gets a purchase of its own, as when it is ordered alone.
  const orderMarked = () => marked.length === 1 ? order(marked[0]!) : list.run({ confirm, noun: ["inköp", "inköp"], gender: "ett", done: ["skapat", "skapade"],
    question: { title: `Beställ ${marked.length} reservdelar?`, message: "Ett inköp skapas för varje reservdel. De ligger som utkast under Inköp tills du beställer.", list: names, confirmLabel: "Beställ" },
    work: (ids) => removeEach(ids, (id) => maintenancePost({ action: "order", id: detail.spares.find((spare) => spare.linkId === id)!.itemId })) });
  // Spara-regeln (2026-12-02: inget tas bort utan fråga): the spare part stays in the store; only the link to the part goes.
  const unlinkMarked = () => list.run({ confirm, noun: ["reservdel", "reservdelar"], after: onChanged,
    question: marked.length === 1 ? { title: `Ta bort ${marked[0]!.name} från delen?`, message: "Reservdelen finns kvar i förrådet och kan kopplas igen med Koppla reservdel.", confirmLabel: "Ta bort", tone: "danger" }
      : { title: `Ta bort ${marked.length} reservdelar från delen?`, message: "Reservdelarna finns kvar i förrådet och kan kopplas igen med Koppla reservdel.", list: names, confirmLabel: "Ta bort", tone: "danger" },
    work: (ids) => removeEach(ids, (id) => maintenancePost({ action: "unlink_spare", id })) });
  const waits = list.busy || ordering;
  const marksHead = listMarksHead({ marks: list.marks, testId: "maintenance-spares", actions: <>
    <MarkedButton icon={PackageMinus} reason={!detail.canWithdraw ? "Du får inte ändra arbetsordrar." : !detail.workOrders.length ? "Ingen öppen arbetsorder på delen." : markOne(marked.length, "en reservdel", "lägga den på en arbetsorder")} busy={waits}
      onClick={() => setTaking(marked[0]!)} testId="maintenance-spares-take-marked">Lägg på arbetsorder</MarkedButton>
    {canOrder ? <MarkedButton icon={Boxes} reason={!marked.length ? markFirst("reservdelar") : marked.every((spare) => spare.low) ? null : "Här beställs bara reservdelar med lågt saldo."} busy={waits} onClick={() => void orderMarked()} testId="maintenance-spares-order-marked">Beställ</MarkedButton> : null}
    {detail.canEdit ? <MarkedButton danger reason={marked.length ? null : markFirst("reservdelar")} busy={waits} onClick={() => void unlinkMarked()} testId="maintenance-spares-remove-marked">Ta bort</MarkedButton> : null}
  </> });
  const help = "En reservdel dras från förrådet när den läggs på en arbetsorder.";
  const add = (top: boolean) => detail.canEdit ? <Button type="button" variant={top ? "outline" : "default"} size={top ? "sm" : "default"} onClick={() => setAdding(true)} data-testid="maintenance-spare-add"><Plus />Koppla reservdel</Button> : null;
  return <div className="space-y-3">
    {confirmElement}
    {detail.spares.length ? <TabTop help={help}>{add(true)}</TabTop> : null}
    {detail.spares.length ? <div className="-mx-4 border-y text-sm">{marksHead}<ul className="divide-y" data-testid="maintenance-spares">{detail.spares.map((spare) => <li key={spare.linkId} className="flex items-center" data-marked={list.marks.selected.includes(spare.linkId) || undefined} data-testid="maintenance-spare">
      <MarkBox marks={list.marks} id={spare.linkId} name={spare.name} /><div className={cn("grid min-w-0 flex-1 gap-2 py-2 pr-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center", marksHead ? "pl-1" : "pl-4")}>
      <span className="min-w-0"><span className="font-semibold">{spare.name}</span>
        {/* Ärende #39 (2026-12-06): how many one replacement takes and how many the store has, each with its own words. */}
        <span className="block text-xs text-muted-foreground"><span data-testid="maintenance-spare-per-change">{spareQuantityTexts(spare).perChange}</span>{[spare.ownNumber ? `Nr ${spare.ownNumber}` : "", ...spare.balances.map((row) => `${row.locationName}: ${quantityText(row.quantity)}`)].filter(Boolean).map((text) => ` · ${text}`).join("")}</span>
        {spare.articleNo || spare.supplierName ? <span className="block text-xs text-muted-foreground" data-testid="maintenance-spare-order-as">Beställs som {[spare.supplierName, spare.articleNo].filter(Boolean).join(" ")}</span> : null}</span>
      <span className="flex flex-wrap items-center gap-2">
        <span className="tabular-nums" data-testid="maintenance-spare-total">{spareQuantityTexts(spare).inStore}</span>
        {spare.low ? <Badge variant="outline" className={indicatorBadge("warning")}>Lågt</Badge> : null}
      </span>
    </div></li>)}</ul></div> : <Empty title="Inga reservdelar kopplade" description={`Koppla artiklar från artikelregistret eller förrådet. ${help}`}>{add(false)}</Empty>}
    {adding ? <LinkSpareDialog partId={detail.part.id} onClose={() => setAdding(false)} onSaved={async () => { setAdding(false); await onChanged(); }} /> : null}
    {taking ? <WithdrawDialog spare={taking} workOrders={detail.workOrders} onClose={() => setTaking(null)} onDone={async () => { setTaking(null); await onChanged(); }} /> : null}
  </div>;
}

/** Koppla reservdel: an article from the register (the same search as a material row) or one of the store's own. */
function LinkSpareDialog({ partId, onClose, onSaved }: { partId: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await maintenancePost({ action: "link_spare", partId, article: picked ? { articleRef: picked.id } : { name, unit: "st" }, quantity });
      announce("Reservdelen är kopplad.");
      await onSaved();
    } catch (cause) { announce((cause as Error).message, true); } finally { setBusy(false); }
  };
  return <Modal open onOpenChange={(next) => { if (!next) onClose(); }} title="Koppla reservdel" size="form">
    <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void save(); }} data-testid="maintenance-spare-form">
      <ArticleSearchField label="Artikel" value={name} local={false} onChange={(text) => { setName(text); setPicked(null); }} onPick={(hit) => { setPicked({ id: hit.id, name: hit.name }); setName(hit.name); }} />
      <Field id="ms-qty" label="Antal per byte" value={quantity} onChange={setQuantity} />
      <p className="text-xs text-muted-foreground">{picked ? "Från artikelregistret." : name.trim() ? "Väljer du ingen träff sparas den som en egen artikel i förrådet." : "Sök i artikelregistret."}</p>
      <DialogActions cancel={{ onClick: onClose }} primary={{ label: "Koppla", type: "submit", busy, busyLabel: "Sparar…", disabledReason: name.trim() ? null : "Välj en artikel först.", testId: "maintenance-spare-save" }} />
    </form>
  </Modal>;
}

function Items({ detail, onChanged }: { detail: PartDetail; onChanged: () => Promise<void> }) {
  const setQuery = useSetQuery();
  const [creating, setCreating] = useState(false);
  const help = "En underhållspost gäller en del och ligger i en arbetsorder.";
  const add = (top: boolean) => detail.canEdit ? <Button type="button" variant={top ? "outline" : "default"} size={top ? "sm" : "default"} onClick={() => setCreating(true)} data-testid="maintenance-item-new"><Plus />Ny underhållspost</Button> : null;
  return <div className="space-y-3">
    {detail.items.length ? <><TabTop help={help}>{add(true)}</TabTop><ItemList items={detail.items} /></> : <Empty title="Inga underhållsposter än" description={help}>{add(false)}</Empty>}
    {creating ? <NewItemDialog partId={detail.part.id} partName={detail.part.name} workOrders={detail.workOrders} onClose={() => setCreating(false)}
      onCreated={async (id) => { setCreating(false); await onChanged(); setQuery({ item: id }, true); }} /> : null}
  </div>;
}

export function ItemList({ items }: { items: ItemRow[] }) {
  const native = useNativeMode();
  const setQuery = useSetQuery();
  const open = (id: string) => setQuery({ item: id }, true);
  if (native) return <ListGroup>{items.map((item) => <ListRow key={item.id} type="maintenance" icon={ClipboardList} title={`${item.partName}${item.fault ? ` · ${item.fault}` : ""}`}
    subtitle={[ITEM_STATUS_LABELS[item.status], item.workOrder?.title ?? "Utan arbetsorder", item.downtimeMinutes ? `Stillestånd ${formatDowntime(item.downtimeMinutes)}` : ""].filter(Boolean).join(" · ")}
    onClick={() => open(item.id)} testId="maintenance-item-row" />)}</ListGroup>;
  return <ul className="-mx-4 divide-y border-y text-sm" data-testid="maintenance-items">{items.map((item) => <li key={item.id}>
    <button type="button" onClick={() => open(item.id)} className="grid w-full gap-1 px-4 py-2 text-left hover:bg-muted sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" data-testid="maintenance-item-row">
      <span className="min-w-0"><span className="block truncate font-medium">{item.partName}{item.fault ? ` · ${item.fault}` : ""}</span>
        <span className="block truncate text-xs text-muted-foreground">{[item.type ? MAINTENANCE_TYPE_LABELS[item.type as MaintenanceType] : "", item.priority ? MAINTENANCE_PRIORITY_LABELS[item.priority as MaintenancePriority] : "",
          item.workOrder?.title ?? "Utan arbetsorder", ITEM_SOURCE_LABELS[item.source], item.downtimeMinutes ? `Stillestånd ${formatDowntime(item.downtimeMinutes)}` : ""].filter(Boolean).join(" · ")}</span></span>
      <span><Badge variant="outline" className={indicatorBadge(item.status === "DONE" ? "success" : item.status === "CANCELLED" ? "neutral" : item.priority === "URGENT" ? "danger" : "info")}>{ITEM_STATUS_LABELS[item.status]}</Badge></span>
    </button>
  </li>)}</ul>;
}

function CostTab({ partId }: { partId: string }) {
  const { data: cost = null, error } = useViewRead(costRead(partId));
  return <CostBody cost={cost} error={error} scopeText="Delen och allt under den." />;
}

/** Kostnaden, for a part or a place: the same boxes and the work orders it comes from. */
function CostBody({ cost, error, scopeText }: { cost: Cost | null; error: string; scopeText: string }) {
  const [query, setQuery] = useEntryState("maintenance.cost.q", "");
  if (error && !cost) return <p role="alert" className="notice text-destructive">{error}</p>;
  if (!cost) return <RowsSkeleton rows={3} label="Räknar kostnaden…" />;
  const { totals } = cost;
  const shown = cost.orders.filter((row) => listSearchMatches(query, [row.title, row.label]));
  const priceText = cost.pricesVisible ? (cost.hourlyRateMissing ? "Tiden räknas i kronor när företaget har ett timpris under Priser och offert." : "Räknas ut från arbetsordrar, uttag och inköp.") : "Belopp visas bara med rätt att se priser.";
  return <div className="@container space-y-3" data-testid="maintenance-cost">
    <TabTop help={`${scopeText} ${priceText}`} />
    <dl className="grid grid-cols-2 gap-3 text-sm @2xl:grid-cols-4">
      <div className="min-w-0 rounded-lg border bg-card p-3"><dt className="text-xs text-muted-foreground">Tid</dt><dd className="mt-1 font-semibold tabular-nums">{hoursText(totals.hours)}{cost.pricesVisible && totals.time !== null ? ` · ${kronor(totals.time)}` : ""}</dd></div>
      {cost.pricesVisible ? <>
        <div className="min-w-0 rounded-lg border bg-card p-3"><dt className="text-xs text-muted-foreground">Material och uttag</dt><dd className="mt-1 font-semibold tabular-nums">{kronor((totals.material ?? 0) + (totals.withdrawals ?? 0))}</dd></div>
        <div className="min-w-0 rounded-lg border bg-card p-3"><dt className="text-xs text-muted-foreground">Inköp</dt><dd className="mt-1 font-semibold tabular-nums">{kronor(totals.purchases)}</dd></div>
      </> : null}
      <div className="min-w-0 rounded-lg border bg-card p-3"><dt className="text-xs text-muted-foreground">Stillestånd totalt</dt><dd className="mt-1 font-semibold tabular-nums" data-testid="maintenance-downtime-all">{formatDowntime(cost.downtime.all.minutes) || "0 min"}</dd>
        <dd className="text-xs text-muted-foreground">{cost.downtime.all.stops} stopp{cost.downtime.all.ongoingStops ? ` · står nu ${formatDowntime(cost.downtime.all.ongoingMinutes)}` : ""}</dd></div>
      {cost.pricesVisible ? <div className="min-w-0 rounded-lg border bg-card p-3"><dt className="text-xs text-muted-foreground">Summa</dt><dd className="mt-1 text-lg font-semibold tabular-nums" data-testid="maintenance-cost-sum">{kronor(totals.total)}</dd></div> : null}
    </dl>
    {cost.orders.length ? <ListFilterBar testId="maintenance-cost-filter" label="Sök bland arbetsordrarna"
      search={{ label: "Sök arbetsorder", placeholder: "Sök arbetsorder eller nummer", value: query, onChange: setQuery, testId: "maintenance-cost-search" }} /> : null}
    {!cost.orders.length ? <p className="text-sm text-muted-foreground" data-testid="maintenance-cost-empty">Inga arbetsordrar än.</p>
      : !shown.length ? <p className="text-sm text-muted-foreground">Inget matchar sökningen.</p>
      : <ul className="divide-y overflow-hidden rounded-lg border bg-card text-sm" data-testid="maintenance-cost-orders" data-list-table="">{shown.map((row) => <li key={row.orderId} className="relative grid gap-1 px-4 py-2 sm:grid-cols-[minmax(0,1fr)_16rem] sm:items-center sm:gap-4 touch:min-h-11">
      <Link className="stretched-link min-w-0 truncate font-medium underline-offset-2 hover:underline" href={`/?view=workflow_task&taskType=WORK_ORDER&taskId=${encodeURIComponent(row.orderId)}`}>{row.title}</Link>
      {/* One column that starts at the same place on every row (2026-12-15: "Texten skall börja från vänster"). */}
      <span className="text-xs text-muted-foreground">{[row.label, hoursText(row.hours), cost.pricesVisible && row.material ? `Material ${kronor(row.material)}` : "", cost.pricesVisible && row.purchases ? `Inköp ${kronor(row.purchases)}` : "", row.downtimeMinutes ? `Stillestånd ${formatDowntime(row.downtimeMinutes)}` : ""].filter(Boolean).join(" · ")}</span>
    </li>)}</ul>}
    {cost.orders.length ? <ShowMore always shown={shown.length} total={cost.orders.length} hasMore={false} noun="arbetsordrar" testId="maintenance-cost-more" /> : null}
  </div>;
}
