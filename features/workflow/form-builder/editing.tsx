"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { closestCenter, DndContext, DragOverlay, KeyboardSensor, MouseSensor, pointerWithin, TouchSensor, useSensor, useSensors, type Announcements, type CollisionDetection, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { AlertTriangle, X } from "lucide-react";
import { EDITOR_SIDE_PANEL, EDITOR_SIDE_PANEL_HEAD, EditorPanelEmpty } from "@/components/editor-ribbon";
import { IconButton } from "@/components/ui/icon-button";
import { cn } from "@/lib/utils";
import { validateFormDocument, type FormLeafBlock, type FormSection } from "@/lib/workflow/form-document";
import { createBlock, duplicateBlock, emptySection, findEditorBlock, insertBlock, insertionPoint, insertSection, locate, moveBlock, moveBlockTo, moveSectionTo, removeBlock, uniqueKey, updateBlock, type EditorDocument } from "@/lib/workflow/form-editor";
import { createPreset, isPresetType, withPresetLimits } from "@/lib/workflow/form-presets";
import { indicatorBadge } from "../indicator-tone";
import { FormCanvas, type CanvasActions } from "./canvas";
import { SidePanel } from "./dialogs";
import { blockName } from "./labels";
import { RIBBON, type RibbonType } from "./library";
import { BlockSettings } from "./settings";

const editableTarget = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

// Collisions: a section only lands among sections; a block prefers the block under the pointer, then the section's
// body, so dropping on an empty section or below the last block works too.
const collisions: CollisionDetection = (args) => {
  const kind = args.active.data.current?.kind;
  if (kind === "section") return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((item) => item.data.current?.kind === "section") });
  const candidates = args.droppableContainers.filter((item) => item.data.current?.kind !== "section");
  const hits = pointerWithin({ ...args, droppableContainers: candidates });
  const block = hits.find((hit) => candidates.find((item) => item.id === hit.id)?.data.current?.kind === "block");
  if (block) return [block];
  if (hits.length) return hits;
  // Keyboard (no pointer): step between blocks. Moving into an empty section is done with the buttons or "Flytta till avsnitt".
  const blocks = candidates.filter((item) => item.data.current?.kind === "block");
  return closestCenter({ ...args, droppableContainers: blocks.length ? blocks : candidates });
};

/**
 * Everything that happens on the sheet – selecting, adding, changing, moving and removing blocks, drag and drop and the keys –
 * without knowing where the form is kept. Skapa formulär (./index.tsx) keeps it in a draft on the server; the public template page
 * (ee/landing/ui/template-editor.tsx, 2026-12-12) only in the page. The callers own the history (lib/workflow/form-editor.ts).
 * The callbacks should be stable (useCallback).
 */
export function useSheetEditing({ document, changeDocument, undo, redo, onSelect, onRemoved, onSave }: {
  document: EditorDocument; changeDocument: (update: (document: EditorDocument) => EditorDocument, group?: string | null) => void; undo: () => void; redo: () => void;
  /** A block was selected. */ onSelect?: () => void;
  /** A block was removed: the sentence to show, with Ångra. */ onRemoved: (text: string) => void;
  /** Ctrl+S. */ onSave?: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const issues = useMemo(() => validateFormDocument(document).issues, [document]);
  const selected = findEditorBlock(document, selectedId);

  // ---------- document operations (the same for drag, buttons and keys) ----------
  const select = useCallback((id: string | null) => { setSelectedId(id); if (id) onSelect?.(); }, [onSelect]);
  // `after`: the block or section the new one comes after, when that is not the selected one (the phone's one point at a time).
  const add = useCallback((type: RibbonType, at?: { sectionId: string; index: number }, after?: string | null) => {
    const anchor = after === undefined ? selectedId : after;
    if (type === "section") {
      const section = emptySection("Nytt avsnitt");
      changeDocument((current) => insertSection(current, section, anchor));
      select(section.id);
      return;
    }
    // A ready-made control block (2026-10-01): a moment of the control lands as a section, a card or row table as a block.
    if (isPresetType(type)) {
      const preset = createPreset(type, document);
      // The limits the moment uses come along (2026-10-06), so its limit fields are filled in from the company's values.
      if (preset.kind === "section") {
        changeDocument((current) => insertSection(withPresetLimits(current, preset), preset.section, at ? at.sectionId : anchor));
        select(preset.section.id);
        return;
      }
      changeDocument((current) => insertBlock(withPresetLimits(current, preset), preset.block, at ?? insertionPoint(current, anchor)));
      select(preset.block.id);
      return;
    }
    // Made from the rendered document (state updaters run later), so the new block can be selected at once.
    const created = createBlock(type, document);
    changeDocument((current) => insertBlock(current, created, at ?? insertionPoint(current, anchor)));
    select(created.id);
  }, [document, changeDocument, selectedId, select]);

  const patch = useCallback((id: string, value: Partial<FormLeafBlock> | Partial<FormSection>, group: string) => {
    changeDocument((current) => {
      const block = findEditorBlock(current, id);
      let next = value as Record<string, unknown>;
      // The internal code follows the label until it has been changed by hand.
      if (block && "key" in block && "label" in next && typeof next.label === "string" && block.key === uniqueKey(current, block.label, block.id))
        next = { ...next, key: uniqueKey(current, next.label || "falt", block.id) };
      return updateBlock(current, id, next);
    }, group);
  }, [changeDocument]);

  const remove = useCallback((id: string) => {
    const block = findEditorBlock(document, id);
    changeDocument((current) => removeBlock(current, id));
    if (selectedId === id) setSelectedId(null);
    onRemoved(`${block?.type === "section" ? `Avsnittet ${block.title || "utan rubrik"}` : block ? blockName(block) : "Blocket"} togs bort.`);
  }, [document, changeDocument, selectedId, onRemoved]);

  const actions: CanvasActions = useMemo(() => ({
    select,
    move: (id, delta) => changeDocument((current) => moveBlock(current, id, delta)),
    duplicate: (id) => { const result = duplicateBlock(document, id); changeDocument(() => result.document); if (result.newId) select(result.newId); },
    remove,
    openSettings: (id) => { select(id); setSettingsOpen(true); },
    rename: (id, value) => {
      const block = findEditorBlock(document, id);
      if (!block) return;
      patch(id, block.type === "section" ? { title: value } : block.type === "heading" || block.type === "text" ? { text: value } : block.type === "note" ? { title: value } : { label: value }, `${id}:label`);
    },
    resize: (id, width) => patch(id, { width } as Partial<FormLeafBlock>, `${id}:width`),
  }), [document, changeDocument, patch, remove, select]);

  // ---------- drag and drop ----------
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const nameOf = useCallback((id: string | number) => {
    const text = String(id);
    if (text.startsWith("library:")) return RIBBON.find((item) => `library:${item.type}` === text)?.label ?? "Fältet";
    if (text.startsWith("body:")) { const section = findEditorBlock(document, text.slice(5)); return section?.type === "section" ? `slutet av ${section.title || "avsnittet"}` : "avsnittet"; }
    const block = findEditorBlock(document, text);
    return !block ? "blocket" : block.type === "section" ? `avsnittet ${block.title || "utan rubrik"}` : blockName(block);
  }, [document]);
  const announcements: Announcements = {
    onDragStart: ({ active }) => `${nameOf(active.id)} är lyft. Flytta med piltangenterna och släpp med mellanslag. Escape avbryter.`,
    onDragOver: ({ active, over }) => over ? `${nameOf(active.id)} är över ${nameOf(over.id)}.` : `${nameOf(active.id)} är utanför formuläret.`,
    onDragEnd: ({ active, over }) => over ? `${nameOf(active.id)} släpptes vid ${nameOf(over.id)}.` : `${nameOf(active.id)} släpptes utan att flyttas.`,
    onDragCancel: ({ active }) => `Flytten av ${nameOf(active.id)} avbröts.`,
  };
  const onDragStart = (event: DragStartEvent) => setDragging(String(event.active.id));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    if (!over || active.id === over.id) return;
    const from = active.data.current as { kind: string; type?: RibbonType } | undefined;
    const to = over.data.current as { kind: string; sectionId?: string } | undefined;
    const target = (current: EditorDocument): { sectionId: string; index: number } | null => {
      if (to?.kind === "block") { const at = locate(current, String(over.id)); return at ? { sectionId: current.blocks[at.section].id, index: at.index } : null; }
      const sectionId = to?.kind === "body" ? to.sectionId! : String(over.id);
      const section = current.blocks.find((item) => item.id === sectionId);
      return section ? { sectionId, index: section.blocks.length } : null;
    };
    if (from?.kind === "library" && from.type) {
      if (from.type === "section") {
        const section = emptySection("Nytt avsnitt");
        changeDocument((current) => insertSection(current, section, to?.kind === "body" ? to.sectionId : String(over.id)));
        select(section.id);
      } else add(from.type, target(document) ?? undefined);
      return;
    }
    if (from?.kind === "section") {
      const fromIndex = document.blocks.findIndex((item) => item.id === active.id);
      const toIndex = document.blocks.findIndex((item) => item.id === over.id);
      if (fromIndex >= 0 && toIndex >= 0) changeDocument((current) => moveSectionTo(current, String(active.id), toIndex > fromIndex ? toIndex + 1 : toIndex));
      return;
    }
    if (from?.kind === "block") changeDocument((current) => {
      const place = target(current);
      const at = locate(current, String(active.id));
      if (!place || !at) return current;
      // Within a section, dropping on a later block puts the block after it (like sorting a list).
      const sameSection = current.blocks[at.section].id === place.sectionId;
      return moveBlockTo(current, String(active.id), place.sectionId, sameSection && to?.kind === "block" && place.index > at.index ? place.index + 1 : place.index);
    });
  };

  // ---------- keys ----------
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === "s") { event.preventDefault(); onSave?.(); return; }
      if (editableTarget(event.target)) return;
      if (event.key === "Escape" && selectedId && !window.document.querySelector("[role=dialog], [role=alertdialog], [role=menu]")) { setSelectedId(null); return; }
      if (!mod) return;
      if (event.key.toLowerCase() === "z" && !event.shiftKey) { event.preventDefault(); undo(); }
      else if ((event.key.toLowerCase() === "z" && event.shiftKey) || event.key.toLowerCase() === "y") { event.preventDefault(); redo(); }
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [onSave, redo, selectedId, undo]);

  // A block's settings; also for a block that is not selected (the phone's one point at a time shows the point it stands on).
  const settingsFor = (block: FormLeafBlock | FormSection) =>
    <BlockSettings key={block.id} document={document} block={block} issues={issues.filter((issue) => issue.blockId === block.id)}
      onPatch={(value, group) => patch(block.id, value, group)} onMove={(delta) => actions.move(block.id, delta)} onDuplicate={() => actions.duplicate(block.id)}
      onRemove={() => { remove(block.id); setSettingsOpen(false); }} onMoveToSection={(sectionId) => changeDocument((current) => moveBlockTo(current, block.id, sectionId, current.blocks.find((item) => item.id === sectionId)?.blocks.length ?? 0))} />;
  const settings = selected ? settingsFor(selected) : null;
  const selectedTitle = selected ? (selected.type === "section" ? `Avsnitt${selected.title ? ` · ${selected.title}` : ""}` : blockName(selected)) : "";

  return { document, selectedId, setSelectedId, selected, selectedTitle, settings, settingsFor, settingsOpen, setSettingsOpen, issues, select, add, actions,
    dnd: { sensors, announcements, onDragStart, onDragEnd, onDragCancel: () => setDragging(null), draggingName: dragging ? nameOf(dragging) : "" } };
}
export type SheetEditing = ReturnType<typeof useSheetEditing>;

/** The ribbon and the sheet stand inside this, so a block can be dragged from one to the other. */
export function SheetDnd({ editing, children }: { editing: SheetEditing; children: ReactNode }) {
  const { sensors, announcements, onDragStart, onDragEnd, onDragCancel, draggingName } = editing.dnd;
  return <DndContext sensors={sensors} collisionDetection={collisions} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={onDragCancel}
    accessibility={{ announcements, screenReaderInstructions: { draggable: "Mellanslag lyfter och släpper. Piltangenter flyttar. Escape avbryter." } }}>
    {children}
    <DragOverlay dropAnimation={null}>{draggingName ? <div className="rounded-lg border bg-card px-3 py-2 text-sm font-medium shadow-lg">{draggingName}</div> : null}</DragOverlay>
  </DndContext>;
}

/** The settings column and the sheet. `panelClassName`: where the column sticks when another top than the app's stands over it. */
export function BuilderSheet({ editing, issuesText, panelClassName }: { editing: SheetEditing; /** After the number of things to correct: "att rätta före publicering." */ issuesText: string; panelClassName?: string }) {
  const { document, selectedId, setSelectedId, selected, selectedTitle, settings, issues, select, actions } = editing;
  return <div className="grid items-start gap-4 xl:grid-cols-[22rem_minmax(0,1fr)]" data-testid="builder-layout">
    {/* The selected block's settings on the left of the sheet from 1280 px (2026-10-07); smaller screens open
        them as a layer from the left (tablet) or a panel from below (phone), so the sheet is never squeezed. The
        column is there also when nothing is selected, so a click on a block never moves the sheet. */}
    <aside aria-label="Inställningar" className={cn(EDITOR_SIDE_PANEL, "hidden xl:block", panelClassName)} data-tour="builder-properties" data-testid="builder-properties">
      <div className={cn(EDITOR_SIDE_PANEL_HEAD, "justify-between px-4 py-2.5")}>
        <h2 className="truncate text-sm font-semibold">{selected ? selectedTitle : "Inställningar"}</h2>
        {selected ? <IconButton size="icon-sm" label="Stäng inställningarna" onClick={() => setSelectedId(null)}><X /></IconButton> : null}
      </div>
      {selected ? <div className="p-4">{settings}</div> : <EditorPanelEmpty>Klicka på ett block eller avsnitt för att ändra inställningarna.</EditorPanelEmpty>}
    </aside>
    {/* The sheet: white like a page and as wide as the bar with the icons above (2026-09-27). A click on the
        sheet beside the blocks clears the selection. */}
    <div className="min-w-0">
      <div className="min-h-[28rem] w-full rounded-xl border bg-card px-3 pb-8 pt-6 shadow-sm sm:px-6 lg:px-8" onClick={(event) => { if (event.target === event.currentTarget) setSelectedId(null); }} data-testid="form-sheet" data-tour="builder-sheet">
        <FormCanvas document={document} selectedId={selectedId} issues={issues} actions={actions} />
        {issues.length && !selected ? <button type="button" className={cn("mt-6 flex w-full items-center gap-2 rounded-lg border p-2.5 text-left text-xs", indicatorBadge("warning"))} onClick={() => issues[0].blockId && select(issues[0].blockId)} data-testid="form-issues">
          <AlertTriangle className="size-3.5 shrink-0" />{issues.length} {issuesText} Första: {issues[0].message}
        </button> : null}
      </div>
    </div>
  </div>;
}

/** Smaller screens: the settings open as a panel on top of the sheet. */
export function SheetSettingsPanel({ editing }: { editing: SheetEditing }) {
  const { settingsOpen, setSettingsOpen, selected, selectedTitle, settings } = editing;
  return <SidePanel side="start" open={settingsOpen && Boolean(selected)} onOpenChange={setSettingsOpen} title={selectedTitle || "Inställningar"}>{settings}</SidePanel>;
}
