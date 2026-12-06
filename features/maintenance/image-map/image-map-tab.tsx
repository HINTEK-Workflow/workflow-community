"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ImagePlus, Map as MapIcon, MousePointerClick, Pencil, RotateCcw, Save, Shapes, Signpost, Slash, Sparkles, SquareDashed, Trash2, TriangleAlert, Upload, X } from "lucide-react";
import { Breadcrumbs } from "@/components/page-shell";
import { Button } from "@/components/ui/button";
import { EditorActions, EditorBar, EditorRibbon, EditorRibbonButton, EditorStatus, EditorUndoRedo, EDITOR_BUTTON, type EditorRibbonGroup, type EditorRibbonItem } from "@/components/editor-ribbon";
import { DISCARD_QUESTION, useConfirm } from "@/features/kfid/confirm";
import { DialogActions, Empty, Modal, RowsSkeleton } from "@/features/kfid/ui";
import { useIsPhone } from "@/features/workflow/use-detail-level";
import { useLoadEffect } from "@/lib/use-load-effect";
import { saveIndicator } from "@/lib/workflow/autosave";
import { useUnsavedGuard } from "@/lib/workflow/use-unsaved-guard";
import { announce } from "@/lib/workflow/toast";
import { cn } from "@/lib/utils";
import {
  emptyMap, legacyMap, legacyStorageKey, newElement, ownerChain, ownerKey, ownerName, roundTargets, sampleMap, sampleSiteMap, SAMPLE_ASPECT, subtreeTargets, targetMissing, targetOwner, targetsFor,
  type ElementType, type ImageMap, type MapBackground, type MapElement, type MapOwner, type MapTarget, type MapTree,
} from "@/lib/maintenance/image-map";
import { partImageUrl, type PartDetail } from "../maintenance-api";
import { maintenanceViewHref } from "../maintenance-header";
import { imageMapDelete, imageMapGet, imageMapSave, mapImageUrl, uploadMapImage, type ImageMapAnswer, type ImageMapView } from "./image-map-api";
import { ImageMapCanvas, useNewElementDrag } from "./image-map-canvas";
import { ImageMapPanel } from "./image-map-panel";
import { SampleDrawing } from "./sample-plan";

/**
 * Bildkarta (2026-12-04, made real 2026-12-05): the tab Bildkarta on every node of Underhåll's tree – Alla platser (the main
 * map, Huvudkarta), a place, a machine or a part. A picture of the plant with buttons, areas, lines and symbols that point at what
 * lies under the node (its subtree) and its driftronder, and Gå till shortcuts to any node. To look: a click opens the place or part
 * – on its own Bildkarta when it has one, else on Översikt – or Förråd; a driftrond symbol shows how its latest round went. Above the
 * map the way down (Huvudkarta › Garage › Laddcentral), every step a link one level up. A node without a map of its own shows the
 * nearest map above where it is drawn, marked.
 *
 * Redigera (from 1024 px, with the right to change Underhåll – the server says) gives the shared editor bar and ribbon
 * (components/editor-ribbon.tsx) and the canvas built on the board editor's pattern. Nothing is kept until Spara (Spara-regeln: an
 * editing page has Spara and asks "Kasta ändringarna?" on every way out). The map is kept by the server
 * (lib/maintenance/image-map-server.ts), which checks every target again.
 *
 * The address carries the node (`&part=`, `&place=`) and the tab (`&flik=bildkarta`), and a click on the map adds an entry, so
 * the browser's Bakåt leads back to the map one came from.
 */
type Draft = { map: ImageMap | null; past: (ImageMap | null)[]; future: (ImageMap | null)[] };
/** The address param of the tab (`&flik=bildkarta`), read by the page to open a node on its Bildkarta. */
export const IMAGE_MAP_TAB_PARAM = "flik";
export const IMAGE_MAP_TAB_VALUE = "bildkarta";

/** The map without what only the server keeps (its version, whether its picture is gone). */
const plain = (map: ImageMapView | ImageMap): ImageMap => ({ background: map.background, aspect: map.aspect, elements: map.elements });
const sameBackground = (a: MapBackground, b: MapBackground) =>
  a.kind === b.kind && (a.kind === "sample" ? a.drawing === (b as { drawing?: string }).drawing : a.imageId === (b as { imageId: string }).imageId);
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
  const [choosingBackground, setChoosingBackground] = useState(false);
  /** Skapa en egen karta was chosen while the map above is shown: the empty view, to begin this node's own. */
  const [creating, setCreating] = useState(false);
  const [legacy, setLegacy] = useState<ImageMap | null>(null);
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

  /** The address of a node, on its Bildkarta or (map false) its Översikt. */
  const hrefOf = (node: MapOwner, onMap = true) => {
    const params = new URLSearchParams(search.toString());
    for (const param of ["part", "place", "item", "machine", IMAGE_MAP_TAB_PARAM]) params.delete(param);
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
    if (node) router.push(hrefOf(node, hasOwnMap(node)), { scroll: false });
  };
  const withMap = (target: MapTarget) => hasOwnMap(targetOwner(target));

  // ---------- editing: a draft with Ångra/Gör om, kept until Spara ----------
  const startEditing = (start: ImageMap, from: ImageMapView | null) => {
    setDraft({ map: start, past: [], future: [] });
    setBaseline(from ? JSON.stringify(plain(from)) : "null");
    setSaving("idle");
    setSelected(null);
    setEditing(true);
  };
  const commit = (next: ImageMap | null, remember = true) => setDraft((current) => remember ? { map: next, past: [...current.past.slice(-49), current.map], future: [] } : { ...current, map: next });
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

  const setElements = (elements: MapElement[]) => { if (draft.map) commit({ ...draft.map, elements }); };
  const addAt = (type: ElementType, x = 50, y = 50) => {
    if (!draft.map) return;
    const element = newElement(type, x, y);
    commit({ ...draft.map, elements: [...draft.map.elements, element] });
    setSelected(element.id);
  };
  const remove = (id: string) => { if (!draft.map) return; commit({ ...draft.map, elements: draft.map.elements.filter((element) => element.id !== id) }); setSelected(null); };
  const updateElement = (element: MapElement) => { if (draft.map) commit({ ...draft.map, elements: draft.map.elements.map((item) => item.id === element.id ? element : item) }); };
  // Börja om: the whole map goes – the saved one too, after the question.
  const startOver = async () => {
    if (!(await confirm({ title: "Ta bort bildkartan?", message: `Bilden och allt på den tas bort från ${name}. Det går inte att ångra.`, confirmLabel: "Ta bort", tone: "danger" }))) return;
    if (saved) {
      try { await imageMapDelete(owner, saved.version); announce("Bildkartan är borttagen."); } catch (cause) { announce((cause as Error).message, true); return; }
    }
    setEditing(false);
    setSelected(null);
    setCreating(false);
    await load();
  };
  const chooseBackground = (background: MapBackground) => {
    const aspect = background.kind === "sample" ? SAMPLE_ASPECT : draft.map?.aspect ?? SAMPLE_ASPECT;
    if (isEditing && draft.map) commit({ ...draft.map, background, aspect });
    else startEditing({ ...emptyMap(background), aspect }, saved);
    setChoosingBackground(false);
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
  const urlOf = (shown: ImageMap, from: ImageMapView | null) => {
    if (shown.background.kind === "sample") return null;
    if (from?.backgroundGone && sameBackground(shown.background, from.background)) return null;
    return shown.background.kind === "image" ? partImageUrl(shown.background.imageId) : mapImageUrl(shown.background.imageId);
  };
  const chosen = map?.elements.find((element) => element.id === selected) ?? null;
  const missing = map ? map.elements.filter((element) => element.type !== "line" && targetMissing(element.target, targetsFor(element, targets, everything))).length : 0;

  // Brödsmulor (the shared Breadcrumbs): Huvudkarta › the places › the machine › the parts down to this node, each a link to its map.
  const trail = chain.length > 1 ? <Breadcrumbs className="min-w-0" trail={chain.map((step, index) => ({ label: step.name, href: index === chain.length - 1 ? null : hrefOf(step.owner) }))} /> : null;
  const backgroundDialog = <BackgroundDialog open={choosingBackground} onClose={() => setChoosingBackground(false)} images={images}
    imagesHint={owner.kind === "part" ? "Delen har inga egna bilder än. Lägg till dem under Bilder, eller välj en bild på datorn." : "Välj en bild på datorn, till exempel en planritning eller ett foto, eller en exempelritning."} onChoose={chooseBackground} />;
  // The prototype's map in this browser: offered once as a draft, kept by Spara.
  const legacyNote = legacy && canEdit && !isEditing ? <div className="notice flex flex-wrap items-center gap-x-3 gap-y-2 text-sm" role="note" data-testid="image-map-legacy">
    <span className="min-w-0 flex-1">Den här webbläsaren har en bildkarta för {name} från förslaget. Den är inte sparad.</span>
    <Button type="button" variant="outline" size="sm" onClick={() => startEditing(legacy, null)} data-testid="image-map-legacy-use">Öppna och spara den</Button>
  </div> : null;
  const narrowNote = mayEdit ? <p className="text-xs text-muted-foreground lg:hidden">Bildkartan ritas på en dator eller en bred skärm.</p> : null;

  if (loadError && !answer) return <div className="notice flex flex-wrap items-center gap-3 text-sm" role="alert" data-testid="image-map">
    <span className="min-w-0 flex-1">{loadError}</span><Button type="button" variant="outline" size="sm" onClick={() => void load()}>Försök igen</Button>
  </div>;
  if (!answer) return <div data-testid="image-map"><RowsSkeleton rows={3} label="Hämtar bildkartan…" /></div>;

  const aboveLabel = above?.owner.kind === "all" ? "huvudkartan" : `kartan för ${above?.name ?? ""}`;
  if (!map && above && !creating) return <div className="space-y-3" data-testid="image-map">
    {trail}{legacyNote}
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className="min-w-0 flex-1 text-xs text-muted-foreground" data-testid="image-map-above">
        Visar {aboveLabel}{above.via ? `, där ${above.via} är markerad. ${name} ligger under ${above.via}` : ""}.
        {canEdit ? <> <button type="button" className="font-medium text-primary underline-offset-2 hover:underline max-lg:hidden" onClick={() => setCreating(true)} data-testid="image-map-create-own">Skapa en egen karta för {name}</button>.</> : null}
      </p>
      <Button type="button" variant="outline" size="sm" onClick={() => router.push(hrefOf(above.owner), { scroll: false })} data-testid="image-map-open-above"><MapIcon />Öppna {aboveLabel}</Button>
    </div>
    <ImageMapCanvas map={above.map} backgroundUrl={urlOf(above.map, above.map)} targets={aboveTargets} everything={everything} rounds={above.rounds} editing={false} selected={null} highlight={above.elementId} withMap={withMap}
      onSelect={() => undefined} onElements={() => undefined} onRemove={() => undefined} onAddAt={() => undefined} onFollow={follow} onAspect={() => undefined} />
  </div>;

  if (!map) return <div className="space-y-4" data-testid="image-map">
    {trail}{legacyNote}
    <Empty title={owner.kind === "all" ? "Ingen huvudkarta än" : `Ingen bildkarta för ${name} än`} description={owner.kind === "part"
      ? "En bild av anläggningen med knappar till delarna, rutor för rum och förråd, linjer för rör och kablar och symboler där driftrondens givare sitter."
      : "En översiktsbild med rutor och knappar till platserna och maskinerna under, som leder vidare till deras egna kartor."}>
      {mayEdit ? <div className="flex flex-wrap justify-center gap-2">
        <Button type="button" className="max-lg:hidden" onClick={tryExample} data-testid="image-map-sample"><Sparkles />Prova med exempel</Button>
        <Button type="button" variant="outline" className="max-lg:hidden" onClick={() => setChoosingBackground(true)} data-testid="image-map-create"><ImagePlus />Välj en egen bild</Button>
        {creating ? <Button type="button" variant="ghost" onClick={() => setCreating(false)}>Avbryt</Button> : null}
        {narrowNote}
      </div> : null}
    </Empty>
    {backgroundDialog}
  </div>;

  const backgroundUrl = urlOf(map, saved);
  if (!isEditing) return <div className="space-y-3" data-testid="image-map">
    {trail}
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className="min-w-0 flex-1 text-xs text-muted-foreground">Klicka på en knapp eller ruta för att öppna det den pekar på. Ett litet kartmärke betyder att det finns en karta under.</p>
      {missing ? <span className="inline-flex items-center gap-1 text-xs text-danger" role="status"><TriangleAlert className="size-3.5" aria-hidden="true" />{missing} mål finns inte längre här</span> : null}
      {canEdit && saved ? <Button type="button" variant="outline" size="sm" className="max-lg:hidden" onClick={() => startEditing(plain(saved), saved)} data-testid="image-map-edit"><Pencil />Redigera</Button> : null}
    </div>
    <ImageMapCanvas map={map} backgroundUrl={backgroundUrl} targets={targets} everything={everything} rounds={answer.rounds} editing={false} selected={null} withMap={withMap} onSelect={() => undefined} onElements={() => undefined} onRemove={() => undefined}
      onAddAt={() => undefined} onFollow={follow} onAspect={() => undefined} />
  </div>;

  const add = (type: ElementType, label: string, icon: EditorRibbonItem["icon"], hint: string): EditorRibbonItem => ({ key: type, label, icon, hint: `${hint} Klicka eller dra till bilden.`, ariaLabel: `Lägg till ${label}`, onSelect: () => addAt(type) });
  const groups: EditorRibbonGroup[] = [
    { label: "Lägg till", items: [
      add("button", "Knapp", MousePointerClick, `En genväg till något under ${name}.`),
      add("area", "Ruta", SquareDashed, "Ett område, till exempel ett rum, en byggnad eller förrådet."),
      add("line", "Linje", Slash, "Ett rör, en kabel eller annat som går mellan två punkter."),
      add("symbol", "Symbol", Shapes, "En givare, ventil, pump eller annat, där den sitter."),
      add("goto", "Gå till", Signpost,"En genväg till vilken plats, maskin eller del som helst i trädet."),
    ] },
    { label: "Bild", items: [{ key: "background", label: "Bakgrundsbild", icon: ImagePlus, hint: "Välj ritningen, ett foto eller en skiss.", onSelect: () => setChoosingBackground(true) }] },
    { label: "Markerat", items: [{ key: "remove", label: "Ta bort", icon: Trash2, tone: "danger", hint: "Ta bort det markerade (Delete).", disabled: !chosen, onSelect: () => { if (chosen) remove(chosen.id); } }] },
    { label: "Karta", items: [{ key: "start-over", label: "Börja om", icon: RotateCcw, tone: "danger", hint: "Ta bort hela bildkartan.", onSelect: () => void startOver() }] },
  ];
  const status = saveIndicator({ state: saving === "saving" ? "saving" : saving === "error" ? "error" : "idle", dirty, autosave: false, savedAt: "" });
  const bar = <EditorBar testId="image-map-editor-bar" ribbon={<EditorRibbon label="Bildkartans verktyg" groups={groups} testId="image-map-ribbon" Item={RibbonItem} />}>
    <EditorUndoRedo canUndo={draft.past.length > 0} canRedo={draft.future.length > 0} onUndo={undo} onRedo={redo} />
    <EditorStatus tone={status.state === "error" ? "error" : dirty ? "unsaved" : "saved"} testId="image-map-save-state">{status.label}</EditorStatus>
    <EditorActions>
      <Button type="button" variant="ghost" className={EDITOR_BUTTON} onClick={() => void close()} disabled={saving === "saving"} data-testid="image-map-close"><X aria-hidden="true" />Stäng</Button>
      <Button type="button" className={cn(EDITOR_BUTTON, "min-w-24")} onClick={() => void save()} disabled={!dirty || saving === "saving"} data-testid="image-map-save"><Save aria-hidden="true" />Spara</Button>
    </EditorActions>
  </EditorBar>;

  return <div className="space-y-3" data-testid="image-map">
    {confirmElement}
    <ImageMapCanvas map={map} backgroundUrl={backgroundUrl} targets={targets} everything={everything} rounds={answer.rounds} editing selected={selected} withMap={withMap} onSelect={setSelected} onElements={setElements} onRemove={remove}
      onAddAt={addAt} onFollow={follow} onAspect={(aspect) => { if (draft.map) commit({ ...draft.map, aspect }, false); }} toolbar={bar}
      beside={<ImageMapPanel element={chosen} elements={map.elements} targets={targets} everything={everything} ownerName={name} onChange={updateElement} onRemove={remove} onClose={() => setSelected(null)} />} />
    {backgroundDialog}
  </div>;
}

const DRAGGABLE: readonly string[] = ["button", "area", "line", "symbol", "goto"];
/** A ribbon item: click to add in the middle, or – for the element types – drag it onto the picture (as the board's card types). */
function RibbonItem({ item, testId }: { item: EditorRibbonItem; testId: string }) {
  return DRAGGABLE.includes(item.key) ? <DraggableRibbonItem item={item} />
    : <EditorRibbonButton icon={item.icon} label={item.label} tone={item.tone} disabled={item.disabled} title={item.hint ?? item.label} aria-label={item.ariaLabel} onClick={item.onSelect} data-testid={testId} data-ribbon-item={item.key} />;
}
function DraggableRibbonItem({ item }: { item: EditorRibbonItem }) {
  const { setNodeRef, attributes, listeners, isDragging } = useNewElementDrag(item.key as ElementType, item.disabled);
  return <EditorRibbonButton ref={setNodeRef} {...attributes} {...listeners} icon={item.icon} label={item.label} title={item.hint} aria-label={item.ariaLabel} onClick={item.onSelect} disabled={item.disabled}
    className={cn("touch-none", isDragging && "opacity-40")} data-testid={`image-map-add-${item.key}`} data-ribbon-item={item.key} />;
}

/**
 * Bakgrundsbild: one of the two example drawings, one of the node's own pictures (a machine's or part's Bilder), or a picture from the
 * computer – uploaded at once (as a part's pictures are: at most 10 MB, JPG, PNG or WebP) and used when the map is saved.
 */
function BackgroundDialog({ open, onClose, images, imagesHint, onChoose }: { open: boolean; onClose: () => void; images: PartDetail["images"]; imagesHint: string; onChoose: (background: MapBackground) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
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
  return <Modal open={open} onOpenChange={(value) => { if (!value) onClose(); }} title="Bakgrundsbild" size="compact">
    <div className="space-y-4" data-testid="image-map-background">
      <ul className="grid grid-cols-3 gap-2">
        <li><button type="button" className={cn(tile, "w-full")} onClick={() => onChoose({ kind: "sample" })} data-testid="image-map-background-sample">
          <span className="block aspect-[1.6] w-full overflow-hidden rounded border"><SampleDrawing className="size-full" /></span>Rumsritning</button></li>
        <li><button type="button" className={cn(tile, "w-full")} onClick={() => onChoose({ kind: "sample", drawing: "site" })} data-testid="image-map-background-site">
          <span className="block aspect-[1.6] w-full overflow-hidden rounded border"><SampleDrawing drawing="site" className="size-full" /></span>Översiktsritning</button></li>
        {images.map((image) => <li key={image.id}><button type="button" className={cn(tile, "w-full")} onClick={() => onChoose({ kind: "image", imageId: image.id, name: image.name })}>
          {/* eslint-disable-next-line @next/next/no-img-element -- the company's own picture */}
          <img src={partImageUrl(image.id)} alt="" className="aspect-[1.6] w-full rounded border object-cover" /><span className="w-full truncate text-center">{image.name}</span></button></li>)}
      </ul>
      {!images.length ? <p className="text-xs text-muted-foreground">{imagesHint}</p> : null}
      <div className="space-y-1.5">
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" data-testid="image-map-background-input" onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(file);
        }} />
        <Button type="button" variant="outline" onClick={() => input.current?.click()} disabled={uploading} data-testid="image-map-background-file"><Upload />{uploading ? "Laddar upp…" : "Välj en bild på datorn"}</Button>
        <p className="text-xs text-muted-foreground">JPG, PNG eller WebP, högst 10 MB. Bilden används när du sparar kartan.</p>
      </div>
      <DialogActions cancel={{ label: "Stäng", onClick: onClose }} />
    </div>
  </Modal>;
}

/** The tab's icon. */
export const IMAGE_MAP_ICON = MapIcon;
