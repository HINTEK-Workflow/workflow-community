"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { DndContext, DragOverlay, PointerSensor, useDraggable, useSensor, useSensors, type DragEndEvent, type DragMoveEvent, type DragStartEvent } from "@dnd-kit/core";
import { Popover } from "radix-ui";
import { CircleHelp, ClipboardCheck, Cog, Layers, Map as MapIcon, MapPin, MoveDiagonal2, Signpost, TriangleAlert, Warehouse } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { indicatorBadge, indicatorBar } from "@/features/workflow/indicator-tone";
import { cn } from "@/lib/utils";
import {
  ELEMENT_LABEL, elementText, MISSING_TEXT, movedElement, ROUND_STATUS, symbolOf, targetMissing, targetName, targetsFor,
  type ElementType, type Handle, type ImageMap, type LineStyle, type MapElement, type MapLine, type MapTarget, type RoundPoint, type TargetPart,
} from "@/lib/maintenance/image-map";
import { SampleDrawing } from "./sample-plan";
import { SymbolBadge } from "./symbols";

/** A line's colour by its kind (Rör, Kabel, Annat). */
export const LINE_STROKE: Record<LineStyle, string> = { pipe: "stroke-sky-600 dark:stroke-sky-400", cable: "stroke-amber-600 dark:stroke-amber-400", other: "stroke-muted-foreground" };

/**
 * Bildkarta: the picture with its elements, to look at (a click follows the link) or to arrange (Redigera).
 *
 * The arranging follows the board editor's canvas (features/boards/board-canvas.tsx): dnd-kit with the same pointer sensor (5 px
 * before a drag begins, so a click still selects), a draggable id per handle ("move", "resize" and here the line's two ends), the
 * resize corner with MoveDiagonal2, a dashed drop target while a new element is dragged from the ribbon (`newDragId`), and the same
 * keys: arrows move, Skift + pil changes the size (a line: its second end), Delete removes and Esc lets go. Unlike a board there is
 * no grid: positions are per cent of the picture. In the real build the shared parts (the sensor set-up, the handle ids, the
 * corner and the drop outline) would move to one canvas hook in components/ that both editors use; see README.md.
 *
 * To look (2026-12-05: "lite konstig hover effekt"): nothing moves or grows under the pointer. A linked element gets a calm
 * ring in the primary colour and a small label saying where the click leads ("Öppna Pump P2", "Öppna kartan för Kontorshuset"); the
 * keyboard's focus shows the same. An element whose target has a map of its own carries a small map mark, so one sees it goes down.
 */
type Drag = { kind: "element"; id: string; handle: Handle; dx: number; dy: number } | { kind: "new"; type: ElementType; at: { x: number; y: number } | null };
const NEW_PREFIX = "new|";
/** The id of an element type dragged from the ribbon (as the board's libraryDragId). */
export const newDragId = (type: ElementType) => `${NEW_PREFIX}${type}`;
export function useNewElementDrag(type: ElementType, disabled?: boolean) {
  return useDraggable({ id: newDragId(type), data: { kind: "library", type }, disabled });
}
const handleId = (handle: Handle, id: string) => `${handle}|${id}`;

/** A button's icon: what its target is, a question mark without one, a warning when it is gone. */
function TargetIcon({ target, missing, className }: { target: MapTarget | null; missing: boolean; className?: string }) {
  if (missing) return <TriangleAlert className={className} aria-hidden="true" />;
  if (!target) return <CircleHelp className={className} aria-hidden="true" />;
  if (target.kind === "store") return <Warehouse className={className} aria-hidden="true" />;
  if (target.kind === "place") return <MapPin className={className} aria-hidden="true" />;
  if (target.kind === "all") return <Layers className={className} aria-hidden="true" />;
  return target.kind === "round" ? <ClipboardCheck className={className} aria-hidden="true" /> : <Cog className={className} aria-hidden="true" />;
}

/** The small mark on an element whose target has a map of its own. */
function MapMark({ className }: { className?: string }) {
  return <span className={cn("inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-card", className)} title="Har en egen bildkarta" data-testid="image-map-has-map">
    <MapIcon className="size-2.5" aria-hidden="true" />
  </span>;
}

export function ImageMapCanvas({ map, backgroundUrl, targets, everything = targets, rounds = [], editing, selected, highlight = null, withMap = () => false, onSelect, onElements, onRemove, onAddAt, onFollow, onAspect, toolbar, beside }: {
  map: ImageMap;
  /** The picture's address; null for the built-in drawing, or a picture that is no longer there. */
  backgroundUrl: string | null;
  /** What this map may point at: the places, machines and parts in its owner's subtree, and its driftronder. */
  targets: readonly TargetPart[];
  /** The driftronder done there, with their status (a symbol pointing at one shows it). */
  rounds?: readonly RoundPoint[];
  /** What a Gå till may point at: the whole tree. */
  everything?: readonly TargetPart[];
  editing: boolean;
  selected: string | null;
  /** An element to mark (the node whose own tab shows this map, 2026-12-05). */
  highlight?: string | null;
  /** Whether a target has a map of its own (the element then carries the map mark and its label says "Öppna kartan för …"). */
  withMap?: (target: MapTarget) => boolean;
  onSelect: (id: string | null) => void;
  onElements: (elements: MapElement[]) => void;
  onRemove: (id: string) => void;
  /** An element type dropped from the ribbon at (x, y) per cent. */
  onAddAt: (type: ElementType, x: number, y: number) => void;
  /** A button, area or symbol clicked to look: open its place, part or the store (a round point opens its own popover). */
  onFollow: (target: MapTarget) => void;
  /** The background's real proportions, once the picture is loaded. */
  onAspect: (aspect: number) => void;
  toolbar?: ReactNode;
  beside?: ReactNode;
}) {
  const frame = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [drag, setDrag] = useState<Drag | null>(null);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const percent = (event: DragMoveEvent | DragEndEvent) => ({ dx: size.w ? event.delta.x / size.w * 100 : 0, dy: size.h ? event.delta.y / size.h * 100 : 0 });
  /** Where a new element lands: the pointer's place on the picture in per cent; null outside it. */
  const dropAt = (event: DragMoveEvent | DragEndEvent) => {
    const box = frame.current?.getBoundingClientRect();
    const begun = event.activatorEvent as PointerEvent | null;
    if (!box || !begun || typeof begun.clientX !== "number" || !box.width || !box.height) return null;
    const px = begun.clientX + event.delta.x;
    const py = begun.clientY + event.delta.y;
    if (px < box.left || px > box.right || py < box.top || py > box.bottom) return null;
    return { x: Math.round((px - box.left) / box.width * 1000) / 10, y: Math.round((py - box.top) / box.height * 1000) / 10 };
  };
  const start = (event: DragStartEvent) => {
    const raw = String(event.active.id);
    if (raw.startsWith(NEW_PREFIX)) { setDrag({ kind: "new", type: raw.slice(NEW_PREFIX.length) as ElementType, at: null }); return; }
    const [handle, id] = raw.split("|") as [Handle, string];
    onSelect(id);
    setDrag({ kind: "element", id, handle, dx: 0, dy: 0 });
  };
  const move = (event: DragMoveEvent) => setDrag((current) => !current ? current : current.kind === "new" ? { ...current, at: dropAt(event) } : { ...current, ...percent(event) });
  const end = (event: DragEndEvent) => {
    if (drag?.kind === "new") { const at = dropAt(event); if (at) onAddAt(drag.type, at.x, at.y); }
    else if (drag) {
      const { dx, dy } = percent(event);
      if (dx || dy) onElements(map.elements.map((element) => element.id === drag.id ? movedElement(element, drag.handle, dx, dy) : element));
    }
    setDrag(null);
  };
  const keys = (event: KeyboardEvent, element: MapElement) => {
    const step: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (step[event.key]) {
      event.preventDefault();
      const [dx, dy] = step[event.key];
      const handle: Handle = !event.shiftKey ? "move" : element.type === "area" ? "resize" : element.type === "line" ? "end2" : "move";
      onElements(map.elements.map((item) => item.id === element.id ? movedElement(item, handle, dx, dy) : item));
    } else if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); onRemove(element.id); }
    else if (event.key === "Escape") onSelect(null);
  };
  // What is drawn: an element being dragged is shown where it would land.
  const shown = map.elements.map((element) => drag?.kind === "element" && drag.id === element.id ? movedElement(element, drag.handle, drag.dx, drag.dy) : element);
  const areas = shown.filter((element) => element.type === "area");
  const lines = shown.filter((element): element is MapLine => element.type === "line");
  const points = shown.filter((element) => element.type === "button" || element.type === "symbol" || element.type === "goto");
  const chosenLine = editing ? lines.find((line) => line.id === selected) ?? null : null;
  const chosenArea = editing ? areas.find((area) => area.id === selected) ?? null : null;
  const listFor = (element: MapElement) => targetsFor(element, targets, everything);
  const marked = (element: MapElement) => element.type !== "line" && Boolean(element.target) && !targetMissing(element.target, listFor(element)) && withMap(element.target!);
  const item = (element: MapElement) => editing
    ? <EditableElement key={element.id} element={element} targets={listFor(element)} rounds={rounds} chosen={selected === element.id} size={size} hasMap={marked(element)} onSelect={() => onSelect(element.id)} onKey={(event) => keys(event, element)} />
    : <LinkElement key={element.id} element={element} targets={listFor(element)} rounds={rounds} size={size} hasMap={marked(element)} highlighted={highlight === element.id} onFollow={onFollow} />;

  const sheet = <div className="min-w-0 rounded-xl border bg-card p-2 sm:p-3" data-testid="image-map-sheet" onPointerDown={(event) => { if (editing && event.target === event.currentTarget) onSelect(null); }}>
    <div ref={frame} className="relative w-full overflow-hidden rounded-lg border bg-muted/40" style={{ aspectRatio: String(map.aspect || 1.6) }}
      onPointerDown={(event) => { if (editing && event.target === event.currentTarget) onSelect(null); }}
      role="group" aria-label={editing ? "Bildkartan, redigeras" : "Bildkartan"} data-testid="image-map-canvas">
      {map.background.kind === "sample" ? <SampleDrawing drawing={map.background.drawing} className="pointer-events-none absolute inset-0 size-full" />
        : backgroundUrl ? <>
          {/* eslint-disable-next-line @next/next/no-img-element -- the company's own picture (or a local file in the prototype) */}
          <img src={backgroundUrl} alt="" className="pointer-events-none absolute inset-0 size-full object-fill select-none" draggable={false}
            onLoad={(event) => { const { naturalWidth: w, naturalHeight: h } = event.currentTarget; if (w && h && Math.abs(w / h - map.aspect) > 0.01) onAspect(Math.round(w / h * 1000) / 1000); }} />
        </> : <p className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground" data-testid="image-map-background-gone">Bilden finns inte längre. Välj en ny under Bakgrundsbild.</p>}
      {areas.map(item)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full" aria-hidden={editing || undefined}>
        {lines.map((line) => <line key={line.id} x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} strokeWidth={selected === line.id && editing ? 5 : 4} strokeLinecap="round" vectorEffect="non-scaling-stroke"
          className={LINE_STROKE[line.style] ?? LINE_STROKE.other} style={{ pointerEvents: editing ? "none" : "stroke" }}><title>{elementText(line, targets)}</title></line>)}
      </svg>
      {editing ? lines.map(item) : null}
      {points.map(item)}
      {chosenLine ? <><EndHandle line={chosenLine} end="end1" /><EndHandle line={chosenLine} end="end2" /></> : null}
      {chosenArea && chosenArea.type === "area" ? <AreaCorner id={chosenArea.id} style={{ left: `${chosenArea.x + chosenArea.w}%`, top: `${chosenArea.y + chosenArea.h}%` }} /> : null}
      {drag?.kind === "new" && drag.at ? <span className="pointer-events-none absolute size-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-primary bg-primary/10" style={{ left: `${drag.at.x}%`, top: `${drag.at.y}%` }} aria-hidden="true" data-testid="image-map-drop-target" /> : null}
      {editing && !map.elements.length ? <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-sm text-muted-foreground">Klicka på Knapp, Ruta, Linje eller Symbol ovanför, eller dra den hit.</p> : null}
    </div>
  </div>;

  if (!editing) return sheet;
  return <DndContext sensors={sensors} onDragStart={start} onDragMove={move} onDragEnd={end} onDragCancel={() => setDrag(null)}>
    {toolbar}
    <div className="@container mt-4"><div className="grid items-start gap-4 @3xl:grid-cols-[minmax(0,1fr)_17rem]" data-testid="image-map-layout">{sheet}{beside}</div></div>
    <DragOverlay dropAnimation={null}>{drag?.kind === "new" ? <div className="rounded-lg border bg-card px-3 py-2 text-sm font-medium shadow-lg">{ELEMENT_LABEL[drag.type]}</div> : null}</DragOverlay>
  </DndContext>;
}

// ---------- The elements' look (the same in both modes) ----------

/**
 * The calm ring of a linked element under the pointer or the keyboard's focus (the `group` is the element's button). Set on the
 * element's own shape – the pill, the area's box, the symbol's badge – so it follows its form.
 */
const LIVE_RING = "group-hover:ring-2 group-hover:ring-primary group-hover:ring-offset-2 group-hover:ring-offset-card group-focus-visible:ring-2 group-focus-visible:ring-primary group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-card";

function Face({ element, targets, rounds, size, hasMap, live }: { element: MapElement; targets: readonly TargetPart[]; rounds: readonly RoundPoint[]; size: { w: number; h: number }; hasMap: boolean; live: boolean }) {
  const text = elementText(element, targets);
  if (element.type === "line") return null;
  const missing = targetMissing(element.target, targets);
  if (element.type === "area") return <span className={cn("block size-full rounded-md border-2 bg-primary/10 transition-colors", missing ? "border-dashed border-destructive bg-destructive/10" : "border-primary/60",
    live && !missing && "group-hover:border-primary group-hover:bg-primary/15 group-focus-visible:border-primary group-focus-visible:bg-primary/15")}>
    <span className={cn("absolute left-1 top-1 inline-flex max-w-[calc(100%-0.5rem)] items-center gap-1 truncate rounded bg-card/90 px-1.5 py-0.5 text-xs font-medium", missing && "text-danger")}>
      {missing ? <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" /> : null}<span className="truncate">{text}</span>{hasMap ? <MapMark /> : null}
    </span>
  </span>;
  if (element.type === "goto") {
    // Gå till: a shortcut, filled in the primary colour with a signpost (no arrow on a text button, 2026-10-24), so it never
    // reads as one of the things on the drawing.
    return <span className={cn("inline-flex max-w-52 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors",
      missing ? "border-destructive bg-card text-danger" : !element.target ? "border-dashed border-primary/60 bg-card text-primary" : "border-primary bg-primary text-primary-foreground",
      live && !missing && LIVE_RING)} style={size.w && size.w < 420 ? { fontSize: 11 } : undefined}>
      {missing ? <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" /> : <Signpost className="size-3.5 shrink-0" aria-hidden="true" />}<span className="truncate">{text}</span>
      {hasMap ? <MapMark className="-mr-1 ring-0 bg-primary-foreground text-primary" /> : null}
    </span>;
  }
  if (element.type === "button") {
    return <span className={cn("inline-flex max-w-48 items-center gap-1.5 whitespace-nowrap rounded-full border bg-card px-2.5 py-1 text-xs font-medium transition-colors", missing ? "border-destructive text-danger" : "border-primary/40",
      live && !missing && cn("group-hover:border-primary group-focus-visible:border-primary", LIVE_RING))}
      style={size.w && size.w < 420 ? { fontSize: 11 } : undefined}>
      <TargetIcon target={element.target} missing={missing} className={cn("size-3.5 shrink-0", !missing && "text-primary")} /><span className="truncate">{text}</span>
      {hasMap ? <MapMark className="-mr-1 ring-0" /> : null}
    </span>;
  }
  const round = element.target?.kind === "round" && !missing ? rounds.find((item) => item.id === (element.target as { id: string }).id) ?? null : null;
  // Larger and clearer than the prototype's (2026-12-05): 40 px, 36 px from 640 px down where the picture is small.
  return <span className="relative flex flex-col items-center">
    <span className={cn("relative block size-10 rounded-full", size.w && size.w < 640 && "size-9", live && LIVE_RING)}>
      <SymbolBadge kind={symbolOf(element.symbol)} missing={missing} className="size-full" />
      {round ? <span className={cn("absolute -right-0.5 -top-0.5 size-3 rounded-full ring-2 ring-card", indicatorBar(ROUND_STATUS[round.status].tone))} aria-hidden="true" data-testid="image-map-status" data-status={round.status} /> : null}
      {hasMap ? <MapMark className="absolute -bottom-1 -right-1" /> : null}
    </span>
    {element.label.trim() ? <span className="mt-0.5 max-w-32 truncate rounded bg-card/90 px-1 text-[11px] leading-4">{element.label.trim()}</span> : null}
  </span>;
}

/** Where an element sits: a button and a symbol by their centre, an area by its box, a line along its length (as a turned strip). */
function placement(element: MapElement, size: { w: number; h: number }): CSSProperties {
  if (element.type === "area") return { left: `${element.x}%`, top: `${element.y}%`, width: `${element.w}%`, height: `${element.h}%` };
  if (element.type === "line") {
    const dx = (element.x2 - element.x1) * size.w / 100;
    const dy = (element.y2 - element.y1) * size.h / 100;
    return { left: `${element.x1}%`, top: `${element.y1}%`, width: Math.max(8, Math.hypot(dx, dy)), height: 16, marginTop: -8, transform: `rotate(${Math.atan2(dy, dx)}rad)`, transformOrigin: "0 50%" };
  }
  return { left: `${element.x}%`, top: `${element.y}%`, transform: "translate(-50%, -50%)" };
}

function EditableElement({ element, targets, rounds, chosen, size, hasMap, onSelect, onKey }: {
  element: MapElement; targets: readonly TargetPart[]; rounds: readonly RoundPoint[]; chosen: boolean; size: { w: number; h: number }; hasMap: boolean; onSelect: () => void; onKey: (event: KeyboardEvent) => void;
}) {
  const { setNodeRef, attributes, listeners } = useDraggable({ id: handleId("move", element.id) });
  const name = `${ELEMENT_LABEL[element.type]}: ${elementText(element, targets)}`;
  return <div ref={setNodeRef} {...attributes} {...listeners} role="button" aria-pressed={chosen} aria-label={`${name}. Pilarna flyttar, Skift och pilarna ändrar storleken.`}
    tabIndex={0} onClick={onSelect} onFocus={onSelect} onKeyDown={onKey}
    className={cn("absolute cursor-grab touch-none rounded-md outline-none", chosen && element.type !== "line" && "ring-2 ring-primary ring-offset-2 ring-offset-background",
      element.type === "line" && "rounded-full hover:bg-primary/10", element.type === "line" && chosen && "bg-primary/15")}
    style={placement(element, size)} data-testid="image-map-element" data-element-type={element.type}>
    <Face element={element} targets={targets} rounds={rounds} size={size} hasMap={hasMap} live={false} />
  </div>;
}

function AreaCorner({ id, style }: { id: string; style: CSSProperties }) {
  const { setNodeRef, attributes, listeners } = useDraggable({ id: handleId("resize", id) });
  return <button type="button" ref={setNodeRef} {...attributes} {...listeners} aria-label="Ändra storlek" title="Dra för att ändra storlek"
    className="absolute z-10 flex size-6 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize items-center justify-center rounded-full border bg-card text-primary shadow touch-none" style={style} data-testid="image-map-resize">
    <MoveDiagonal2 className="size-3.5" aria-hidden="true" />
  </button>;
}

function EndHandle({ line, end }: { line: MapLine; end: "end1" | "end2" }) {
  const { setNodeRef, attributes, listeners } = useDraggable({ id: handleId(end, line.id) });
  const [x, y] = end === "end1" ? [line.x1, line.y1] : [line.x2, line.y2];
  return <button type="button" ref={setNodeRef} {...attributes} {...listeners} aria-label={end === "end1" ? "Flytta linjens början" : "Flytta linjens slut"}
    className="absolute z-10 size-4 -translate-x-1/2 -translate-y-1/2 cursor-move rounded-full border-2 border-primary bg-card touch-none" style={{ left: `${x}%`, top: `${y}%` }} data-testid="image-map-line-end" />;
}

/**
 * The small label under the pointer and the keyboard's focus: where the click leads. Above the element, below it near the top of
 * the picture (the frame cuts what is outside); inside an area, at its foot.
 */
function WhereTo({ text, element }: { text: string; element: Exclude<MapElement, MapLine> }) {
  const where = element.type === "area" ? "bottom-1.5 left-1/2 -translate-x-1/2" : element.y < 18 ? "top-full mt-2 left-1/2 -translate-x-1/2" : "bottom-full mb-2 left-1/2 -translate-x-1/2";
  return <span aria-hidden="true" className={cn("pointer-events-none absolute z-20 max-w-56 truncate whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-xs font-medium text-popover-foreground opacity-0 shadow-sm transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100", where)}
    data-testid="image-map-where-to">{text}</span>;
}

/**
 * The mark on the element that is the node whose own tab shows this map: a ring round it that pulses gently – a small symbol or
 * button sends out a ring, an area (often large) only breathes – and stands still when the person has asked for less motion.
 */
function Highlight({ area }: { area: boolean }) {
  const shape = area ? "rounded-lg" : "rounded-full";
  return <span aria-hidden="true" className="pointer-events-none absolute -inset-2" data-testid="image-map-highlight">
    <span className={cn("absolute inset-0 border-[3px] border-primary", shape, area && "motion-safe:animate-pulse")} />
    {area ? null : <span className={cn("absolute inset-0 border-2 border-primary motion-safe:animate-ping", shape)} />}
  </span>;
}

/** "2026-12-03" as "3 dec 2026" (Swedish). */
const dayText = (day: string) => {
  const date = new Date(`${day}T12:00:00`);
  return Number.isNaN(date.getTime()) ? day : date.toLocaleDateString("sv-SE", { day: "numeric", month: "short", year: "numeric" });
};

/** To look: a linked element is a button that opens its place or part (on its map when it has one) or the store; a driftrond opens a popover with its latest status. */
function LinkElement({ element, targets, rounds, size, hasMap, highlighted, onFollow }: {
  element: MapElement; targets: readonly TargetPart[]; rounds: readonly RoundPoint[]; size: { w: number; h: number }; hasMap: boolean; highlighted: boolean; onFollow: (target: MapTarget) => void;
}) {
  if (element.type === "line") return null;
  const missing = targetMissing(element.target, targets);
  const text = elementText(element, targets);
  const style = placement(element, size);
  const target = element.target;
  const mark = highlighted ? <Highlight area={element.type === "area"} /> : null;
  const round = target?.kind === "round" ? rounds.find((item) => item.id === target.id) ?? null : null;
  if (!target || missing || (target.kind === "round" && !round)) return <div className="absolute" style={style} title={missing ? `${text}: ${MISSING_TEXT.toLowerCase()}` : `${text}: inget mål valt`} data-testid="image-map-element" data-element-type={element.type} data-missing={missing || undefined}>
    <Face element={element} targets={targets} rounds={rounds} size={size} hasMap={false} live={false} />{mark}
  </div>;
  const look = "group absolute cursor-pointer rounded-md text-left outline-none";
  if (round) {
    const status = ROUND_STATUS[round.status];
    return <Popover.Root>
      <Popover.Trigger asChild><button type="button" className={look} style={style} aria-label={`Driftronden ${round.title}: ${status.label}`} data-testid="image-map-element" data-element-type={element.type}>
        <Face element={element} targets={targets} rounds={rounds} size={size} hasMap={false} live /><WhereTo text={`Visa driftronden ${round.title}`} element={element} />{mark}
      </button></Popover.Trigger>
      <Popover.Portal><Popover.Content side="top" sideOffset={8} collisionPadding={16} className="z-50 w-[min(18rem,calc(100vw-2rem))] space-y-2 rounded-xl border bg-popover p-3 text-sm text-popover-foreground shadow-lg" data-testid="image-map-round-popover">
        <p className="text-xs text-muted-foreground">Driftrond</p>
        <p className="font-medium">{round.title}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className={indicatorBadge(status.tone)}>{status.label}</Badge>
          <span className="text-xs text-muted-foreground">{round.day ? `Senast ${dayText(round.day)}` : "Inte gjord än"}</span>
        </div>
      </Popover.Content></Popover.Portal>
    </Popover.Root>;
  }
  const name = targetName(target, targets) ?? text;
  const whereTo = target.kind !== "store" && hasMap ? `Öppna kartan för ${name}` : `Öppna ${name}`;
  return <button type="button" className={look} style={style} onClick={() => onFollow(target)} aria-label={text === name ? whereTo : `${text}: ${whereTo.charAt(0).toLowerCase()}${whereTo.slice(1)}`}
    data-testid="image-map-element" data-element-type={element.type} data-has-map={hasMap || undefined}>
    <Face element={element} targets={targets} rounds={rounds} size={size} hasMap={hasMap} live /><WhereTo text={whereTo} element={element} />{mark}
  </button>;
}
