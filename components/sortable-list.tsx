"use client";

import { useLayoutEffect, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type Announcements, type DragEndEvent, type Modifier } from "@dnd-kit/core";
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy, type SortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { useCanvasZoom } from "@/components/true-width";
import { cn } from "@/lib/utils";

/**
 * Dra och släpp i en lista (#84, 2026-12-18: "överallt" där Flytta upp/Flytta ned fanns). One shared pattern, taken from
 * Hem in the app (components/native/home-edit.tsx) and a group's posts (features/schedule/post-groups.tsx):
 * - pointer events for mouse and finger alike, a few pixels before a drag starts so a tap is still a tap;
 * - the handle (`DragHandle`) lets the browser neither scroll nor swipe back while it moves (touch-none, data-no-edge-swipe);
 * - the handle is the only way to move an item (2026-12-20: "Ta bort pilarna man kan dra både med finger på padda, mobil,
 *   eller med musen på datorn"): there are no Flytta upp/Flytta ned buttons. Whoever does not drag reaches the handle with Tab
 *   and uses the keyboard (Mellanslag lyfter, piltangenterna flyttar, Mellanslag släpper, Escape avbryter); what happens is read
 *   aloud in Swedish, with the place in the list.
 * `onMove` gets the new order and where the item went from and to; the view saves it as it saved an arrow before.
 *
 * In an editor's preview (#84 resten, 2026-12-19: the website, the landing page's parts, cards and comparison rows, the
 * PDF templates, the self-inspection programme's sections) the same list is used on the blocks of the page itself: a block
 * carries the grip and the block follows the pointer (also on a scaled canvas, `useCanvasZoom`).
 */
export const SCREEN_READER_MOVE = { draggable: "Mellanslag lyfter och släpper. Piltangenter flyttar. Escape avbryter." };

/** No item makes room while one is dragged: on a page drawn by someone else (a PDF) only the dragged block and its place move. */
const stillStrategy: SortingStrategy = () => null;
const STRATEGIES: Record<"list" | "grid" | "still", SortingStrategy> = { list: verticalListSortingStrategy, grid: rectSortingStrategy, still: stillStrategy };

/** A row of a framed list moves up and down only, and at most half of it past the list's edge: every place can be reached and the row is never lost. */
const insideFrame: Modifier = ({ transform, draggingNodeRect: row, containerNodeRect: frame }) => {
  if (!row || !frame) return { ...transform, x: 0 };
  const middle = row.top + row.height / 2;
  return { ...transform, x: 0, y: Math.round(Math.min(frame.top + frame.height - middle, Math.max(frame.top - middle, transform.y))) };
};
const FRAME_MODIFIERS = [insideFrame];

type SortableListProps<K extends string> = {
  /** A stable id per list on the page (dnd-kit's own ids must not change between server and client). */
  id: string;
  /** The items' keys, in order. */
  items: readonly K[];
  /** What the item is called when read aloud. */
  name: (key: K) => string;
  /** `still`: the others stay where they are and the place it lands on is marked (`over` in useSortableItem). */
  strategy?: "list" | "grid" | "still";
  disabled?: boolean;
  onMove: (next: K[], from: number, to: number) => void;
  children: ReactNode;
};
export function SortableList<K extends string>({ id, items, name, strategy = "list", disabled = false, onMove, children, framed = false }: SortableListProps<K> & { /** Set by `SortableRows`. */ framed?: boolean }) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const label = (value: string | number) => name(value as K);
  const place = (value: string | number) => `plats ${items.indexOf(value as K) + 1} av ${items.length}`;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Lyfte ${label(active.id)}.`,
    onDragOver: ({ active, over }) => over ? `${label(active.id)} är på ${place(over.id)}.` : `${label(active.id)} är inte på någon plats.`,
    onDragEnd: ({ active, over }) => over ? `${label(active.id)} släpptes på ${place(over.id)}.` : `${label(active.id)} släpptes.`,
    onDragCancel: ({ active }) => `Flytten av ${label(active.id)} avbröts.`,
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = items.indexOf(active.id as K);
    const to = items.indexOf(over.id as K);
    if (from >= 0 && to >= 0) onMove(arrayMove([...items], from, to), from, to);
  };
  return <DndContext id={id} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} modifiers={framed ? FRAME_MODIFIERS : undefined}
    accessibility={{ announcements, screenReaderInstructions: SCREEN_READER_MOVE }}>
    <SortableContext items={[...items]} disabled={disabled} strategy={STRATEGIES[strategy]}>{children}</SortableContext>
  </DndContext>;
}

/**
 * A `SortableList` drawn as rows in one frame with a thin line between them (Tidstyper, Riskfrågor, an article list, the landing page's
 * lists). Use it instead of a frame of one's own (`divide-y rounded-lg border`) around the list: dnd-kit's texts for screen readers
 * are elements too, so `divide-y` gave the last row a second line beside the frame's, and the rows' square corners covered the
 * frame's round ones (2026-12-21: "suddiga linjer"). Here those texts stand outside the list, every row has its own lines
 * (one pixel over its neighbour's and the frame's, so there is always exactly one, also while a row is dragged) and the frame
 * cuts the corners (`.sortable-rows` in app/globals.css).
 */
export function SortableRows<K extends string>({ as: Tag = "ul", className, testId, children, ...list }: SortableListProps<K> & { as?: "ul" | "ol"; className?: string; testId?: string }) {
  return <div className="min-w-0"><SortableList {...list} framed><Tag className={cn("sortable-rows", className)} data-testid={testId}>{children}</Tag></SortableList></div>;
}

export type SortableHandle = HTMLAttributes<HTMLElement> & { ref: (element: HTMLElement | null) => void; "data-no-edge-swipe": string };

/** One movable item: the ref for the item, the moving style, whether it is dragged and the handle's props. */
export function useSortableItem(id: string, { disabled = false, roleDescription = "flyttbar rad" }: { disabled?: boolean; roleDescription?: string } = {}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging, isOver, active } = useSortable({ id, disabled, attributes: { roleDescription } });
  // On a scaled canvas (TrueWidth) the movement is in the screen's pixels; the item is drawn in the canvas's own.
  const zoom = useCanvasZoom();
  const moved = transform && zoom !== 1 ? { ...transform, x: transform.x / zoom, y: transform.y / zoom } : transform;
  const style: CSSProperties = { transform: CSS.Translate.toString(moved), transition };
  return {
    itemRef: setNodeRef,
    style,
    dragging: isDragging,
    /** Another item is dragged over this one (the place it lands on with the `still` strategy). */
    over: isOver && Boolean(active) && !isDragging,
    /** The classes for the item while it is dragged: over the others, a shade lighter. */
    draggingClass: isDragging ? "relative z-10 opacity-80 shadow-sm" : "",
    handle: { ref: setActivatorNodeRef, "data-no-edge-swipe": "", ...attributes, ...listeners } as SortableHandle,
  };
}
export type SortableItemState = ReturnType<typeof useSortableItem>;

/** The grip before a row: drag it, or reach it with Tab and use the keyboard. */
export function DragHandle({ handle, label, disabled = false, className, style, testId }: { handle: SortableHandle; label: string; disabled?: boolean; className?: string; style?: CSSProperties; testId?: string }) {
  const { ref, ...props } = handle;
  return <span ref={ref} {...props} aria-label={label} title="Dra för att flytta" data-testid={testId} style={style}
    className={cn("native-movable flex min-h-9 w-7 shrink-0 touch-none select-none items-center justify-center rounded-md text-muted-foreground",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      disabled ? "cursor-default opacity-40" : "cursor-grab hover:bg-secondary hover:text-foreground active:cursor-grabbing", className)}>
    <GripVertical className="size-4" aria-hidden="true" />
  </span>;
}

/**
 * A row of a `SortableList` that draws its own content: `children` gets the handle's props (for `DragHandle`) and whether the row
 * is dragged. The row is a list item (`li`) unless `as` says otherwise.
 */
export function SortableItem({ id, as: Tag = "li", disabled = false, roleDescription, className, style, testId, children }: {
  id: string;
  as?: "li" | "div";
  disabled?: boolean;
  roleDescription?: string;
  className?: string;
  style?: CSSProperties;
  testId?: string;
  children: (handle: SortableHandle, dragging: boolean) => ReactNode;
}) {
  const { itemRef, style: moving, dragging, draggingClass, handle } = useSortableItem(id, { disabled, roleDescription });
  return <Tag ref={itemRef} style={{ ...style, ...moving }} className={cn(className, draggingClass)} data-dragging={dragging ? "" : undefined} data-testid={testId}>
    {children(handle, dragging)}
  </Tag>;
}

/**
 * A movable block whose element someone else draws (a block on an editor's canvas, a part of a document): `children` gets the ref,
 * the moving style and the handle, and puts them where they belong.
 */
export function Sortable({ id, disabled = false, roleDescription = "flyttbart block", children }: { id: string; disabled?: boolean; roleDescription?: string; children: (item: SortableItemState) => ReactNode }) {
  return <>{children(useSortableItem(id, { disabled, roleDescription }))}</>;
}

/**
 * The grip of the selected block on a canvas whose html is the site's own (Min webbsida): it stands in a layer over the canvas
 * (`layer`, a positioned element that holds the page), beside the block's top left corner, so the site's elements get nothing
 * added. It moves with the block while it is dragged (`style`, the block's moving style).
 */
export function CanvasDragHandle({ handle, target, layer, label, style, testId }: { handle: SortableHandle; target: HTMLElement | null; layer: HTMLElement | null; label: string; style?: CSSProperties; testId?: string }) {
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  // Measured after every drawing (a block above may have grown or moved) and when the block or the page changes size; the layer may be zoomed.
  useLayoutEffect(() => {
    if (!target || !layer) return;
    const measure = () => {
      const box = target.getBoundingClientRect();
      const room = layer.getBoundingClientRect();
      const zoom = layer.offsetWidth ? room.width / layer.offsetWidth : 1;
      const next = { left: Math.max(0, Math.round((box.left - room.left) / zoom) - 34), top: Math.max(0, Math.round((box.top - room.top) / zoom)) };
      setPlace((before) => before && before.left === next.left && before.top === next.top ? before : next);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    observer.observe(layer);
    return () => observer.disconnect();
  });
  if (!layer || !place) return null;
  // The grip lies outside the block in the page: a click on it (also the one after a drop) must not reach what holds the block,
  // which would select the block around it or nothing.
  return createPortal(<DragHandle handle={{ ...handle, onClick: (event) => event.stopPropagation() }} label={label} testId={testId} style={{ position: "absolute", left: place.left, top: place.top, ...style }}
    className="pointer-events-auto z-20 border bg-card shadow-sm" />, layer);
}
