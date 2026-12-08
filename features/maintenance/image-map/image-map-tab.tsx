"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BrickWall, DoorClosed, Fence, FilePlus2, Grid2x2, Layers, Plus, LetterText, Map as MapIcon, MousePointer2, MousePointerClick, Pencil, Printer, RotateCcw, Ruler, Save, Shapes, Slash, Sparkles, SquareDashed, Trash2, TriangleAlert, Upload, X } from "lucide-react";
import { Breadcrumbs } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EditorActions, EditorBar, EditorRibbon, EditorRibbonButton, EditorStatus, EditorUndoRedo, EDITOR_BUTTON, type EditorRibbonGroup, type EditorRibbonItem } from "@/components/editor-ribbon";
import { DISCARD_QUESTION, useConfirm } from "@/features/kfid/confirm";
import { DialogActions, Empty, Field, Modal, RowsSkeleton } from "@/features/kfid/ui";
import { useIsPhone } from "@/features/workflow/use-detail-level";
import { useLoadEffect } from "@/lib/use-load-effect";
import { saveIndicator } from "@/lib/workflow/autosave";
import { useUnsavedGuard } from "@/lib/workflow/use-unsaved-guard";
import { announce } from "@/lib/workflow/toast";
import { cn } from "@/lib/utils";
import {
  emptyMap, legacyMap, legacyStorageKey, newElement, newElementId, ownerChain, ownerKey, ownerName, roundTargets, sampleMap, sampleSiteMap, SAMPLE_ASPECT, subtreeTargets, symbolForType, targetMissing, targetOwner, targetsFor, withSheet,
  type ElementType, type ImageMap, type MapBackground, type MapElement, type MapOwner, type MapTarget, type MapTree,
} from "@/lib/maintenance/image-map";
import { calibrate, emptyPlan, FREE_SHEET, formatM, formatMm, parseLength, rectanglePlan, removeWall, sheetOf, type FloorPlan, type Point } from "@/lib/maintenance/floor-plan";
import { partImageUrl, type PartDetail } from "../maintenance-api";
import { maintenanceViewHref } from "../maintenance-header";
import { imageMapDelete, imageMapGet, imageMapSave, mapImageUrl, uploadMapImage, type ImageMapAnswer, type ImageMapView } from "./image-map-api";
import { ImageMapCanvas, useNewElementDrag, type DroppedNode, type MapTool } from "./image-map-canvas";
import { ImageMapPanel } from "./image-map-panel";
import { DxfImport } from "./dxf-import";
import { alignPoints, distributePoints, moveSelection, removeSelection, type Align } from "@/lib/maintenance/map-selection";
import { addFloor, FIRST_FLOOR, floorOfId, floorOr, floorsOf, floorView, removeFloor, renameFloor, rescaleAll, withFloorView } from "@/lib/maintenance/floors";
import { InPageTabs } from "@/features/workflow/in-page-tabs";
import { ImageMapPrint, PAPER_LABEL, type Paper } from "./image-map-print";
import { SampleDrawing } from "./sample-plan";
import { CompanySymbolsProvider, GotoIcon } from "./symbols";
import { CompanySymbolsDialog } from "./company-symbols-dialog";

/**
 * Bildkarta (2026-12-04, made real 2026-12-05, a floor plan to build since 2026-12-07): the tab Bildkarta on every node of
 * Underhåll's tree – Alla platser (the main map, Huvudkarta), a place, a machine or a part. A picture of the plant, a drawn floor plan
 * (walls, doors, gates and room names in mm with a scale; lib/maintenance/floor-plan.ts) or both, with buttons, areas, lines and
 * symbols that point at what lies under the node (its subtree) and its driftronder, and Gå till shortcuts to any node. To look: a click
 * opens the place or part – on its own Bildkarta when it has one, else on Översikt – or Förråd; a driftrond symbol shows how its latest
 * round went; zoom and pan work on every screen. Above the map the way down (Huvudkarta › Garage › Laddcentral), every step a link one
 * level up. A node without a map of its own shows the nearest map above where it is drawn, marked.
 *
 * Redigera (from 1024 px, with the right to change Underhåll – the server says) gives the shared editor bar and ribbon
 * (components/editor-ribbon.tsx) with the drawing tools and their keys, a one-line hint under it, and the canvas. Nothing is kept until
 * Spara (Spara-regeln: an editing page has Spara and asks "Kasta ändringarna?" on every way out); every step can be undone. A machine or
 * place dragged from the tree onto the map becomes a symbol or a Gå till button, onto a symbol it links it. The map is kept by the
 * server (lib/maintenance/image-map-server.ts), which checks every target again.
 *
 * The address carries the node (`&part=`, `&place=`) and the tab (`&flik=bildkarta`), and a click on the map adds an entry, so
 * the browser's Bakåt leads back to the map one came from.
 */
type Draft = { map: ImageMap | null; past: (ImageMap | null)[]; future: (ImageMap | null)[] };
/** The address param of the tab (`&flik=bildkarta`), read by the page to open a node on its Bildkarta. */
export const IMAGE_MAP_TAB_PARAM = "flik";
export const IMAGE_MAP_TAB_VALUE = "bildkarta";
/** The floor in the address (`&vaning=`), set by a Gå till to another map's floor. */
export const IMAGE_MAP_FLOOR_PARAM = "vaning";

/** The map without what only the server keeps (its version, whether its picture is gone). */
const plain = (map: ImageMapView | ImageMap): ImageMap => ({ background: map.background, aspect: map.aspect, elements: map.elements, plan: map.plan ?? null });
const sameBackground = (a: MapBackground, b: MapBackground) =>
  a.kind === b.kind && (a.kind === "sample" ? a.drawing === (b as { drawing?: string }).drawing : a.kind === "plan" ? true : a.imageId === (b as { imageId: string }).imageId);
/** The prototype's map in this browser (2026-12-04/05), as a draft to save; null when there is none or the storage cannot be read. */
function readLegacy(owner: MapOwner): ImageMap | null {
  try {
    const raw = window.localStorage.getItem(legacyStorageKey(owner));
    return raw ? legacyMap(JSON.parse(raw)) : null;
  } catch { return null; }
}
function forgetLegacy(owner: MapOwner) {
  try { window.localStorage.removeItem(legacyStorageKey(owner)); } catch { /* nothing kept */ }
}

/** The one-line hint under the ribbon: what the chosen tool does (2026-12-07). */
const TOOL_HINT: Record<MapTool, string> = {
  select: "Markera (V): klicka på en vägg, dörr, ett namn eller en symbol för att ändra den. Skift + klick eller Skift + dra markerar flera. Dra en tom yta för att panorera.",
  wall: "Vägg (W): klicka för att börja väggen, klicka igen för nästa hörn. Skriv en längd i mm och tryck Enter. Dubbelklick eller Esc avslutar.",
  door: "Dörr (D): klicka på en vägg där dörren ska sitta. Bredden ändrar du till höger.",
  gate: "Port (P): klicka på en vägg där porten ska sitta. Bredden ändrar du till höger.",
  window: "Fönster (F): klicka på en vägg där fönstret ska sitta. Bredden ändrar du till höger.",
  text: "Text (T): klicka i ett rum och skriv dess namn. Är rummet slutet visas ytan i m².",
  symbol: "Symbol (S): klicka där symbolen ska stå. Dra en maskin från trädet till symbolen för att koppla den.",
  scale: "Sätt skala: klicka på två punkter i bilden som du vet avståndet mellan, till exempel en vägg med känt mått.",
};

export function ImageMapTab({ owner, tree, images = [], native = false }: {
  owner: MapOwner;
  tree: MapTree;
  /** The node's own pictures for the background (a machine's or part's Bilder; a place has none). */
  images?: PartDetail["images"];
  native?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const phone = useIsPhone();
  const [confirm, confirmElement] = useConfirm();
  const [answer, setAnswer] = useState<ImageMapAnswer | null>(null);
  const [loadError, setLoadError] = useState("");
  const [draft, setDraft] = useState<Draft>({ map: null, past: [], future: [] });
  /** The saved map the editor started from (JSON), "null" for a new one: a draft that differs is not saved. */
  const [baseline, setBaseline] = useState("null");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState<"idle" | "saving" | "error">("idle");
  const [selected, setSelected] = useState<string | null>(null);
  /** Markera flera (2026-12-07): more than one marked at once; then `selected` is null. */
  const [multi, setMulti] = useState<string[]>([]);
  const [tool, setTool] = useState<MapTool>("select");
  /** Våningar (2026-12-07): the floor shown and edited; the others wait in their tabs. */
  const [floor, setFloor] = useState<string>(() => search.get(IMAGE_MAP_FLOOR_PARAM) ?? FIRST_FLOOR);
  const [choosingBackground, setChoosingBackground] = useState(false);
  /** Sätt skala: the two points measured (per cent) and their length on the current scale, waiting for the real distance. */
  const [measured, setMeasured] = useState<{ a: Point; b: Point; current: number } | null>(null);
  /** Skapa en egen karta was chosen while the map above is shown: the empty view, to begin this node's own. */
  const [creating, setCreating] = useState(false);
  const [legacy, setLegacy] = useState<ImageMap | null>(null);
  /** Skriv ut: the paper, and whether the print sheet is drawn now (until the print dialog closes). */
  const [paper, setPaper] = useState<Paper>("A4");
  const [printing, setPrinting] = useState(false);
  /** Egna symboler: the dialog for the company's own symbols (from the symbol chooser). */
  const [symbolsOpen, setSymbolsOpen] = useState(false);
  const stopPrinting = useCallback(() => setPrinting(false), []);
  const key = ownerKey(owner);

  const load = useCallback(async () => {
    try {
      const next = await imageMapGet(owner);
      setAnswer(next);
      setLoadError("");
      setLegacy(!next.map && next.canEdit ? readLegacy(owner) : null);
    } catch (cause) { setLoadError((cause as Error).message); }
    // The owner is the same while its key is (the page draws a new object every time).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useLoadEffect(load);

  const saved = answer?.map ?? null;
  const map = editing ? draft.map : saved;
  const mayEdit = Boolean(answer?.canEdit) && !native;
  const canEdit = mayEdit && !phone;
  const isEditing = editing && canEdit && Boolean(draft.map);
  const dirty = isEditing && JSON.stringify(draft.map) !== baseline;
  useUnsavedGuard(dirty, confirm);

  const name = ownerName(owner, tree);
  const chain = useMemo(() => ownerChain(owner, tree), [owner, tree]);
  const targets = useMemo(() => [...subtreeTargets(owner, tree), ...roundTargets(answer?.rounds ?? [])], [owner, tree, answer]);
  const everything = useMemo(() => subtreeTargets({ kind: "all" }, tree), [tree]);
  const above = !saved && !editing ? answer?.above ?? null : null;
  const aboveTargets = useMemo(() => above ? [...subtreeTargets(above.owner, tree), ...roundTargets(above.rounds)] : [], [above, tree]);
  const owners = useMemo(() => new Set(answer?.owners ?? []), [answer]);
  // A linked machine's dot (2026-12-07): what the page's tree already says is wrong on it or under it – nothing more is read.
  const alerts = useMemo(() => new Map(tree.parts.flatMap((part) => part.alert ? [[part.id, part.alert] as const] : [])), [tree]);
  const alertOf = useCallback((target: MapTarget) => target.kind === "part" ? alerts.get(target.id) ?? null : null, [alerts]);

  /** The address of a node, on its Bildkarta or (map false) its Översikt. */
  const hrefOf = (node: MapOwner, onMap = true, toFloor?: string) => {
    const params = new URLSearchParams(search.toString());
    for (const param of ["part", "place", "item", "machine", IMAGE_MAP_TAB_PARAM, IMAGE_MAP_FLOOR_PARAM]) params.delete(param);
    if (toFloor && onMap) params.set(IMAGE_MAP_FLOOR_PARAM, toFloor);
    if (node.kind === "part") params.set("part", node.id);
    if (node.kind === "place") params.set("place", node.id);
    if (onMap) params.set(IMAGE_MAP_TAB_PARAM, IMAGE_MAP_TAB_VALUE);
    return `${pathname}?${params}`;
  };
  const hasOwnMap = (node: MapOwner | null) => Boolean(node && owners.has(ownerKey(node)));
  // A click on the map is a step of its own (Bakåt leads back here): the node on its own map when it has one, else its Översikt.
  const follow = (target: MapTarget) => {
    if (target.kind === "store") { router.push(maintenanceViewHref("store", search), { scroll: false }); return; }
    const node = targetOwner(target);
    const toFloor = "floor" in target ? target.floor : undefined;
    // A Gå till to one of this map's own floors changes the tab; to another map's floor it opens that map on that floor.
    if (node && toFloor && ownerKey(node) === key) { changeFloor(toFloor); return; }
    if (node) router.push(hrefOf(node, hasOwnMap(node) || Boolean(toFloor), toFloor), { scroll: false });
  };
  const withMap = (target: MapTarget) => hasOwnMap(targetOwner(target));

  // ---------- editing: a draft with Ångra/Gör om, kept until Spara ----------
  const startEditing = (start: ImageMap, from: ImageMapView | null) => {
    setDraft({ map: start, past: [], future: [] });
    setBaseline(from ? JSON.stringify(plain(from)) : "null");
    setSaving("idle");
    setSelected(null);
    setMulti([]);
    setTool("select");
    setEditing(true);
  };
  const commit = (next: ImageMap | null, remember = true) => setDraft((current) => remember ? { map: next, past: [...current.past.slice(-99), current.map], future: [] } : { ...current, map: next });
  const undo = () => {
    const last = draft.past.at(-1);
    if (last === undefined) return;
    setDraft({ map: last, past: draft.past.slice(0, -1), future: [draft.map, ...draft.future] });
  };
  const redo = () => {
    const [first, ...rest] = draft.future;
    if (first === undefined) return;
    setDraft({ map: first, past: [...draft.past, draft.map], future: rest });
  };
  const latest = useRef({ undo, redo });
  useEffect(() => { latest.current = { undo, redo }; });
  useEffect(() => {
    if (!isEditing) return;
    const keys = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && !event.shiftKey) { event.preventDefault(); latest.current.undo(); }
      if ((event.ctrlKey || event.metaKey) && (event.key.toLowerCase() === "y" || (event.key.toLowerCase() === "z" && event.shiftKey))) { event.preventDefault(); latest.current.redo(); }
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [isEditing]);

  const save = async () => {
    if (!draft.map || saving === "saving") return;
    setSaving("saving");
    try {
      await imageMapSave(owner, saved?.version ?? null, draft.map);
      if (legacy) { forgetLegacy(owner); setLegacy(null); }
      setBaseline(JSON.stringify(draft.map));
      setSaving("idle");
      announce("Bildkartan är sparad.");
      setCreating(false);
      await load();
    } catch (cause) {
      setSaving("error");
      announce((cause as Error).message, true);
    }
  };
  /** Stäng: back to looking; a change not saved is asked about first ("Kasta ändringarna?"). */
  const close = async () => {
    if (dirty && !(await confirm(DISCARD_QUESTION))) return;
    setEditing(false);
    setSelected(null);
    setSaving("idle");
  };

  // The floor being edited as an ordinary map (lib/maintenance/floors.ts); every change goes back into the whole map.
  const floorId = map ? floorOr(map, floor) : FIRST_FLOOR;
  const fv = draft.map ? floorView(draft.map, floorOr(draft.map, floor)) : null;
  const commitView = (next: ImageMap, remember = true) => { if (draft.map) commit(withFloorView(draft.map, floorOr(draft.map, floor), next), remember); };
  const setElements = (elements: MapElement[]) => { if (fv) commitView({ ...fv, elements }); };
  const addElement = (element: MapElement) => {
    if (!fv) return;
    commitView({ ...fv, elements: [...fv.elements, element] });
    setSelected(element.id);
    setMulti([]);
  };
  const addAt = (type: ElementType, x = 50, y = 50) => addElement(newElement(type, x, y));
  const remove = (id: string) => { if (!fv) return; commitView({ ...fv, elements: fv.elements.filter((element) => element.id !== id) }); setSelected(null); };
  const updateElement = (element: MapElement) => { if (fv) commitView({ ...fv, elements: fv.elements.map((item) => item.id === element.id ? element : item) }); };
  const setPlan = (plan: FloorPlan, remember = true) => { if (fv) commitView({ ...fv, plan }, remember); };
  function changeFloor(next: string) { setFloor(next); setSelected(null); setMulti([]); }
  const newFloor = () => { if (!draft.map) return; const added = addFloor(draft.map); commit(added.map); changeFloor(added.id); };
  const removeThisFloor = async () => {
    if (!draft.map || floorId === FIRST_FLOOR) return;
    const floorName = floorsOf(draft.map).find((item) => item.id === floorId)?.name ?? "";
    if (!(await confirm({ title: `Ta bort ${floorName}?`, message: "Våningens väggar, symboler och knappar tas bort. Du kan ångra innan du sparar.", confirmLabel: "Ta bort", tone: "danger" }))) return;
    commit(removeFloor(draft.map, floorId));
    changeFloor(FIRST_FLOOR);
  };
  /** One thing chosen (or none): the marked are let go. */
  const select = (id: string | null) => { setSelected(id); setMulti([]); };
  /** Skift + klick: one more marked, or one less. */
  const toggle = (id: string) => {
    const now = multi.length ? multi : selected ? [selected] : [];
    const next = now.includes(id) ? now.filter((item) => item !== id) : [...now, id];
    if (next.length > 1) { setMulti(next); setSelected(null); } else select(next[0] ?? null);
  };
  const markBox = (ids: string[]) => { if (ids.length > 1) { setMulti(ids); setSelected(null); } else select(ids[0] ?? null); };
  const moveMarked = (dx: number, dy: number) => { if (fv) commitView(moveSelection(fv, multi, dx, dy)); };
  const removeMarked = () => { if (!fv || !multi.length) return; commitView(removeSelection(fv, multi)); select(null); };
  const alignMarked = (how: Align) => { if (fv) commitView({ ...fv, elements: alignPoints(fv.elements, multi, how) }); };
  const spreadMarked = (axis: "x" | "y") => { if (fv) commitView({ ...fv, elements: distributePoints(fv.elements, multi, axis) }); };
  // Börja om: the whole map goes – the saved one too, after the question.
  const startOver = async () => {
    if (!(await confirm({ title: "Ta bort bildkartan?", message: `Bilden, ritningen och allt på den tas bort från ${name}. Det går inte att ångra.`, confirmLabel: "Ta bort", tone: "danger" }))) return;
    if (saved) {
      try { await imageMapDelete(owner, saved.version); announce("Bildkartan är borttagen."); } catch (cause) { announce((cause as Error).message, true); return; }
    }
    setEditing(false);
    setSelected(null);
    setCreating(false);
    await load();
  };
  /**
   * Ny ritning: a picture (the drawn plan, if any, stays on top with its measures), Rita fritt (an empty sheet of 20 × 12.5 m) or a
   * Rektangulär lokal (its four outer walls at once). A drawn plan that would be replaced is asked about first.
   */
  const chooseBackground = async (background: MapBackground, drawn?: { plan: FloorPlan; aspect: number }) => {
    const current = isEditing ? draft.map : null;
    if (drawn && current?.plan?.walls.length && !(await confirm({ title: "Ersätta ritningen?", message: "Väggarna, dörrarna och namnen som är ritade nu ersätts av den nya ritningen. Symbolerna och knapparna ligger kvar.", confirmLabel: "Ersätt", tone: "danger" }))) return;
    const base = current ?? emptyMap(background);
    let next: ImageMap;
    // A drawn premises replaces this floor's drawing; the other floors keep theirs.
    if (drawn) { const at = floorOr(base, floor); next = withFloorView({ ...base, background, aspect: drawn.aspect }, at, { ...floorView(base, at), background, aspect: drawn.aspect, plan: drawn.plan }); }
    else if (background.kind === "plan") next = { ...base, background, aspect: FREE_SHEET.width / FREE_SHEET.height, plan: base.plan ? { ...base.plan, mmPerWidth: base.plan.mmPerWidth ?? FREE_SHEET.width } : emptyPlan(FREE_SHEET.width) };
    else next = { ...base, background, aspect: background.kind === "sample" ? SAMPLE_ASPECT : base.aspect,
      // A picture's own scale is set with Sätt skala; a plan drawn alone before keeps its lines on the new picture until then.
      plan: base.plan && base.background.kind === "plan" ? { ...base.plan, mmPerWidth: null } : base.plan ?? null };
    if (isEditing && draft.map) commit(next);
    else startEditing(next, saved);
    setChoosingBackground(false);
    if (drawn || background.kind === "plan") { setSelected(null); setTool(drawn ? "select" : "wall"); }
  };
  // Prova med exempel: the site plan on the main map and a place (its areas lead down to the places right under it, then the next
  // level when there are fewer than the drawing's buildings), the room plan on a machine or part (its button: the first part under
  // it, its symbols the driftronder done there). A draft like any other: nothing is kept until Spara.
  const tryExample = () => {
    const depth = (target: (typeof targets)[number]) => target.path ? target.path.split(" › ").length : 0;
    const next = targets.filter((target) => target.kind !== "round").sort((a, b) => depth(a) - depth(b) || (a.kind === b.kind ? 0 : a.kind === "place" ? -1 : 1));
    const rounds = answer?.rounds ?? [];
    startEditing(owner.kind === "part" ? sampleMap(next.find((target) => target.kind === "part" && !target.path) ?? null, rounds) : sampleSiteMap(next, rounds), saved);
  };

  /**
   * Dra från trädet (2026-12-07): a machine or part onto a symbol links the symbol to it – without searching in the tree or the
   * select ("Kopplad till …"); onto an empty spot it becomes a symbol already linked, its kind from the machine's type. A place, or a
   * machine outside this map's subtree, becomes a Gå till button.
   */
  const dropNode = (node: DroppedNode, at: { x: number; y: number }, symbolId: string | null) => {
    if (!fv) return;
    if (ownerKey(node.kind === "part" ? { kind: "part", id: node.id } : { kind: "place", id: node.id }) === key) { announce(`${node.name} har den här kartan. Dra något som ligger under.`, true); return; }
    const inside = targets.some((target) => target.kind === node.kind && target.id === node.id);
    if (node.kind === "part" && symbolId) {
      const symbol = fv.elements.find((element) => element.id === symbolId);
      if (!symbol || symbol.type !== "symbol") return;
      if (!inside) { announce(`${node.name} ligger inte under ${name}. Släpp den på en tom yta för en Gå till-knapp.`, true); return; }
      updateElement({ ...symbol, target: { kind: "part", id: node.id } });
      setSelected(symbol.id);
      announce(`Kopplad till ${node.name}.`);
      return;
    }
    if (node.kind === "part" && inside) {
      addElement({ id: newElementId(), type: "symbol", label: "", x: at.x, y: at.y, symbol: symbolForType(`${node.partType} ${node.name}`), target: { kind: "part", id: node.id } });
      announce(`${node.name} är inlagd på kartan.`);
      return;
    }
    addElement({ id: newElementId(), type: "goto", label: "", x: at.x, y: at.y, target: { kind: node.kind, id: node.id } });
    announce(`Gå till ${node.name} är inlagd på kartan.`);
  };
  /** Sätt skala, the second step: the real distance between the two points gives the picture's scale; the drawing stays on the picture. */
  const applyScale = (realMm: number) => {
    if (!draft.map || !measured) return;
    const width = calibrate(measured.a, measured.b, realMm, draft.map.aspect);
    if (!width) { announce("Punkterna ligger för nära varandra. Mät en längre sträcka.", true); return; }
    commit(rescaleAll(draft.map, width));
    setMeasured(null);
    setTool("select");
    announce(`Skalan är satt: bildens bredd är ${formatM(width)}.`);
  };

  const urlOf = (shown: ImageMap, from: ImageMapView | null) => {
    if (shown.background.kind === "sample" || shown.background.kind === "plan") return null;
    if (from?.backgroundGone && sameBackground(shown.background, from.background)) return null;
    return shown.background.kind === "image" ? partImageUrl(shown.background.imageId) : mapImageUrl(shown.background.imageId);
  };
  // What is shown: the chosen floor of the map.
  const shown = map ? floorView(map, floorId) : null;
  const floors = map ? floorsOf(map) : [];
  const chosen = shown?.elements.find((element) => element.id === selected) ?? null;
  const plan = shown?.plan ?? emptyPlan(null);
  /** Ta bort for a wall (with its doors and gates), a door, a gate or a room name. */
  const removePlanItem = (id: string) => {
    if (plan.walls.some((item) => item.id === id)) setPlan(removeWall(plan, id));
    else if (plan.openings.some((item) => item.id === id)) setPlan({ ...plan, openings: plan.openings.filter((item) => item.id !== id) });
    else if (plan.rooms.some((item) => item.id === id)) setPlan({ ...plan, rooms: plan.rooms.filter((item) => item.id !== id) });
    else return;
    setSelected(null);
  };
  const selectedPlanItem = Boolean(selected && [...plan.walls, ...plan.openings, ...plan.rooms].some((item) => item.id === selected));
  const missing = map ? map.elements.filter((element) => element.type !== "line" && targetMissing(element.target, targetsFor(element, targets, everything))).length : 0;

  // Brödsmulor (the shared Breadcrumbs): Huvudkarta › the places › the machine › the parts down to this node, each a link to its map.
  const trail = chain.length > 1 ? <Breadcrumbs className="min-w-0" trail={chain.map((step, index) => ({ label: step.name, href: index === chain.length - 1 ? null : hrefOf(step.owner) }))} /> : null;
  const backgroundDialog = <NewDrawingDialog open={choosingBackground} onClose={() => setChoosingBackground(false)} images={images}
    imagesHint={owner.kind === "part" ? "Delen har inga egna bilder än. Lägg till dem under Bilder, eller ladda upp en bild." : "Ladda upp en bild, till exempel en inskannad planritning, ett foto eller en skiss."}
    onChoose={(background, drawn) => void chooseBackground(background, drawn)} />;
  // The prototype's map in this browser: offered once as a draft, kept by Spara.
  const legacyNote = legacy && canEdit && !isEditing ? <div className="notice flex flex-wrap items-center gap-x-3 gap-y-2 text-sm" role="note" data-testid="image-map-legacy">
    <span className="min-w-0 flex-1">Den här webbläsaren har en bildkarta för {name} från förslaget. Den är inte sparad.</span>
    <Button type="button" variant="outline" size="sm" onClick={() => startEditing(legacy, null)} data-testid="image-map-legacy-use">Öppna och spara den</Button>
  </div> : null;
  // Also in the phone's app view (2026-12-08), where the map is only looked at: the one who may edit is told where to draw.
  const narrowNote = answer?.canEdit ? <p className="text-xs text-muted-foreground lg:hidden" data-testid="image-map-draw-on-computer">Rita på en dator. Här kan du titta, zooma och följa Gå till.</p> : null;

  if (loadError && !answer) return <div className="notice flex flex-wrap items-center gap-3 text-sm" role="alert" data-testid="image-map">
    <span className="min-w-0 flex-1">{loadError}</span><Button type="button" variant="outline" size="sm" onClick={() => void load()}>Försök igen</Button>
  </div>;
  if (!answer) return <div data-testid="image-map"><RowsSkeleton rows={3} label="Hämtar bildkartan…" /></div>;

  const aboveLabel = above?.owner.kind === "all" ? "huvudkartan" : `kartan för ${above?.name ?? ""}`;
  if (!map && above && !creating) return <CompanySymbolsProvider symbols={answer.symbols ?? []}><div className="space-y-3" data-testid="image-map">
    {trail}{legacyNote}
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className="min-w-0 flex-1 text-xs text-muted-foreground" data-testid="image-map-above">
        Visar {aboveLabel}{above.via ? `, där ${above.via} är markerad. ${name} ligger under ${above.via}` : ""}.
        {canEdit ? <> <button type="button" className="font-medium text-primary underline-offset-2 hover:underline max-lg:hidden" onClick={() => setCreating(true)} data-testid="image-map-create-own">Skapa en egen karta för {name}</button>.</> : null}
      </p>
      <Button type="button" variant="outline" size="sm" onClick={() => router.push(hrefOf(above.owner), { scroll: false })} data-testid="image-map-open-above"><MapIcon />Öppna {aboveLabel}</Button>
    </div>
    <ImageMapCanvas map={floorView(above.map, floorOfId(above.map, above.elementId))} backgroundUrl={urlOf(above.map, above.map)} targets={aboveTargets} everything={everything} rounds={above.rounds} editing={false} selected={null} highlight={above.elementId} withMap={withMap} alertOf={alertOf}
      onSelect={() => undefined} onElements={() => undefined} onRemove={() => undefined} onAddAt={() => undefined} onFollow={follow} onAspect={() => undefined} />
  </div></CompanySymbolsProvider>;

  if (!map) return <div className="space-y-4" data-testid="image-map">
    {trail}{legacyNote}
    <Empty title={owner.kind === "all" ? "Ingen huvudkarta än" : `Ingen bildkarta för ${name} än`} description={owner.kind === "part"
      ? "En ritning av lokalen med maskinerna där de står, som leder vidare till dem."
      : "En ritning eller översiktsbild med knappar till platserna och maskinerna under."}>
      {mayEdit ? <div className="grid justify-items-center gap-3">
        {/* Three steps, no long text (2026-12-07). */}
        <ol className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm text-muted-foreground max-lg:hidden" data-testid="image-map-steps">
          {["Rita väggarna", "Lägg in dörrar och portar", "Dra in maskiner från trädet"].map((step, index) => <li key={step} className="flex items-center gap-1.5">
            <span className="inline-flex size-5 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground">{index + 1}</span>{step}</li>)}
        </ol>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" className="max-lg:hidden" onClick={() => setChoosingBackground(true)} data-testid="image-map-create"><FilePlus2 />Ny ritning</Button>
          <Button type="button" variant="outline" className="max-lg:hidden" onClick={tryExample} data-testid="image-map-sample"><Sparkles />Prova med exempel</Button>
          {creating ? <Button type="button" variant="ghost" onClick={() => setCreating(false)}>Avbryt</Button> : null}
        </div>
        {narrowNote}
      </div> : null}
    </Empty>
    {backgroundDialog}
  </div>;

  const backgroundUrl = urlOf(map, saved);
  // Skriv ut (2026-12-07): the map on A4 or A3 in landscape, through the print dialog (which also saves a PDF).
  const floorName = floors.find((item) => item.id === floorId)?.name ?? "";
  const printSheet = printing ? <ImageMapPrint map={shown!} backgroundUrl={backgroundUrl} title={floors.length > 1 ? `${name}, ${floorName}` : name} subtitle={["Bildkarta", ...chain.slice(0, -1).map((step) => step.name)].join(" · ")}
    targets={targets} everything={everything} rounds={answer.rounds} paper={paper} onDone={stopPrinting} /> : null;
  // Våningar: a tab per floor when the map has more than one, and Ny våning while editing.
  const floorRow = floors.length > 1 || isEditing ? <div className="flex flex-wrap items-start gap-2" data-testid="image-map-floor-row">
    <div className="min-w-0 flex-1"><InPageTabs label="Våningar" tabs={floors.map((item) => ({ key: item.id, label: item.name, icon: Layers }))} current={floorId} onSelect={changeFloor} testId="image-map-floors" tabTestId={(id) => `image-map-floor-${id}`} /></div>
    {isEditing ? <Button type="button" variant="outline" size="sm" onClick={newFloor} disabled={floors.length >= 20} data-testid="image-map-floor-add"><Plus />Ny våning</Button> : null}
  </div> : null;
  if (!isEditing) return <CompanySymbolsProvider symbols={answer.symbols ?? []}><div className="space-y-3" data-testid="image-map">
    {trail}
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className="min-w-0 flex-1 text-xs text-muted-foreground">Klicka på en knapp eller symbol för att öppna det den pekar på. Ett litet kartmärke betyder att det finns en karta under.</p>
      {missing ? <span className="inline-flex items-center gap-1 text-xs text-danger" role="status"><TriangleAlert className="size-3.5" aria-hidden="true" />{missing} mål finns inte längre här</span> : null}
      <select aria-label="Papper" className="form-select h-8 w-auto py-0 text-sm max-lg:hidden" value={paper} onChange={(event) => setPaper(event.target.value as Paper)} data-testid="image-map-paper">
        {(Object.keys(PAPER_LABEL) as Paper[]).map((size) => <option key={size} value={size}>{PAPER_LABEL[size]}</option>)}
      </select>
      <Button type="button" variant="outline" size="sm" className="max-lg:hidden" onClick={() => setPrinting(true)} data-testid="image-map-print-button"><Printer />Skriv ut</Button>
      {canEdit && saved ? <Button type="button" variant="outline" size="sm" className="max-lg:hidden" onClick={() => startEditing(plain(saved), saved)} data-testid="image-map-edit"><Pencil />Redigera</Button> : null}
    </div>
    {narrowNote}
    {printSheet}
    {floorRow}
    <ImageMapCanvas key={floorId} map={shown!} backgroundUrl={backgroundUrl} targets={targets} everything={everything} rounds={answer.rounds} editing={false} selected={null} withMap={withMap} alertOf={alertOf} onSelect={() => undefined} onElements={() => undefined} onRemove={() => undefined}
      onAddAt={() => undefined} onFollow={follow} onAspect={() => undefined} />
  </div></CompanySymbolsProvider>;

  const drawnAlone = map.background.kind === "plan";
  const toolItem = (value: MapTool, label: string, icon: EditorRibbonItem["icon"], letter: string, hint: string): EditorRibbonItem =>
    ({ key: `tool-${value}`, label, icon, pressed: tool === value, hint: `${label} (${letter}): ${hint}`, ariaLabel: `${label}, tangent ${letter}`, onSelect: () => setTool(value) });
  const add = (type: ElementType, label: string, icon: EditorRibbonItem["icon"], hint: string): EditorRibbonItem => ({ key: type, label, icon, hint: `${hint} Klicka eller dra till bilden.`, ariaLabel: `Lägg till ${label}`, onSelect: () => addAt(type) });
  const groups: EditorRibbonGroup[] = [
    { label: "Rita", items: [
      toolItem("select", "Markera", MousePointer2, "V", "välj och flytta det som är ritat."),
      toolItem("wall", "Vägg", BrickWall, "W", "rita väggar hörn för hörn."),
      toolItem("door", "Dörr", DoorClosed, "D", "sätt en dörr i en vägg."),
      toolItem("gate", "Port", Fence, "P", "sätt en port i en vägg."),
      toolItem("window", "Fönster", Grid2x2, "F", "sätt ett fönster i en vägg."),
      toolItem("text", "Text", LetterText, "T", "ett rumsnamn; ett slutet rum visar sin yta."),
      toolItem("symbol", "Symbol", Shapes, "S", "en givare, pump, elcentral eller annat där den sitter."),
    ] },
    { label: "Lägg till", items: [
      add("button", "Knapp", MousePointerClick, `En genväg till något under ${name}.`),
      add("area", "Ruta", SquareDashed, "Ett område, till exempel ett rum, en byggnad eller förrådet."),
      add("line", "Linje", Slash, "Ett rör, en kabel eller annat som går mellan två punkter."),
      add("goto", "Gå till", GotoIcon, "En genväg till vilken plats, maskin eller del som helst i trädet."),
    ] },
    { label: "Ritning", items: [
      { key: "background", label: "Ny ritning", icon: FilePlus2, hint: "Rektangulär lokal, rita fritt, en DXF från ett CAD-program eller en bild (en inskannad ritning, ett foto).", onSelect: () => setChoosingBackground(true) },
      { key: "print", label: "Skriv ut", icon: Printer, hint: `Skriv ut ritningen på ${PAPER_LABEL[paper]} eller spara den som PDF.`, onSelect: () => setPrinting(true) },
      { key: "scale", label: "Sätt skala", icon: Ruler, pressed: tool === "scale", hint: drawnAlone ? "En ritad planritning har redan rätt skala." : "Klicka på två punkter i bilden och skriv det verkliga avståndet.", disabled: drawnAlone, onSelect: () => setTool("scale") },
    ] },
    { label: "Markerat", items: [{ key: "remove", label: "Ta bort", icon: Trash2, tone: "danger", hint: "Ta bort det markerade (Delete).", disabled: !chosen && !selectedPlanItem && !multi.length, onSelect: () => {
      if (multi.length) removeMarked(); else if (chosen) remove(chosen.id); else if (selected) removePlanItem(selected);
    } }] },
    { label: "Karta", items: [{ key: "start-over", label: "Börja om", icon: RotateCcw, tone: "danger", hint: "Ta bort hela bildkartan.", onSelect: () => void startOver() }] },
  ];
  const status = saveIndicator({ state: saving === "saving" ? "saving" : saving === "error" ? "error" : "idle", dirty, autosave: false, savedAt: "" });
  const hint = <p className="border-t px-3 py-1.5 text-xs text-muted-foreground max-md:hidden" role="status" data-testid="image-map-tool-hint">{TOOL_HINT[tool]}</p>;
  const bar = <EditorBar testId="image-map-editor-bar" ribbon={<EditorRibbon label="Bildkartans verktyg" groups={groups} testId="image-map-ribbon" Item={RibbonItem} />} footer={hint}>
    <EditorUndoRedo canUndo={draft.past.length > 0} canRedo={draft.future.length > 0} onUndo={undo} onRedo={redo} />
    <EditorStatus tone={status.state === "error" ? "error" : dirty ? "unsaved" : "saved"} testId="image-map-save-state">{status.label}</EditorStatus>
    <EditorActions>
      <Button type="button" variant="ghost" className={EDITOR_BUTTON} onClick={() => void close()} disabled={saving === "saving"} data-testid="image-map-close"><X aria-hidden="true" />Stäng</Button>
      <Button type="button" className={cn(EDITOR_BUTTON, "min-w-24")} onClick={() => void save()} disabled={!dirty || saving === "saving"} data-testid="image-map-save"><Save aria-hidden="true" />Spara</Button>
    </EditorActions>
  </EditorBar>;

  return <CompanySymbolsProvider symbols={answer.symbols ?? []}><div className="space-y-3" data-testid="image-map">
    {confirmElement}
    {floorRow}
    <ImageMapCanvas key={floorId} map={shown!} backgroundUrl={backgroundUrl} targets={targets} everything={everything} rounds={answer.rounds} editing selected={selected} withMap={withMap} alertOf={alertOf} onSelect={select} onElements={setElements} onRemove={remove}
      multi={multi} onToggle={toggle} onBox={markBox} onMoveSelection={moveMarked} onRemoveSelection={removeMarked}
      onAddAt={addAt} onFollow={follow} onAspect={(aspect) => { if (draft.map) commit({ ...draft.map, aspect }, false); }} toolbar={bar}
      tool={tool} onTool={setTool} onPlan={setPlan} onNodeDrop={dropNode} onMeasured={(a, b, current) => setMeasured({ a, b, current })}
      beside={<ImageMapPanel element={chosen} elements={shown!.elements} targets={targets} everything={everything} ownerName={name} onChange={updateElement} onRemove={remove} onClose={() => select(null)}
        multi={multi} onAlign={alignMarked} onSpread={spreadMarked} onRemoveMarked={removeMarked}
        floors={floors} floorId={floorId} ownTarget={owner.kind === "all" ? { kind: "all" } : { kind: owner.kind, id: owner.id }}
        onManageSymbols={() => setSymbolsOpen(true)}
        onFloorName={(text) => { if (draft.map) commit(renameFloor(draft.map, floorId, text)); }} onRemoveFloor={floorId === FIRST_FLOOR ? undefined : () => void removeThisFloor()}
        plan={plan} selected={selected} onPlan={setPlan} background={map.background} sheet={sheetOf(plan, map.aspect)}
        onSheet={(width, height) => { if (draft.map) commit(withSheet(draft.map, width, height)); }} onScaleTool={() => setTool("scale")} />} />
    {backgroundDialog}
    {printSheet}
    <CompanySymbolsDialog open={symbolsOpen} onClose={() => setSymbolsOpen(false)} symbols={answer.symbols ?? []} version={answer.symbolsVersion ?? 0} canEdit={canEdit} onSaved={load} />
    <ScaleDialog measured={measured} onCancel={() => { setMeasured(null); setTool("select"); }} onApply={applyScale} />
  </div></CompanySymbolsProvider>;
}

const DRAGGABLE: readonly string[] = ["button", "area", "line", "symbol", "goto"];
/** A ribbon item: click to add in the middle, or – for the element types – drag it onto the picture (as the board's card types). */
function RibbonItem({ item, testId }: { item: EditorRibbonItem; testId: string }) {
  return DRAGGABLE.includes(item.key) ? <DraggableRibbonItem item={item} />
    : <EditorRibbonButton icon={item.icon} label={item.label} tone={item.tone} pressed={item.pressed} disabled={item.disabled} title={item.hint ?? item.label} aria-label={item.ariaLabel} onClick={item.onSelect} data-testid={testId} data-ribbon-item={item.key} />;
}
function DraggableRibbonItem({ item }: { item: EditorRibbonItem }) {
  const { setNodeRef, attributes, listeners, isDragging } = useNewElementDrag(item.key as ElementType, item.disabled);
  return <EditorRibbonButton ref={setNodeRef} {...attributes} {...listeners} icon={item.icon} label={item.label} title={item.hint} aria-label={item.ariaLabel} onClick={item.onSelect} disabled={item.disabled}
    className={cn("touch-none", isDragging && "opacity-40")} data-testid={`image-map-add-${item.key}`} data-ribbon-item={item.key} />;
}

/**
 * Sätt skala, the second step: the real distance between the two points, in m or mm. Shows what the points measure on the scale
 * the picture has now, so a scale set before can be checked and changed.
 */
function ScaleDialog({ measured, onCancel, onApply }: { measured: { current: number } | null; onCancel: () => void; onApply: (mm: number) => void }) {
  const [text, setText] = useState("");
  const [unit, setUnit] = useState<"m" | "mm">("m");
  const value = parseLength(text, unit);
  const cancel = () => { setText(""); onCancel(); };
  return <Modal open={Boolean(measured)} onOpenChange={(open) => { if (!open) cancel(); }} title="Sätt skala" size="compact">
    <form className="grid gap-4" noValidate onSubmit={(event) => { event.preventDefault(); if (value) { onApply(value); setText(""); } }} data-testid="image-map-scale-dialog">
      <p className="text-sm text-muted-foreground">Hur långt är det i verkligheten mellan de två punkterna?{measured ? ` På nuvarande skala är det ${formatMm(measured.current)}.` : ""}</p>
      <div className="grid grid-cols-[minmax(0,1fr)_6rem] items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="image-map-scale-length" className="field-label text-xs font-medium">Verklig längd</Label>
          <Input id="image-map-scale-length" inputMode="decimal" autoFocus value={text} onChange={(event) => setText(event.target.value)} placeholder={unit === "m" ? "Till exempel 12,5" : "Till exempel 12500"} data-testid="image-map-scale-length" />
        </div>
        <Field id="image-map-scale-unit" label="Enhet" value={unit} options={["m", "mm"]} onChange={(next) => setUnit(next as "m" | "mm")} />
      </div>
      <DialogActions cancel={{ onClick: cancel }} primary={{ label: "Sätt skala", type: "submit", disabledReason: value ? null : "Skriv längden först.", testId: "image-map-scale-apply" }} />
    </form>
  </Modal>;
}

/**
 * Ny ritning (2026-12-07: "en planritning måste man kunna bygga"): draw the premises – Rektangulär lokal (width × length in m
 * or mm: its four outer walls at once, a 4 × 5 m room as easily as a 120 × 60 m hall) or Rita fritt – import a DXF from a CAD program
 * (./dxf-import.tsx, read in the browser) – or use a picture: one uploaded
 * from the computer (at once, as a part's pictures are: at most 10 MB, JPG, PNG or WebP; Sätt skala gives it its measures), one of the
 * node's own pictures, or an example drawing (Rumsritning, Objektsritning).
 */
function NewDrawingDialog({ open, onClose, images, imagesHint, onChoose }: {
  open: boolean; onClose: () => void; images: PartDetail["images"]; imagesHint: string; onChoose: (background: MapBackground, drawn?: { plan: FloorPlan; aspect: number }) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [size, setSize] = useState({ width: "", length: "", unit: "m" as "m" | "mm" });
  const width = parseLength(size.width, size.unit);
  const length = parseLength(size.length, size.unit);
  const sizeProblem = !width || !length ? "Skriv bredd och längd först." : width > 2_000_000 || length > 2_000_000 ? "Högst 2 000 m åt varje håll." : width < 500 || length < 500 ? "Minst 0,5 m åt varje håll." : null;
  const tile = "flex flex-col items-center gap-1.5 rounded-lg border p-1.5 text-xs outline-none hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring";
  const upload = async (file: File) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { announce("Välj en bild (JPG, PNG eller WebP).", true); return; }
    setUploading(true);
    try {
      const image = await uploadMapImage(file);
      onChoose({ kind: "upload", imageId: image.id, name: image.name });
    } catch (cause) { announce((cause as Error).message, true); }
    finally { setUploading(false); }
  };
  return <Modal open={open} onOpenChange={(value) => { if (!value) onClose(); }} title="Ny ritning" size="compact">
    <div className="space-y-5" data-testid="image-map-background">
      <form className="grid gap-3" noValidate onSubmit={(event) => {
        event.preventDefault();
        if (sizeProblem || !width || !length) return;
        onChoose({ kind: "plan" }, rectanglePlan(width, length));
      }} data-testid="image-map-rectangle">
        <h3 className="section-title">Rektangulär lokal</h3>
        <p className="-mt-2 text-xs text-muted-foreground">Skriv lokalens mått, så ritas de fyra ytterväggarna direkt. Dörrar, portar och innerväggar lägger du till sedan.</p>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5.5rem] items-end gap-3">
          <div className="grid gap-1.5"><Label htmlFor="image-map-rect-width" className="field-label text-xs font-medium">Bredd</Label>
            <Input id="image-map-rect-width" inputMode="decimal" value={size.width} onChange={(event) => setSize({ ...size, width: event.target.value })} placeholder={size.unit === "m" ? "12" : "12000"} data-testid="image-map-rect-width" /></div>
          <div className="grid gap-1.5"><Label htmlFor="image-map-rect-length" className="field-label text-xs font-medium">Längd</Label>
            <Input id="image-map-rect-length" inputMode="decimal" value={size.length} onChange={(event) => setSize({ ...size, length: event.target.value })} placeholder={size.unit === "m" ? "8" : "8000"} data-testid="image-map-rect-length" /></div>
          <Field id="image-map-rect-unit" label="Enhet" value={size.unit} options={["m", "mm"]} onChange={(unit) => setSize({ ...size, unit: unit as "m" | "mm" })} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabledReason={sizeProblem} data-testid="image-map-rect-create"><BrickWall />Rita lokalen</Button>
          <Button type="button" variant="outline" onClick={() => onChoose({ kind: "plan" })} data-testid="image-map-free"><Pencil />Rita fritt</Button>
        </div>
      </form>
      <div className="grid gap-3 border-t pt-4">
        <h3 className="section-title">Importera DXF</h3>
        <DxfImport onImport={(drawn) => onChoose({ kind: "plan" }, drawn)} />
      </div>
      <div className="grid gap-2 border-t pt-4">
        <h3 className="section-title">Bild</h3>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" data-testid="image-map-background-input" onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(file);
        }} />
        <div><Button type="button" variant="outline" onClick={() => input.current?.click()} disabled={uploading} data-testid="image-map-background-file"><Upload />{uploading ? "Laddar upp…" : "Ladda upp bild"}</Button></div>
        <p className="text-xs text-muted-foreground">JPG, PNG eller WebP, högst 10 MB. En inskannad ritning får rätta mått med Sätt skala.</p>
        {images.length ? <ul className="grid grid-cols-3 gap-2">
          {images.map((image) => <li key={image.id}><button type="button" className={cn(tile, "w-full")} onClick={() => onChoose({ kind: "image", imageId: image.id, name: image.name })}>
            {/* eslint-disable-next-line @next/next/no-img-element -- the company's own picture */}
            <img src={partImageUrl(image.id)} alt="" className="aspect-[1.6] w-full rounded border object-cover" /><span className="w-full truncate text-center">{image.name}</span></button></li>)}
        </ul> : <p className="text-xs text-muted-foreground">{imagesHint}</p>}
      </div>
      <div className="grid gap-2 border-t pt-4">
        <h3 className="section-title">Exempel</h3>
        <ul className="grid grid-cols-3 gap-2">
          <li><button type="button" className={cn(tile, "w-full")} onClick={() => onChoose({ kind: "sample" })} data-testid="image-map-background-sample">
            <span className="block aspect-[1.6] w-full overflow-hidden rounded border"><SampleDrawing className="size-full" /></span>Rumsritning</button></li>
          <li><button type="button" className={cn(tile, "w-full")} onClick={() => onChoose({ kind: "sample", drawing: "site" })} data-testid="image-map-background-site">
            <span className="block aspect-[1.6] w-full overflow-hidden rounded border"><SampleDrawing drawing="site" className="size-full" /></span>Objektsritning</button></li>
        </ul>
      </div>
      <DialogActions cancel={{ label: "Stäng", onClick: onClose }} />
    </div>
  </Modal>;
}

/** The tab's icon. */
export const IMAGE_MAP_ICON = MapIcon;
