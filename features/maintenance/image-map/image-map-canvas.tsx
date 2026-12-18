"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent as ReactDragEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { DndContext, DragOverlay, PointerSensor, useDraggable, useSensor, useSensors, type DragEndEvent, type DragMoveEvent, type DragStartEvent } from "@dnd-kit/core";
import { Popover } from "radix-ui";
import {
  BringToFront, CircleHelp, ClipboardCheck, ClipboardPaste, Cog, Copy, CopyPlus, FlipHorizontal2, FlipVertical2, Layers, Link2, Map as MapIcon, MapPin, Maximize, Minus, Move, MoveDiagonal2, Pencil, PictureInPicture2, Plus,
  RotateCw, ScanSearch, Scissors, SendToBack, SquareDashedMousePointer, Trash2, TriangleAlert, Warehouse,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { IconButton } from "@/components/ui/icon-button";
import { EditorContextMenu, EditorWorkspace, type EditorContextGroup } from "@/components/editor-workspace";
import { indicatorBadge, indicatorBar } from "@/features/workflow/indicator-tone";
import { cn } from "@/lib/utils";
import {
  ELEMENT_LABEL, elementText, MISSING_TEXT, movedElement, ROUND_STATUS, targetMissing, targetName, targetsFor,
  type ElementType, type Handle, type ImageMap, type LineStyle, type MapElement, type MapLine, type MapTarget, type RoundPoint, type TargetPart,
} from "@/lib/maintenance/image-map";
import {
  angleOf, clampOpening, cornersOf, distance, DEFAULT_WALL_MM, emptyPlan, formatAngle, formatMm, moveJoint, moveWall, nearestWall, newPlanId, openingOnWall, parseDrawInput, pointAtAngle, pointAtLength, projectOnWall,
  scaleBar, sheetOf, SNAP_LABEL, snapPoint, type FloorPlan, type Opening, type OpeningKind, type Point, type Snap,
} from "@/lib/maintenance/floor-plan";
import { itemsInBox, moveSelection, selectionBounds, type Turn } from "@/lib/maintenance/map-selection";
import { PlanLayer, type PlanPreview } from "./plan-layer";
import { SampleDrawing } from "./sample-plan";
import { GotoIcon, SymbolBadge } from "./symbols";
import { useMapView, worldIn } from "./use-map-view";

/** A line's colour by its kind (Rör, Kabel, Annat). */
export const LINE_STROKE: Record<LineStyle, string> = { pipe: "stroke-sky-600 dark:stroke-sky-400", cable: "stroke-amber-600 dark:stroke-amber-400", other: "stroke-muted-foreground" };

/**
 * Bildkartans verktyg (2026-12-07): Markera (V), Vägg (W), Dörr (D), Port (P), Fönster (F), Text (T) for a room name, Symbol (S), Sätt
 * skala and – since 2026-12-10 – Mät (M). Knapp, Ruta, Linje and Gå till are added from the ribbon (a click puts one in the middle, or
 * drag it to its place).
 */
export type MapTool = "select" | "wall" | "door" | "gate" | "window" | "text" | "symbol" | "scale" | "measure";
export const TOOL_KEYS: Record<string, MapTool> = { v: "select", w: "wall", d: "door", p: "gate", f: "window", t: "text", s: "symbol", m: "measure" };
/**
 * What the editor does to the marked things (2026-12-10: "fler CAD-funktioner", the right-click menu). The tab owns the map,
 * so it does them; the canvas calls them from the keyboard and from the menu, the ribbon from its buttons. "The marked" is the
 * several marked, or the one chosen.
 */
export type MapActions = {
  copy: () => void;
  /** Klistra in: at a point of the sheet (per cent) when the menu was opened there, else a step beside the original. */
  paste: (at?: { x: number; y: number } | null) => void;
  canPaste: boolean;
  duplicate: () => void;
  turn: (how: Turn) => void;
  order: (where: "front" | "back") => void;
  selectAll: () => void;
  remove: () => void;
  /** The marked moved by whole millimetres (the arrow keys). */
  nudge: (dxMm: number, dyMm: number) => void;
  /** Redigera: the first field of the chosen thing's settings. Koppla till: its target chooser. */
  edit: () => void;
  link: () => void;
  splitWall: (wallId: string, at: Point) => void;
};
/** How the pointer is helped while drawing (kept while the editor is open, not saved): Fäst, Räta vinklar, Rutnät. */
export type DrawAids = { snap: boolean; ortho: boolean; grid: boolean };
export const DEFAULT_AIDS: DrawAids = { snap: true, ortho: true, grid: true };
/** What is shown (2026-12-07: a busy plan stays readable): the drawn plan, the symbols, the Gå till buttons. Not saved. */
export type MapLayers = { plan: boolean; symbols: boolean; gotos: boolean };
export const ALL_LAYERS: MapLayers = { plan: true, symbols: true, gotos: true };
/**
 * A place, machine or part dragged from Underhåll's tree onto the map (2026-12-07): the tree puts it in the drag's data under
 * its own type, so the map knows already while dragging whether a symbol can take it (only a machine or part links a symbol).
 */
export const MAP_NODE_MIME = { part: "application/x-workflow-map-part", place: "application/x-workflow-map-place" } as const;
export type DroppedNode = { kind: "part" | "place"; id: string; name: string; partType: string };

/**
 * Bildkarta: the picture with its elements, to look at (a click follows the link) or to arrange (Redigera).
 *
 * Zoom and pan (./use-map-view.ts): the sheet – the picture, the drawn plan and the elements – lies in one world box moved by a
 * transform; buttons and symbols keep their size on the screen at any zoom. The wheel, two fingers and the buttons zoom, Visa allt
 * shows the whole sheet; dragging an empty spot pans when looking. While editing (Ritläget, 2026-12-10) a mouse drag on an empty spot
 * draws the box that marks, and the middle button or Space + drag pans (a finger still pans by dragging an empty spot).
 *
 * The arranging follows the board editor's canvas (features/boards/board-canvas.tsx): dnd-kit with the same pointer sensor (5 px
 * before a drag begins, so a click still selects), a draggable id per handle ("move", "resize" and here the line's two ends), the
 * resize corner with MoveDiagonal2, a dashed drop target while a new element is dragged from the ribbon (`newDragId`), and the same
 * keys: arrows move, Skift + pil changes the size (a line: its second end), Delete removes and Esc lets go. The drawn plan (walls,
 * doors, gates, room names; lib/maintenance/floor-plan.ts) has its own pointer handling here: draw, snap, select and drag.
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

/** A pointer gesture on the map itself (not on an element: those are dnd-kit's). */
type Gesture =
  | { kind: "pan"; lastX: number; lastY: number; moved: boolean; deselect: boolean }
  | { kind: "pinch"; distance: number; midX: number; midY: number }
  | { kind: "joint"; from: Point; other: Point; startX: number; startY: number }
  | { kind: "wall"; id: string; start: Point; startX: number; startY: number }
  | { kind: "opening"; id: string; startX: number; startY: number }
  | { kind: "room"; id: string; startX: number; startY: number }
  /**
   * A drag on an empty spot with the mouse (or Skift + drag with anything): a box that marks – to the right what lies wholly in it,
   * to the left also what it crosses. `add` (Skift): added to what is marked already.
   */
  | { kind: "box"; startX: number; startY: number; add: boolean }
  /** Several marked things dragged together (from one of their walls, doors or names). */
  | { kind: "group"; start: Point; startX: number; startY: number };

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

export function ImageMapCanvas({ map, backgroundUrl, targets, everything = targets, rounds = [], editing, selected, highlight = null, withMap = () => false, alertOf = () => null, onSelect, onElements, onRemove, onAddAt, onFollow, onAspect,
  tool = "select", onTool = () => undefined, onPlan = () => undefined, onNodeDrop, onMeasured, multi = [], onToggle = () => undefined, onBox = () => undefined, onMoveSelection = () => undefined, toolbar, beside, actions, placement = "window", host, workspaceLabel = "Bildkartans ritläge", sheetKey = "" }: {
  map: ImageMap;
  /** The picture's address; null for the built-in drawing, the drawn plan alone, or a picture that is no longer there. */
  backgroundUrl: string | null;
  /** What this map may point at: the places, machines and parts in its owner's subtree, and its driftronder. */
  targets: readonly TargetPart[];
  /** The driftronder done there, with their status (a symbol pointing at one shows it). */
  rounds?: readonly RoundPoint[];
  /** What a Gå till may point at: the whole tree. */
  everything?: readonly TargetPart[];
  editing: boolean;
  /** The chosen element, wall, door, gate or room name (their ids never collide). */
  selected: string | null;
  /** An element to mark (the node whose own tab shows this map, 2026-12-05). */
  highlight?: string | null;
  /** Whether a target has a map of its own (the element then carries the map mark and its label says "Öppna kartan för …"). */
  withMap?: (target: MapTarget) => boolean;
  /** What is wrong on a linked machine (Felanmäld, Ur drift, Service snart): a small dot on its symbol. */
  alertOf?: (target: MapTarget) => "danger" | "warning" | null;
  onSelect: (id: string | null) => void;
  onElements: (elements: MapElement[]) => void;
  onRemove: (id: string) => void;
  /** An element type dropped from the ribbon (or placed with the Symbol tool) at (x, y) per cent. */
  onAddAt: (type: ElementType, x: number, y: number) => void;
  /** A button, area or symbol clicked to look: open its place, part or the store (a round point opens its own popover). */
  onFollow: (target: MapTarget) => void;
  /** The background's real proportions, once the picture is loaded. */
  onAspect: (aspect: number) => void;
  tool?: MapTool;
  onTool?: (tool: MapTool) => void;
  /** A change of the drawn plan (one step of Ångra). */
  onPlan?: (plan: FloorPlan) => void;
  /** A node from the tree dropped at (x, y) per cent, on a symbol (its id) or on an empty spot. */
  onNodeDrop?: (node: DroppedNode, at: { x: number; y: number }, symbolId: string | null) => void;
  /** Sätt skala: the two points (per cent) and their distance in mm on the current scale. */
  onMeasured?: (a: Point, b: Point, currentMm: number) => void;
  /**
   * Markera flera (2026-12-07): the marked things when more than one (Skift + klick, or Skift + dra a box), moved, removed,
   * aligned and spread together.
   */
  multi?: readonly string[];
  onToggle?: (id: string) => void;
  /** What a box marked; `add` (Skift): added to what was marked. */
  onBox?: (ids: string[], add: boolean) => void;
  /** The marked things (the several, or the one chosen) moved by (dx, dy) per cent of the sheet (one step of Ångra). */
  onMoveSelection?: (dx: number, dy: number) => void;
  /** Ritläget's bar (components/editor-ribbon.tsx, variant workspace) and the cards beside the surface. */
  toolbar?: ReactNode;
  beside?: ReactNode;
  /** Where Ritläget stands (components/editor-workspace.tsx): in the page (in `host`) or filling the window. */
  placement?: "window" | "page";
  host?: HTMLElement | null;
  /** Kopiera, klistra in, rotera … on the marked things (the keys and the right-click menu). */
  actions?: MapActions;
  workspaceLabel?: string;
  /** Which sheet of the map this is (the floor) while editing: when it changes, what was being drawn is let go. */
  sheetKey?: string;
}) {
  const viewport = useRef<HTMLDivElement | null>(null);
  /** The box round the picture when looking: a wheel on its row of controls is the page's. */
  const card = useRef<HTMLDivElement | null>(null);
  const frame = useRef<HTMLDivElement | null>(null);
  /** The viewport's size; while editing it is the whole drawing surface of Ritläget and the sheet lies whole inside it. */
  const [port, setPort] = useState({ w: 0, h: 0 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [layers, setLayers] = useState<MapLayers>(ALL_LAYERS);
  const [aids, setAids] = useState<DrawAids>(DEFAULT_AIDS);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setPort({ w: entry.contentRect.width, h: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  /** The sheet's own box at zoom 1 (the "world"): the viewport when looking, the largest box of the sheet's shape inside it when editing. */
  const size = useMemo(() => editing ? worldIn(port, map.aspect || 1.6) : port, [editing, port, map.aspect]);
  const { view, zoomBy, zoomAt, fit, panBy, toWorld, centerAt, showBox } = useMapView(viewport, port, editing, editing ? undefined : card, editing ? size : undefined);
  /** Översiktskarta (2026-12-07): a small copy of the whole sheet with the part in view, for large halls. Not saved. */
  const [mini, setMini] = useState(false);

  // ---------- the plan and its measures ----------
  const plan = useMemo(() => map.plan ?? emptyPlan(null), [map.plan]);
  const sheet = sheetOf(plan, map.aspect);
  const mmPerWorldPx = size.w ? sheet.width / size.w : 1;
  /** mm per screen pixel now. */
  const pxMm = mmPerWorldPx / view.z;
  const scaleKnown = map.background.kind === "plan" || plan.mmPerWidth !== null;
  const hasPlan = plan.walls.length > 0 || plan.rooms.length > 0;
  const showPlan = layers.plan || !hasPlan;
  const toPercent = (point: Point) => ({ x: Math.round(point.x / sheet.width * 1000) / 10, y: Math.round(point.y / sheet.height * 1000) / 10 });
  const pointerMm = (clientX: number, clientY: number): Point => { const world = toWorld(clientX, clientY); return { x: world.x * mmPerWorldPx, y: world.y * mmPerWorldPx }; };
  const inSheet = (point: Point): Point => ({ x: Math.min(sheet.width, Math.max(0, point.x)), y: Math.min(sheet.height, Math.max(0, point.y)) });

  const [draft, setDraft] = useState<FloorPlan | null>(null);
  const [dragSnap, setDragSnap] = useState<Snap | null>(null);
  /** The pointer while a drawing tool is chosen: where (mm), Alt (no help at all) and Skift (right angles for this stretch). */
  const [hover, setHover] = useState<{ at: Point; free: boolean; shift: boolean } | null>(null);
  const [chain, setChain] = useState<{ start: Point; last: Point } | null>(null);
  const [typed, setTyped] = useState("");
  const [measureFrom, setMeasureFrom] = useState<Point | null>(null);
  /** Mät: the stretch measured last, left on the sheet until the next one or Esc. Never saved. */
  const [measuredLine, setMeasuredLine] = useState<{ from: Point; to: Point } | null>(null);
  const [dropHover, setDropHover] = useState<{ symbolId: string | null } | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  /** The box being drawn (viewport pixels) and the marked things' move while dragged (per cent). */
  const [box, setBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [groupMove, setGroupMove] = useState<{ dx: number; dy: number } | null>(null);
  /** Flytta (the right-click menu): the marked follow the pointer from this point (mm) until the next click; Esc lets go. */
  const [moving, setMoving] = useState<Point | null>(null);
  /** Where the right-click menu was opened: the point (mm and per cent) and the wall under it, for Klistra in här and Dela väggen här. */
  const [menuAt, setMenuAt] = useState<{ mm: Point; percent: Point; onItem: boolean; wallId: string | null } | null>(null);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  /** The menu was asked for with the keyboard (the menu key, Skift+F10): it then belongs to the marked things, wherever the pointer is. */
  const menuFromKeys = useRef(false);
  const marked = useMemo(() => new Set(multi), [multi]);
  /** What an action or a move applies to: the several marked, or the one chosen. */
  const active = useMemo(() => new Set(multi.length ? multi : selected ? [selected] : []), [multi, selected]);
  const gesture = useRef<Gesture | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const shownPlan = draft ?? plan;
  /** The pointer's place and what is being measured, written straight to the status row (no redraw of the sheet per mouse move). */
  const readout = useRef<HTMLSpanElement | null>(null);

  // A new tool or leaving the editor ends what was being drawn.
  const [toolSeen, setToolSeen] = useState(tool);
  if (toolSeen !== tool) { setToolSeen(tool); setChain(null); setTyped(""); setMeasureFrom(null); setMeasuredLine(null); setMoving(null); setGroupMove(null); setDraft(null); }
  // Another floor: what was being drawn, measured or moved on the old one is let go. The view, the layers and the helps stay, and
  // Ritläget itself is not drawn anew (the bar and the cards keep their place and the keyboard's focus).
  const [sheetSeen, setSheetSeen] = useState(sheetKey);
  if (sheetSeen !== sheetKey) {
    setSheetSeen(sheetKey); setChain(null); setTyped(""); setMeasureFrom(null); setMeasuredLine(null); setMoving(null); setGroupMove(null); setDraft(null);
    setDragSnap(null); setHover(null); setBox(null); setMenuAt(null); setDrag(null); setDropHover(null);
  }

  /**
   * Where a point lands (lib/maintenance/floor-plan.ts snapPoint): corners, the middle of a wall and a point on a wall while Fäst is
   * on; right angles (0°, 45°, 90° from the last corner) while Räta vinklar is on or Skift is held; the 100 mm grid; Alt: no help.
   */
  const snapFor = (at: Point, from: Point | null, keys: { free: boolean; shift?: boolean }, except?: Point) => {
    const walls = except ? plan.walls.filter((wall) => !(distance({ x: wall.x1, y: wall.y1 }, except) <= 1 || distance({ x: wall.x2, y: wall.y2 }, except) <= 1)) : plan.walls;
    const snap = snapPoint(at, { corners: cornersOf(plan, except), walls: showPlan ? walls : [], from, tolerance: 10 * pxMm, free: keys.free, ortho: aids.ortho || Boolean(keys.shift), objects: aids.snap });
    return { ...snap, point: inSheet(snap.point) };
  };
  const addWall = (from: Point, to: Point) => onPlan({ ...plan, walls: [...plan.walls, { id: newPlanId("w"), x1: from.x, y1: from.y, x2: to.x, y2: to.y, thickness: DEFAULT_WALL_MM }] });
  /** Vägg: a click begins a wall or ends it at a new corner (the next wall goes on from there); back at the first corner the ring closes. */
  const wallClick = (point: Point) => {
    if (!chain) { setChain({ start: point, last: point }); return; }
    if (distance(point, chain.last) < 1) return;
    addWall(chain.last, point);
    setTyped("");
    setChain(distance(point, chain.start) < 1 ? null : { ...chain, last: point });
  };
  const openingPreview = (at: Point, kind: OpeningKind): { wall: (typeof plan.walls)[number]; opening: Opening } | null => {
    const wall = nearestWall(plan, at, 12 * pxMm);
    return wall ? { wall, opening: openingOnWall(wall, at, kind, "preview") } : null;
  };

  /** The plan item under the pointer, for Markera. */
  const hitPlan = (at: Point, clientX: number, clientY: number): Gesture | null => {
    if (!showPlan) return null;
    const chosenWall = plan.walls.find((wall) => wall.id === selected);
    if (chosenWall) for (const [end, other] of [[{ x: chosenWall.x1, y: chosenWall.y1 }, { x: chosenWall.x2, y: chosenWall.y2 }], [{ x: chosenWall.x2, y: chosenWall.y2 }, { x: chosenWall.x1, y: chosenWall.y1 }]] as const)
      if (distance(end, at) <= 10 * pxMm) return { kind: "joint", from: end, other, startX: clientX, startY: clientY };
    for (const opening of plan.openings) {
      const wall = plan.walls.find((item) => item.id === opening.wallId);
      if (!wall) continue;
      const hit = projectOnWall(wall, at);
      if (hit.distance <= wall.thickness / 2 + 8 * pxMm && Math.abs(hit.offset - opening.offset) <= opening.width / 2) return { kind: "opening", id: opening.id, startX: clientX, startY: clientY };
    }
    const room = plan.rooms.find((item) => distance(item, { x: at.x, y: at.y + 4 * pxMm }) <= 22 * pxMm);
    if (room) return { kind: "room", id: room.id, startX: clientX, startY: clientY };
    const wall = nearestWall(plan, at, 8 * pxMm);
    return wall ? { kind: "wall", id: wall.id, start: at, startX: clientX, startY: clientY } : null;
  };

  /** Flytta: the marked moved from `moving` to the pointer, in whole steps of the grid (Alt: millimetres), as per cent of the sheet. */
  const moveTo = (at: Point, free: boolean) => {
    if (!moving) return null;
    const step = free ? 1 : 100;
    return { dx: Math.round((at.x - moving.x) / step) * step / sheet.width * 100, dy: Math.round((at.y - moving.y) / step) * step / sheet.height * 100 };
  };
  const swallowClick = useRef(false);
  /** Before anything on the surface hears the press: where it was (for the menu), and the click that ends Flytta. */
  const onPointerDownCapture = (event: ReactPointerEvent<HTMLDivElement>) => {
    lastPointer.current = { x: event.clientX, y: event.clientY };
    swallowClick.current = false;
    if (!editing || !moving || event.button !== 0) return;
    // Flytta ends with a click anywhere on the surface: the marked stay where they are shown, and the click chooses nothing else.
    const step = moveTo(pointerMm(event.clientX, event.clientY), event.altKey);
    if (step && (step.dx || step.dy)) onMoveSelection(step.dx, step.dy);
    setMoving(null); setGroupMove(null); setDraft(null);
    swallowClick.current = true;
    event.preventDefault();
    event.stopPropagation();
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    // A control on the surface keeps its own click. With a drawing tool chosen (Vägg, Dörr, Mät …) a thing on the drawing does
    // not: the click is the tool's, so a wall can start and a measure can be taken on a room, a button or a symbol too.
    const onItem = (event.target as Element).closest("[data-map-item]");
    if (onItem && !(editing && tool !== "select" && onItem.hasAttribute("data-element-id"))) return;
    // The right button is the menu's (the browser sends contextmenu); it starts nothing here.
    if (event.pointerType === "mouse" && event.button === 2) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const box = viewport.current!.getBoundingClientRect();
      gesture.current = { kind: "pinch", distance: Math.hypot(b.x - a.x, b.y - a.y), midX: (a.x + b.x) / 2 - box.left, midY: (a.y + b.y) / 2 - box.top };
      setDraft(null);
      return;
    }
    if (pointers.current.size > 2) return;
    // Looking: a finger at full size scrolls the page as before; zoomed in, or with a mouse, a drag pans.
    if (!editing) {
      if (event.pointerType !== "touch" || view.z > 1) { gesture.current = { kind: "pan", lastX: event.clientX, lastY: event.clientY, moved: false, deselect: false }; event.currentTarget.setPointerCapture(event.pointerId); }
      return;
    }
    if (event.button !== 0 && event.button !== 1) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (event.button === 1 || spaceDown) { event.preventDefault(); gesture.current = { kind: "pan", lastX: event.clientX, lastY: event.clientY, moved: false, deselect: false }; return; }
    const at = pointerMm(event.clientX, event.clientY);
    const free = event.altKey;
    if (tool === "select") {
      const hit = hitPlan(at, event.clientX, event.clientY);
      const hitId = hit && (hit.kind === "wall" || hit.kind === "opening" || hit.kind === "room") ? hit.id : null;
      if (hitId && event.shiftKey) { onToggle(hitId); return; }
      if (hitId && marked.has(hitId)) { gesture.current = { kind: "group", start: at, startX: event.clientX, startY: event.clientY }; return; }
      if (hit && hit.kind !== "pinch" && hit.kind !== "pan" && hit.kind !== "box" && hit.kind !== "group") { onSelect(hit.kind === "joint" ? selected : hit.id); gesture.current = hit; return; }
      // An empty spot: the mouse draws a box that marks (the middle button, Space + drag and the wheel move the view); a finger
      // or a pen pans as before, and Skift + drag draws the box with them too.
      if (event.shiftKey || event.pointerType === "mouse") { gesture.current = { kind: "box", startX: event.clientX, startY: event.clientY, add: event.shiftKey }; return; }
      gesture.current = { kind: "pan", lastX: event.clientX, lastY: event.clientY, moved: false, deselect: true };
      return;
    }
    if (tool === "wall") { wallClick(snapFor(at, chain?.last ?? null, { free, shift: event.shiftKey }).point); return; }
    if (tool === "measure") {
      // Skift measures straight across, down or at 45° from the first point; otherwise the stretch is free between what the points fasten on.
      const point = snapFor(at, event.shiftKey ? measureFrom : null, { free, shift: event.shiftKey }).point;
      if (!measureFrom) { setMeasureFrom(point); setMeasuredLine(null); return; }
      if (distance(point, measureFrom) >= 1) setMeasuredLine({ from: measureFrom, to: point });
      setMeasureFrom(null);
      return;
    }
    if (tool === "door" || tool === "gate" || tool === "window") {
      const found = openingPreview(at, tool);
      if (!found) return;
      const opening = { ...found.opening, id: newPlanId("o") };
      onPlan({ ...plan, openings: [...plan.openings, opening] });
      onSelect(opening.id);
      return;
    }
    if (tool === "text") {
      const point = inSheet({ x: Math.round(at.x), y: Math.round(at.y) });
      const room = { id: newPlanId("r"), name: "", x: point.x, y: point.y };
      onPlan({ ...plan, rooms: [...plan.rooms, room] });
      onSelect(room.id);
      onTool("select");
      return;
    }
    if (tool === "symbol") { const point = toPercent(inSheet(at)); onAddAt("symbol", point.x, point.y); return; }
    if (tool === "scale") {
      const point = inSheet(at);
      if (!measureFrom) { setMeasureFrom(point); return; }
      if (distance(point, measureFrom) * 1 / pxMm < 8) return;
      onMeasured?.(toPercent(measureFrom), toPercent(point), distance(point, measureFrom));
      setMeasureFrom(null);
    }
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const now = gesture.current;
    if (now?.kind === "pinch" && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const box = viewport.current!.getBoundingClientRect();
      const span = Math.hypot(b.x - a.x, b.y - a.y);
      const midX = (a.x + b.x) / 2 - box.left, midY = (a.y + b.y) / 2 - box.top;
      if (now.distance > 0) zoomAt(span / now.distance, midX, midY);
      panBy(midX - now.midX, midY - now.midY);
      gesture.current = { kind: "pinch", distance: span, midX, midY };
      return;
    }
    if (now?.kind === "pan") {
      const dx = event.clientX - now.lastX, dy = event.clientY - now.lastY;
      if (!now.moved && Math.hypot(dx, dy) < 3) return;
      panBy(dx, dy);
      gesture.current = { ...now, lastX: event.clientX, lastY: event.clientY, moved: true };
      return;
    }
    if (now?.kind === "box") {
      const rect = viewport.current!.getBoundingClientRect();
      setBox({ x1: now.startX - rect.left, y1: now.startY - rect.top, x2: event.clientX - rect.left, y2: event.clientY - rect.top });
      return;
    }
    const at = pointerMm(event.clientX, event.clientY);
    if (editing && readout.current) readout.current.textContent = `X ${formatMm(Math.min(sheet.width, Math.max(0, at.x)))} · Y ${formatMm(Math.min(sheet.height, Math.max(0, at.y)))}`;
    if (now?.kind === "group") {
      if (!groupMove && Math.hypot(event.clientX - now.startX, event.clientY - now.startY) < 4) return;
      const step = event.altKey ? 1 : 100;
      const dx = Math.round((at.x - now.start.x) / step) * step / sheet.width * 100, dy = Math.round((at.y - now.start.y) / step) * step / sheet.height * 100;
      setGroupMove({ dx, dy });
      setDraft(moveSelection({ ...map, plan }, multi, dx, dy).plan ?? null);
      return;
    }
    if (!now && moving) {
      const step = moveTo(at, event.altKey);
      if (step) { setGroupMove(step); setDraft(moveSelection({ ...map, plan }, [...active], step.dx, step.dy).plan ?? null); }
      return;
    }
    if (now && (now.kind === "joint" || now.kind === "wall" || now.kind === "opening" || now.kind === "room")) {
      if (!draft && Math.hypot(event.clientX - now.startX, event.clientY - now.startY) < 4) return;
      if (now.kind === "joint") {
        const snap = snapFor(at, now.other, { free: event.altKey, shift: event.shiftKey }, now.from);
        setDragSnap(snap);
        setDraft(moveJoint(plan, now.from, snap.point));
      } else if (now.kind === "wall") {
        const step = event.altKey ? 1 : 100;
        setDraft(moveWall(plan, now.id, Math.round((at.x - now.start.x) / step) * step, Math.round((at.y - now.start.y) / step) * step));
      } else if (now.kind === "opening") {
        setDraft({ ...plan, openings: plan.openings.map((opening) => {
          const wall = plan.walls.find((item) => item.id === opening.wallId);
          return opening.id === now.id && wall ? clampOpening({ ...opening, offset: Math.round(projectOnWall(wall, at).offset / 10) * 10 }, wall) : opening;
        }) });
      } else {
        const point = inSheet(at);
        setDraft({ ...plan, rooms: plan.rooms.map((room) => room.id === now.id ? { ...room, x: Math.round(point.x), y: Math.round(point.y) } : room) });
      }
      return;
    }
    if (editing && tool !== "select") setHover({ at, free: event.altKey, shift: event.shiftKey });
  };
  const endGesture = (event: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
    pointers.current.delete(event.pointerId);
    const now = gesture.current;
    if (now?.kind === "pinch") { if (pointers.current.size < 2) gesture.current = null; return; }
    gesture.current = null;
    if (now?.kind === "box") {
      setBox(null);
      if (cancelled || !size.w || !size.h) return;
      const from = toWorld(now.startX, now.startY), to = toWorld(event.clientX, event.clientY);
      // A box drawn to the right marks what lies wholly in it, to the left also what it crosses. A click without a drag lets go.
      if (Math.hypot(event.clientX - now.startX, event.clientY - now.startY) >= 4)
        onBox(itemsInBox({ ...map, plan: showPlan ? plan : null }, { x1: from.x / size.w * 100, y1: from.y / size.h * 100, x2: to.x / size.w * 100, y2: to.y / size.h * 100 }, event.clientX < now.startX ? "touch" : "inside")
          .filter((id) => !map.elements.some((element) => element.id === id && ((element.type === "symbol" && !layers.symbols) || (element.type === "goto" && !layers.gotos)))), now.add);
      else if (!now.add) onSelect(null);
      return;
    }
    if (now?.kind === "group") {
      if (groupMove && !cancelled) onMoveSelection(groupMove.dx, groupMove.dy);
      setGroupMove(null);
      setDraft(null);
      return;
    }
    if (now?.kind === "pan" && !now.moved && now.deselect && !cancelled) onSelect(null);
    if (draft && !cancelled) onPlan(draft);
    setDraft(null);
    setDragSnap(null);
  };

  // ---------- keys while editing: the tools' letters, a typed length, Enter, Esc, Delete, Space to pan ----------
  /** Zooma till markerat – or, with nothing marked, to what is drawn; the whole sheet when the map is empty. */
  const zoomToSelection = () => {
    const whole = { ...map, plan };
    const ids = active.size ? [...active] : [...map.elements.map((element) => element.id), ...plan.walls.map((wall) => wall.id), ...plan.rooms.map((room) => room.id)];
    const bounds = selectionBounds(whole, ids);
    if (bounds) showBox({ x1: bounds.x1 / 100, y1: bounds.y1 / 100, x2: bounds.x2 / 100, y2: bounds.y2 / 100 }); else fit();
  };
  /** The marked things' middle on the screen (the menu opened from the keyboard appears there), or the middle of the surface. */
  const selectionOnScreen = () => {
    const rect = viewport.current?.getBoundingClientRect();
    if (!rect) return null;
    const bounds = active.size ? selectionBounds({ ...map, plan }, [...active]) : null;
    if (!bounds) return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    const x = rect.left + view.x + (bounds.x1 + bounds.x2) / 200 * size.w * view.z, y = rect.top + view.y + (bounds.y1 + bounds.y2) / 200 * size.h * view.z;
    return { x: Math.min(rect.right - 8, Math.max(rect.left + 8, x)), y: Math.min(rect.bottom - 8, Math.max(rect.top + 8, y)) };
  };
  const latest = useRef({ tool, chain, typed, hover, selected, measureFrom, measuredLine, moving, onTool, onSelect, snapFor, wallClick, active, actions, fit, zoomBy, zoomToSelection, selectionOnScreen });
  useEffect(() => { latest.current = { tool, chain, typed, hover, selected, measureFrom, measuredLine, moving, onTool, onSelect, snapFor, wallClick, active, actions, fit, zoomBy, zoomToSelection, selectionOnScreen }; });
  useEffect(() => {
    if (!editing) return;
    const down = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      // A field, a dialog or an open menu has the keys; so has whatever already answered this press (an element moved by its arrows).
      if (event.defaultPrevented || target?.closest("input, textarea, select, [contenteditable], [role=dialog], [role=alertdialog], [role=menu]")) return;
      const now = latest.current;
      // Space + drag pans – unless a button has the focus (Space presses it).
      if (event.key === " ") { if (!target?.closest("button, [role=button], a")) { event.preventDefault(); setSpaceDown(true); } return; }
      const key = event.key.toLowerCase();
      const some = now.active.size > 0;
      // The menu from the keyboard (the menu key, or Skift+F10): the same event as a right click, at the marked things.
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        // In the bar, the side cards and the status row the key is theirs (the browser's own menu, as everywhere else).
        if (target?.closest("[data-editor-bar], [data-editor-side], [data-editor-status]")) return;
        const at = now.selectionOnScreen();
        if (!at || !viewport.current) return;
        event.preventDefault();
        lastPointer.current = at;
        menuFromKeys.current = true;
        viewport.current.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 2 }));
        return;
      }
      if (event.ctrlKey || event.metaKey) {
        if (event.altKey || !now.actions) return;
        if (key === "c" && some) { event.preventDefault(); now.actions.copy(); }
        else if (key === "v" && now.actions.canPaste) { event.preventDefault(); now.actions.paste(null); }
        else if (key === "d" && some) { event.preventDefault(); now.actions.duplicate(); }
        else if (key === "a") { event.preventDefault(); now.onTool("select"); now.actions.selectAll(); }
        return;
      }
      if (event.altKey) return;
      if (now.tool === "wall" && now.chain) {
        // A length, or a length and a direction: "4500", "4,5", "4500<30".
        if (/^[0-9]$/.test(event.key) || ((event.key === "," || event.key === ".") && !/[.,]/.test(now.typed.split("<").at(-1) ?? "")) || (event.key === "<" && now.typed && !now.typed.includes("<"))) { event.preventDefault(); setTyped(now.typed + event.key); return; }
        if (event.key === "Backspace" && now.typed) { event.preventDefault(); setTyped(now.typed.slice(0, -1)); return; }
        if (event.key === "Enter") {
          event.preventDefault();
          const entered = parseDrawInput(now.typed);
          if (!entered) return;
          const toward = now.hover ? now.snapFor(now.hover.at, now.chain.last, now.hover).point : { x: now.chain.last.x + 1, y: now.chain.last.y };
          now.wallClick(entered.angle === null ? pointAtLength(now.chain.last, toward, entered.length) : pointAtAngle(now.chain.last, entered.length, entered.angle));
          return;
        }
      }
      if (event.key === "Escape") {
        if (now.moving) { setMoving(null); setGroupMove(null); setDraft(null); return; }
        if (now.chain || now.measureFrom || now.measuredLine) { setChain(null); setTyped(""); setMeasureFrom(null); setMeasuredLine(null); return; }
        if (now.tool !== "select") { now.onTool("select"); return; }
        if (some) now.onSelect(null);
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && some && now.actions) { event.preventDefault(); now.actions.remove(); return; }
      const arrow: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (arrow[event.key] && some && now.actions && now.tool === "select") {
        // The arrows move the marked 100 mm, with Skift 10 mm.
        event.preventDefault();
        const step = event.shiftKey ? 10 : 100;
        now.actions.nudge(arrow[event.key][0] * step, arrow[event.key][1] * step);
        return;
      }
      if (event.key === "Home") { event.preventDefault(); now.fit(); return; }
      if (event.key === "+" || event.key === "-") { event.preventDefault(); now.zoomBy(event.key === "+" ? 1.5 : 1 / 1.5); return; }
      if (key === "z") { event.preventDefault(); now.zoomToSelection(); return; }
      if (now.tool === "select" && some && now.actions) {
        if (key === "r") { event.preventDefault(); now.actions.turn(event.shiftKey ? "ccw" : "cw"); return; }
        // Enter on a real button presses that button.
        if (event.key === "Enter" && !target?.closest("button, a")) { event.preventDefault(); now.actions.edit(); return; }
        if (key === "k") { event.preventDefault(); now.actions.link(); return; }
      }
      const next = TOOL_KEYS[key];
      if (next && !event.shiftKey) { event.preventDefault(); now.onTool(next); }
    };
    const up = (event: globalThis.KeyboardEvent) => { if (event.key === " ") setSpaceDown(false); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [editing]);

  // ---------- what is being drawn now ----------
  const wallTarget = tool === "wall" && hover && chain ? snapFor(hover.at, chain.last, hover) : null;
  const entered = typed ? parseDrawInput(typed) : null;
  const liveEnd = wallTarget && chain ? (entered ? (entered.angle === null ? pointAtLength(chain.last, wallTarget.point, entered.length) : pointAtAngle(chain.last, entered.length, entered.angle)) : wallTarget.point) : null;
  /** Mät: from the first point to the pointer (fastened as a click would be), or the stretch measured last. */
  const measureSnap = tool === "measure" && hover ? snapFor(hover.at, hover.shift ? measureFrom : null, hover) : null;
  const measuring = tool === "measure" ? (measureFrom && measureSnap ? { from: measureFrom, to: measureSnap.point } : measuredLine) : null;
  const preview: PlanPreview = {
    line: chain && liveEnd ? { from: chain.last, to: liveEnd } : null,
    snap: dragSnap ?? (tool === "wall" && hover ? (wallTarget ?? snapFor(hover.at, null, hover)) : measureSnap),
    opening: (tool === "door" || tool === "gate" || tool === "window") && hover ? openingPreview(hover.at, tool) : null,
    measure: tool === "scale" && measureFrom && hover ? { from: measureFrom, to: inSheet(hover.at) } : measuring,
  };
  /** The stretch the status row tells about: the wall being drawn, or what is measured. */
  const stretch = chain && liveEnd ? { from: chain.last, to: liveEnd } : preview.measure ?? null;
  const liveLabel = chain && liveEnd ? (typed ? `Längd: ${typed.split("<")[0]} mm${typed.includes("<") ? ` · vinkel ${typed.split("<")[1]}°` : ""} ↵` : `${formatMm(distance(chain.last, liveEnd))} · ${formatAngle(angleOf(chain.last, liveEnd))}`)
    : preview.measure ? `${formatMm(distance(preview.measure.from, preview.measure.to))}${scaleKnown ? "" : " (ingen skala än)"}` : null;
  const labelAt = liveEnd ?? preview.measure?.to ?? null;
  const snapShown = editing && preview.snap && preview.snap.kind !== "free" ? SNAP_LABEL[preview.snap.kind] : null;

  // ---------- the elements (dnd-kit) ----------
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const percent = (event: DragMoveEvent | DragEndEvent) => ({ dx: size.w ? event.delta.x / (size.w * view.z) * 100 : 0, dy: size.h ? event.delta.y / (size.h * view.z) * 100 : 0 });
  /** Where a new element lands: the pointer's place on the sheet in per cent; null outside the viewport. */
  const dropAt = (event: DragMoveEvent | DragEndEvent) => {
    const box = frame.current?.getBoundingClientRect();
    const outer = viewport.current?.getBoundingClientRect();
    const begun = event.activatorEvent as PointerEvent | null;
    if (!box || !outer || !begun || typeof begun.clientX !== "number" || !box.width || !box.height) return null;
    const px = begun.clientX + event.delta.x;
    const py = begun.clientY + event.delta.y;
    if (px < outer.left || px > outer.right || py < outer.top || py > outer.bottom) return null;
    return { x: Math.round((px - box.left) / box.width * 1000) / 10, y: Math.round((py - box.top) / box.height * 1000) / 10 };
  };
  const start = (event: DragStartEvent) => {
    const raw = String(event.active.id);
    if (raw.startsWith(NEW_PREFIX)) { setDrag({ kind: "new", type: raw.slice(NEW_PREFIX.length) as ElementType, at: null }); return; }
    const [handle, id] = raw.split("|") as [Handle, string];
    if (!marked.has(id)) onSelect(id);
    setDrag({ kind: "element", id, handle, dx: 0, dy: 0 });
  };
  const move = (event: DragMoveEvent) => {
    setDrag((current) => !current ? current : current.kind === "new" ? { ...current, at: dropAt(event) } : { ...current, ...percent(event) });
    // Several marked: the drawn plan's marked walls and names follow the dragged element.
    if (drag?.kind === "element" && drag.handle === "move" && marked.has(drag.id) && map.plan) { const { dx, dy } = percent(event); setDraft(moveSelection({ ...map, plan }, multi, dx, dy).plan ?? null); }
  };
  const end = (event: DragEndEvent) => {
    if (drag?.kind === "new") { const at = dropAt(event); if (at) onAddAt(drag.type, at.x, at.y); }
    else if (drag) {
      const { dx, dy } = percent(event);
      if ((dx || dy) && drag.handle === "move" && marked.has(drag.id)) onMoveSelection(dx, dy);
      else if (dx || dy) onElements(map.elements.map((element) => element.id === drag.id ? movedElement(element, drag.handle, dx, dy) : element));
    }
    setDrag(null);
    setDraft(null);
  };
  const keys = (event: KeyboardEvent, element: MapElement) => {
    const step: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (step[event.key]) {
      event.preventDefault();
      const [dx, dy] = step[event.key];
      const handle: Handle = !event.shiftKey ? "move" : element.type === "area" ? "resize" : element.type === "line" ? "end2" : "move";
      if (handle === "move" && marked.has(element.id)) onMoveSelection(dx / view.z, dy / view.z);
      else onElements(map.elements.map((item) => item.id === element.id ? movedElement(item, handle, dx / view.z, dy / view.z) : item));
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      event.stopPropagation();
      // One of several marked: Delete removes them all, as the menu and the ribbon do.
      if (actions && marked.has(element.id)) actions.remove(); else onRemove(element.id);
    }
    else if (event.key === "Escape") onSelect(null);
  };

  // ---------- a node dragged from the tree (HTML drag and drop) ----------
  const nodeKind = (event: ReactDragEvent) => event.dataTransfer.types.includes(MAP_NODE_MIME.part) ? "part" : event.dataTransfer.types.includes(MAP_NODE_MIME.place) ? "place" : null;
  /** The symbol under the pointer (within 28 px of its centre), which a dragged machine would be linked to. */
  const symbolUnder = (clientX: number, clientY: number) => {
    // What is drawn under the pointer first (2026-12-08): on a narrow map (the machine page, the settings panel beside it) the sheet is
    // centred with a margin the sum below does not know, and a drop right on a symbol missed it. The sum stays for a drop just beside one.
    if (typeof document !== "undefined" && layers.symbols) {
      for (const hit of document.elementsFromPoint(clientX, clientY)) {
        const id = hit.closest("[data-element-id]")?.getAttribute("data-element-id");
        if (id && map.elements.some((element) => element.id === id && element.type === "symbol")) return id;
      }
    }
    const box = viewport.current?.getBoundingClientRect();
    if (!box) return null;
    let best: { id: string; d: number } | null = null;
    for (const element of map.elements) {
      if (element.type !== "symbol" || !layers.symbols) continue;
      const sx = box.left + view.x + element.x / 100 * size.w * view.z, sy = box.top + view.y + element.y / 100 * size.h * view.z;
      const d = Math.hypot(clientX - sx, clientY - sy);
      if (d <= 28 && (!best || d < best.d)) best = { id: element.id, d };
    }
    return best?.id ?? null;
  };
  const dragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    const kind = editing && onNodeDrop ? nodeKind(event) : null;
    if (!kind) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const symbolId = kind === "part" ? symbolUnder(event.clientX, event.clientY) : null;
    if (dropHover?.symbolId !== symbolId || !dropHover) setDropHover({ symbolId });
  };
  const drop = (event: ReactDragEvent<HTMLDivElement>) => {
    const kind = editing && onNodeDrop ? nodeKind(event) : null;
    setDropHover(null);
    if (!kind) return;
    event.preventDefault();
    let node: DroppedNode | null = null;
    try { node = JSON.parse(event.dataTransfer.getData(MAP_NODE_MIME[kind])) as DroppedNode; } catch { node = null; }
    if (!node?.id) return;
    const at = toPercent(inSheet(pointerMm(event.clientX, event.clientY)));
    onNodeDrop!(node, at, kind === "part" ? symbolUnder(event.clientX, event.clientY) : null);
  };

  // What is drawn: an element being dragged is shown where it would land.
  const together = drag?.kind === "element" && drag.handle === "move" && marked.has(drag.id);
  const shown = map.elements.map((element) => drag?.kind === "element" && (drag.id === element.id || (together && marked.has(element.id))) ? movedElement(element, drag.id === element.id ? drag.handle : "move", drag.dx, drag.dy)
    : groupMove && active.has(element.id) ? movedElement(element, "move", groupMove.dx, groupMove.dy) : element)
    .filter((element) => (layers.symbols || element.type !== "symbol") && (layers.gotos || element.type !== "goto"));
  const areas = shown.filter((element) => element.type === "area");
  const lines = shown.filter((element): element is MapLine => element.type === "line");
  const points = shown.filter((element) => element.type === "button" || element.type === "symbol" || element.type === "goto");
  const chosenLine = editing ? lines.find((line) => line.id === selected) ?? null : null;
  const chosenArea = editing ? areas.find((area) => area.id === selected) ?? null : null;
  const listFor = (element: MapElement) => targetsFor(element, targets, everything);
  const linked = (element: MapElement) => element.type !== "line" && Boolean(element.target) && !targetMissing(element.target, listFor(element)) && withMap(element.target!);
  const alertFor = (element: MapElement) => element.type === "symbol" && element.target && !targetMissing(element.target, listFor(element)) ? alertOf(element.target) : null;
  const item = (element: MapElement) => editing
    ? <EditableElement key={element.id} element={element} targets={listFor(element)} rounds={rounds} chosen={selected === element.id || marked.has(element.id)} size={size} zoom={view.z} hasMap={linked(element)} alert={alertFor(element)}
      dropTarget={dropHover?.symbolId === element.id} passive={tool !== "select"} onSelect={(shift) => shift ? onToggle(element.id) : onSelect(element.id)} onKey={(event) => keys(event, element)} />
    : <LinkElement key={element.id} element={element} targets={listFor(element)} rounds={rounds} size={size} zoom={view.z} hasMap={linked(element)} alert={alertFor(element)} highlighted={highlight === element.id} onFollow={onFollow} />;

  const counts = { symbols: map.elements.some((element) => element.type === "symbol"), gotos: map.elements.some((element) => element.type === "goto") };
  const bar = scaleKnown && size.w ? scaleBar(pxMm) : null;
  const drawing = editing && tool !== "select";

  // ---------- the right-click menu (2026-12-10) ----------
  /**
   * The menu opens (a right click, the menu key, a long press): what lies under the pointer is marked first – unless it is one of the
   * marked already – and a wall being drawn is let go. On an empty spot the menu is the surface's own (Klistra in här, zoom).
   */
  const openMenu = () => {
    const point = lastPointer.current;
    const fromKeys = menuFromKeys.current;
    menuFromKeys.current = false;
    if (!point) { setMenuAt(null); return; }
    const mm = pointerMm(point.x, point.y);
    let id: string | null = null;
    let wallId: string | null = null;
    for (const hit of document.elementsFromPoint(point.x, point.y)) {
      const found = viewport.current?.contains(hit) ? hit.closest("[data-element-id]")?.getAttribute("data-element-id") : null;
      if (found) { id = found; break; }
    }
    if (!id) {
      const hit = hitPlan(mm, point.x, point.y);
      if (hit && (hit.kind === "wall" || hit.kind === "opening" || hit.kind === "room")) { id = hit.id; if (hit.kind === "wall") wallId = hit.id; }
      else if (hit?.kind === "joint" && selected) { id = selected; wallId = selected; }
    }
    setChain(null); setTyped(""); setMeasureFrom(null);
    if (id && !active.has(id)) onSelect(id);
    if (id && tool !== "select") onTool("select");
    const at = inSheet(mm);
    setMenuAt({ mm: at, percent: toPercent(at), onItem: Boolean(id) || (fromKeys && active.size > 0), wallId });
  };
  const single = !multi.length && selected ? selected : null;
  const singleElement = single ? map.elements.find((element) => element.id === single) ?? null : null;
  const singleOpening = single ? plan.openings.find((opening) => opening.id === single) ?? null : null;
  const menuWall = single && menuAt?.wallId === single ? single : null;
  const someElements = map.elements.some((element) => active.has(element.id));
  const menuGroups: EditorContextGroup[] = !actions || !menuAt ? [] : menuAt.onItem ? [
    [
      ...(single ? [{ key: "edit", label: "Redigera", icon: Pencil, shortcut: "Enter", onSelect: actions.edit }] : []),
      ...(singleElement && singleElement.type !== "line" ? [{ key: "link", label: "Koppla till …", icon: Link2, shortcut: "K", onSelect: actions.link }] : []),
    ],
    [
      { key: "copy", label: "Kopiera", icon: Copy, shortcut: "Ctrl+C", onSelect: actions.copy },
      { key: "duplicate", label: "Duplicera", icon: CopyPlus, shortcut: "Ctrl+D", onSelect: actions.duplicate },
      { key: "paste", label: "Klistra in", icon: ClipboardPaste, shortcut: "Ctrl+V", disabled: !actions.canPaste, onSelect: () => actions.paste(null) },
    ],
    singleOpening ? [{ key: "flip", label: singleOpening.kind === "door" ? "Vänd dörren" : "Spegla", icon: FlipHorizontal2, onSelect: () => actions.turn("flipX") }] : [
      { key: "move", label: "Flytta", icon: Move, shortcut: "Pilar", onSelect: () => setMoving(menuAt.mm) },
      { key: "rotate", label: "Rotera 90°", icon: RotateCw, shortcut: "R", onSelect: () => actions.turn("cw") },
      { key: "flip-x", label: "Spegla vågrätt", icon: FlipHorizontal2, onSelect: () => actions.turn("flipX") },
      { key: "flip-y", label: "Spegla lodrätt", icon: FlipVertical2, onSelect: () => actions.turn("flipY") },
      ...(menuWall ? [{ key: "split", label: "Dela väggen här", icon: Scissors, onSelect: () => actions.splitWall(menuWall, menuAt.mm) }] : []),
    ],
    someElements ? [
      { key: "front", label: "Lägg överst", icon: BringToFront, onSelect: () => actions.order("front") },
      { key: "back", label: "Lägg underst", icon: SendToBack, onSelect: () => actions.order("back") },
    ] : [],
    [{ key: "remove", label: active.size > 1 ? `Ta bort alla ${active.size}` : "Ta bort", icon: Trash2, shortcut: "Delete", danger: true, onSelect: actions.remove }],
  ] : [
    [
      { key: "paste-here", label: "Klistra in här", icon: ClipboardPaste, shortcut: "Ctrl+V", disabled: !actions.canPaste, onSelect: () => actions.paste(menuAt.percent) },
      { key: "select-all", label: "Markera allt", icon: SquareDashedMousePointer, shortcut: "Ctrl+A", onSelect: () => { onTool("select"); actions.selectAll(); } },
    ],
    [
      { key: "fit", label: "Zooma till allt", icon: Maximize, shortcut: "Home", onSelect: fit },
      { key: "zoom-selection", label: active.size ? "Zooma till markerat" : "Zooma till ritningen", icon: ScanSearch, shortcut: "Z", onSelect: zoomToSelection },
    ],
  ];

  const controls = (className?: string) => <MapControls className={className} layers={layers} onLayers={setLayers} offer={{ plan: hasPlan, symbols: counts.symbols, gotos: counts.gotos }} zoom={view.z} onZoom={zoomBy} onFit={fit}
    onZoomTo={editing ? zoomToSelection : undefined} zoomToLabel={active.size ? "Zooma till markerat" : "Zooma till ritningen"} mini={mini} onMini={() => setMini(!mini)} />;
  // The picture clips what lies outside it without being a box that scrolls (overflow: clip, #52): a symbol at the edge that gets the
  // focus can then never scroll the picture away from the pointer's measures. Overscroll is contained and, while editing, touch belongs
  // to the drawing; the wheel is held by the listener in ./use-map-view.ts (passive: false). While editing the viewport is the whole
  // drawing surface of Ritläget and the sheet lies in it whole at zoom 1; when looking it has the sheet's own shape.
  const surface = <div ref={viewport} className={cn("overflow-clip overscroll-contain bg-muted/40 select-none", editing ? "absolute inset-0" : "relative isolate w-full rounded-lg border", (drawing || moving) && "cursor-crosshair", (spaceDown || (!editing && view.z > 1)) && "cursor-grab")}
      style={{ aspectRatio: editing ? undefined : String(map.aspect || 1.6), touchAction: editing || view.z > 1 ? "none" : "pan-x pan-y" }}
      onPointerDownCapture={onPointerDownCapture} onClickCapture={(event) => { if (swallowClick.current) { swallowClick.current = false; event.stopPropagation(); event.preventDefault(); } }}
      onPointerDown={onPointerDown} onMouseDown={(event) => { if (event.button === 1) event.preventDefault(); /* the middle button pans the map, never the browser's autoscroll of the page */ }} onPointerMove={onPointerMove} onPointerUp={(event) => endGesture(event)} onPointerCancel={(event) => endGesture(event, true)}
      onPointerLeave={() => { setHover(null); if (readout.current) readout.current.textContent = ""; }} onDoubleClick={() => { if (tool === "wall") { setChain(null); setTyped(""); } }}
      onDragOver={dragOver} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropHover(null); }} onDrop={drop}
      role="group" aria-label={editing ? "Bildkartan, redigeras" : "Bildkartan"} data-testid="image-map-canvas" data-zoom={Math.round(view.z * 100) / 100} data-tool={editing ? tool : undefined}>
      <div ref={frame} className="absolute left-0 top-0 origin-top-left" data-testid="image-map-world"
        style={{ width: size.w || "100%", height: size.h || "100%", transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`, boxShadow: editing ? `0 0 0 ${1 / view.z}px var(--border)` : undefined }}>
        {map.background.kind === "plan" ? <div className="pointer-events-none absolute inset-0 bg-card" />
          : map.background.kind === "sample" ? <SampleDrawing drawing={map.background.drawing} className="pointer-events-none absolute inset-0 size-full" />
          : backgroundUrl ? <>
            {/* eslint-disable-next-line @next/next/no-img-element -- the company's own picture */}
            <img src={backgroundUrl} alt="" className="pointer-events-none absolute inset-0 size-full object-fill select-none" draggable={false}
              onLoad={(event) => { const { naturalWidth: w, naturalHeight: h } = event.currentTarget; if (w && h && Math.abs(w / h - map.aspect) > 0.01) onAspect(Math.round(w / h * 1000) / 1000); }} />
          </> : <p className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground" data-testid="image-map-background-gone">Bilden finns inte längre. Välj en ny under Ny ritning.</p>}
        {showPlan && size.w ? <PlanLayer plan={shownPlan} sheet={sheet} pxMm={pxMm} editing={editing} grid={aids.grid} selected={selected} marked={marked} preview={editing ? preview : undefined} /> : null}
        {areas.map(item)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full" aria-hidden={editing || undefined}>
          {lines.map((line) => <line key={line.id} x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} strokeWidth={selected === line.id && editing ? 5 : 4} strokeLinecap="round" vectorEffect="non-scaling-stroke"
            className={LINE_STROKE[line.style] ?? LINE_STROKE.other} style={{ pointerEvents: editing ? "none" : "stroke" }}><title>{elementText(line, targets)}</title></line>)}
        </svg>
        {editing ? lines.map(item) : null}
        {points.map(item)}
        {chosenLine ? <><EndHandle line={chosenLine} end="end1" zoom={view.z} /><EndHandle line={chosenLine} end="end2" zoom={view.z} /></> : null}
        {chosenArea && chosenArea.type === "area" ? <AreaCorner id={chosenArea.id} zoom={view.z} style={{ left: `${chosenArea.x + chosenArea.w}%`, top: `${chosenArea.y + chosenArea.h}%` }} /> : null}
        {drag?.kind === "new" && drag.at ? <span className="pointer-events-none absolute size-10 rounded-full border-2 border-dashed border-primary bg-primary/10" style={{ left: `${drag.at.x}%`, top: `${drag.at.y}%`, transform: `translate(-50%, -50%) scale(${1 / view.z})` }} aria-hidden="true" data-testid="image-map-drop-target" /> : null}
      </div>
      {/* Overlays in screen pixels: the live measure by the pointer, the scale bar. */}
      {liveLabel && labelAt ? <span className="pointer-events-none absolute z-20 rounded-md border bg-popover px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-popover-foreground shadow-sm"
        style={{ left: labelAt.x / mmPerWorldPx * view.z + view.x + 14, top: labelAt.y / mmPerWorldPx * view.z + view.y + 14 }} data-testid="image-map-live-length">{liveLabel}</span> : null}
      {/* What the point fastened on, in words by the mark (a corner, the middle of a wall, on a wall, at a right angle to it). */}
      {snapShown && preview.snap && preview.snap.kind !== "grid" && preview.snap.kind !== "angle" ? <span className="pointer-events-none absolute z-20 rounded bg-primary px-1 py-px text-[11px] font-medium whitespace-nowrap text-primary-foreground"
        style={{ left: preview.snap.point.x / mmPerWorldPx * view.z + view.x + 12, top: preview.snap.point.y / mmPerWorldPx * view.z + view.y - 24 }} data-testid="image-map-snap-label">{snapShown}</span> : null}
      {/* The box that marks: a whole line when it takes what lies in it (drawn to the right), dashed when it also takes what it crosses. */}
      {box ? <span className={cn("pointer-events-none absolute z-20 border border-primary bg-primary/10", box.x2 < box.x1 && "border-dashed")} data-testid="image-map-select-box" data-box-mode={box.x2 < box.x1 ? "touch" : "inside"}
        style={{ left: Math.min(box.x1, box.x2), top: Math.min(box.y1, box.y2), width: Math.abs(box.x2 - box.x1), height: Math.abs(box.y2 - box.y1) }} /> : null}
      {bar ? <div className="pointer-events-none absolute bottom-2 left-2 z-10 rounded bg-card/90 px-1.5 pt-0.5 pb-1 text-[11px] font-medium text-foreground" data-testid="image-map-scale-bar">
        <span className="block leading-4">Skala {bar.label}</span>
        <span className="mt-0.5 block h-1.5 border-x-2 border-b-2 border-foreground" style={{ width: Math.round(bar.px) }} />
      </div> : null}
      {mini && size.w ? <MiniMap map={map} plan={plan} sheet={sheet} backgroundUrl={backgroundUrl} view={view} size={size} port={port} onCenter={centerAt} /> : null}
      {moving ? <p className="pointer-events-none absolute inset-x-0 top-3 text-center text-sm font-medium text-foreground" role="status" data-testid="image-map-moving">Flytta: klicka där det ska stå. Esc avbryter.</p> : null}
      {editing && !map.elements.length && !hasPlan && tool === "select" && !moving ? <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-sm text-muted-foreground">Välj Vägg och klicka på ritytan, eller dra hit en maskin.</p> : null}
    </div>;

  // To look: the row of layers and zoom, then the picture – no frame of their own round the two (the node's card is the frame).
  if (!editing) return <div ref={card} className="min-w-0" data-testid="image-map-sheet">{controls("mb-2")}{surface}</div>;

  /**
   * Ritläget's status row: the pointer's place on the sheet, the stretch being drawn or measured (length, direction, across and
   * down), what the point fastens on, the three helps, and on the right the layers and the zoom. The two measures share the room
   * that is left and never take it from their text, so a number that changes moves nothing and the row stays one line on a narrow window.
   */
  const status = <>
    <span ref={readout} className="min-w-24 max-w-52 flex-[13_1_0] truncate tabular-nums" aria-hidden="true" data-testid="image-map-coordinates" />
    <span className="min-w-0 max-w-80 flex-[20_1_0] truncate tabular-nums max-md:hidden" role="status" data-testid="image-map-stretch">
      {stretch ? `Längd ${formatMm(distance(stretch.from, stretch.to))} · ${formatAngle(angleOf(stretch.from, stretch.to))} · ↔ ${formatMm(Math.abs(stretch.to.x - stretch.from.x))} · ↕ ${formatMm(Math.abs(stretch.to.y - stretch.from.y))}` : ""}
    </span>
    <DrawAidToggles aids={aids} onAids={setAids} />
    {controls("ml-auto")}
  </>;
  // Ritläget (components/editor-workspace.tsx): the bar, the drawing surface, the cards beside it and the status row – each on its own.
  return <DndContext sensors={sensors} onDragStart={start} onDragMove={move} onDragEnd={end} onDragCancel={() => setDrag(null)}>
    <EditorWorkspace label={workspaceLabel} bar={toolbar} side={beside} status={status} testId="image-map" placement={placement} host={host}>
      <EditorContextMenu groups={menuGroups} onOpen={openMenu} onClose={() => setMenuAt(null)} label="Åtgärder på ritytan" testId="image-map-context-menu">{surface}</EditorContextMenu>
      <DragOverlay dropAnimation={null}>{drag?.kind === "new" ? <div className="rounded-lg border bg-card px-3 py-2 text-sm font-medium shadow-lg">{ELEMENT_LABEL[drag.type]}</div> : null}</DragOverlay>
    </EditorWorkspace>
  </DndContext>;
}

/**
 * On/off choices on the drawing surface as one group (2026-12-14): Rithjälp and what the map shows have the same height (28 px, 44 px on
 * touch and under 1024 px), text and look; one that is off is grey, as every other choice.
 */
function MapToggles<K extends string>({ label, names, shown, on, onToggle, data, testId }: {
  label: string; names: Record<K, { label: string; hint?: string }>; shown: readonly K[]; on: Record<K, boolean>; onToggle: (key: K) => void;
  /** The buttons' own data attribute, for the tests: data-aid or data-layer. */ data: "aid" | "layer"; testId: string;
}) {
  return <div role="group" aria-label={label} className="flex h-7 shrink-0 rounded-[var(--radius-control)] border bg-background/78 p-0.5 touch:h-11" data-testid={testId}>
    {shown.map((key) => <button key={key} type="button" aria-pressed={on[key]} title={names[key].hint} onClick={() => onToggle(key)} {...{ [`data-${data}`]: key }}
      className={cn("flex h-full items-center rounded-[calc(var(--radius-control)-2px)] px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring",
        on[key] ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground")}>{names[key].label}</button>)}
  </div>;
}

/** Ritläget's three helps as switches in the status row: Fäst, Räta vinklar, Rutnät. */
function DrawAidToggles({ aids, onAids }: { aids: DrawAids; onAids: (aids: DrawAids) => void }) {
  const names: Record<keyof DrawAids, { label: string; hint: string }> = {
    snap: { label: "Fäst", hint: "Fäst mot hörn, mitten av en vägg och punkter på en vägg. Alt släpper tillfälligt." },
    ortho: { label: "Räta vinklar", hint: "Rita i 0°, 45° och 90° från förra hörnet. Av: valfri vinkel. Skift ger räta vinklar tillfälligt." },
    grid: { label: "Rutnät", hint: "Visa rutnätet (1 m, eller 10 m när man har zoomat ut)." },
  };
  return <MapToggles label="Rithjälp" names={names} shown={Object.keys(names) as (keyof DrawAids)[]} on={aids} onToggle={(key) => onAids({ ...aids, [key]: !aids[key] })} data="aid" testId="image-map-aids" />;
}

/**
 * The row over the picture: what is shown (Planlösning, Symboler, Gå till – only those the map has) and the zoom: −, + and Visa allt.
 * Dense tools on the drawing surface: everything in the row is 28 px on a computer.
 */
function MapControls({ layers, onLayers, offer, zoom, onZoom, onFit, onZoomTo, zoomToLabel = "Zooma till markerat", mini, onMini, className }: {
  layers: MapLayers; onLayers: (layers: MapLayers) => void; offer: Record<keyof MapLayers, boolean>; zoom: number; onZoom: (factor: number) => void; onFit: () => void;
  /** Ritläget: Zooma till markerat (or to what is drawn); its keys are named in the tooltips there. */
  onZoomTo?: () => void; zoomToLabel?: string;
  mini: boolean; onMini: () => void; className?: string;
}) {
  const names: Record<keyof MapLayers, { label: string }> = { plan: { label: "Planlösning" }, symbols: { label: "Symboler" }, gotos: { label: "Gå till" } };
  const offered = (Object.keys(names) as (keyof MapLayers)[]).filter((key) => offer[key]);
  const keys = Boolean(onZoomTo);
  return <div className={cn("flex flex-wrap items-center gap-2", className)} data-map-item="" data-testid="image-map-controls">
    {offered.length ? <MapToggles label="Visa på kartan" names={names} shown={offered} on={layers} onToggle={(key) => onLayers({ ...layers, [key]: !layers[key] })} data="layer" testId="image-map-layers" /> : null}
    <div className="ml-auto flex items-center gap-1">
      <IconButton size="icon-sm" label="Zooma ut" title={keys ? "Zooma ut (−)" : undefined} onClick={() => onZoom(1 / 1.5)} disabled={zoom <= 1} data-testid="image-map-zoom-out"><Minus /></IconButton>
      <span className="min-w-11 text-center text-xs tabular-nums text-muted-foreground" aria-live="polite">{Math.round(zoom * 100)} %</span>
      <IconButton size="icon-sm" label="Zooma in" title={keys ? "Zooma in (+)" : undefined} onClick={() => onZoom(1.5)} data-testid="image-map-zoom-in"><Plus /></IconButton>
      <IconButton size="icon-sm" label="Visa allt" title={keys ? "Visa allt (Home)" : undefined} onClick={onFit} disabled={zoom <= 1} data-testid="image-map-fit"><Maximize /></IconButton>
      {onZoomTo ? <IconButton size="icon-sm" label={zoomToLabel} title={`${zoomToLabel} (Z)`} onClick={onZoomTo} data-testid="image-map-zoom-to"><ScanSearch /></IconButton> : null}
      <IconButton size="icon-sm" label={mini ? "Dölj översiktskartan" : "Visa översiktskartan"} aria-pressed={mini} onClick={onMini} className={cn(mini && "bg-secondary text-secondary-foreground")} data-testid="image-map-minimap-toggle"><PictureInPicture2 /></IconButton>
    </div>
  </div>;
}

/**
 * Översiktskarta: the whole sheet small in the corner – the picture or the drawn walls – with a frame round what is in view. A click or
 * a drag in it moves the view there.
 */
function MiniMap({ map, plan, sheet, backgroundUrl, view, size, port, onCenter }: {
  map: ImageMap; plan: FloorPlan; sheet: { width: number; height: number }; backgroundUrl: string | null; view: { z: number; x: number; y: number };
  /** The sheet's box at zoom 1, and the viewport (larger than the sheet in Ritläget, where the frame is cut at the sheet's edges). */
  size: { w: number; h: number }; port: { w: number; h: number };
  onCenter: (fx: number, fy: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const go = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return;
    onCenter(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)), Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)));
  };
  const left = Math.max(0, -view.x / (size.w * view.z)), top = Math.max(0, -view.y / (size.h * view.z));
  const right = Math.min(1, (port.w - view.x) / (size.w * view.z)), bottom = Math.min(1, (port.h - view.y) / (size.h * view.z));
  const frame = { left: `${left * 100}%`, top: `${top * 100}%`, width: `${Math.max(0, right - left) * 100}%`, height: `${Math.max(0, bottom - top) * 100}%` };
  return <div ref={box} className="absolute right-2 bottom-2 z-20 w-40 cursor-pointer overflow-hidden rounded-md border bg-card shadow-sm touch-none" style={{ aspectRatio: String(map.aspect || 1.6) }}
    onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); go(event); }} onPointerMove={(event) => { if (event.buttons) go(event); }}
    role="img" aria-label="Översiktskarta: klicka för att visa en annan del" data-map-item="" data-testid="image-map-minimap">
    {map.background.kind === "sample" ? <SampleDrawing drawing={map.background.drawing} className="pointer-events-none absolute inset-0 size-full" />
      // eslint-disable-next-line @next/next/no-img-element -- the company's own picture, small
      : backgroundUrl && map.background.kind !== "plan" ? <img src={backgroundUrl} alt="" className="pointer-events-none absolute inset-0 size-full object-fill" draggable={false} /> : null}
    <svg viewBox={`0 0 ${sheet.width} ${sheet.height}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full text-foreground" aria-hidden="true">
      {plan.walls.map((wall) => <line key={wall.id} x1={wall.x1} y1={wall.y1} x2={wall.x2} y2={wall.y2} stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />)}
    </svg>
    <span className="pointer-events-none absolute border-2 border-primary bg-primary/10" style={frame} data-testid="image-map-minimap-frame" />
  </div>;
}

// ---------- The elements' look (the same in both modes) ----------

/**
 * The calm ring of a linked element under the pointer or the keyboard's focus (the `group` is the element's button). Set on the
 * element's own shape – the pill, the area's box, the symbol's badge – so it follows its form.
 */
const LIVE_RING = "group-hover:ring-2 group-hover:ring-primary group-hover:ring-offset-2 group-hover:ring-offset-card group-focus-visible:ring-2 group-focus-visible:ring-primary group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-card";

export function Face({ element, targets, rounds, size, hasMap, alert, live, dropTarget = false }: { element: MapElement; targets: readonly TargetPart[]; rounds: readonly RoundPoint[]; size: { w: number; h: number }; hasMap: boolean; alert: "danger" | "warning" | null; live: boolean; dropTarget?: boolean }) {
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
    // Gå till: a shortcut, filled in the primary colour with its own icon (GotoIcon; no arrow on a text button, 2026-10-24), so
    // it never reads as one of the things on the drawing.
    return <span className={cn("inline-flex max-w-52 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors",
      missing ? "border-destructive bg-card text-danger" : !element.target ? "border-dashed border-primary/60 bg-card text-primary" : "border-primary bg-primary text-primary-foreground",
      live && !missing && LIVE_RING)} style={size.w && size.w < 420 ? { fontSize: 11 } : undefined}>
      {missing ? <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" /> : <GotoIcon className="size-3.5 shrink-0" aria-hidden="true" data-testid="image-map-goto-icon" />}<span className="truncate">{text}</span>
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
    <span className={cn("relative block size-10 rounded-full", size.w && size.w < 640 && "size-9", live && LIVE_RING, dropTarget && "ring-4 ring-primary ring-offset-2 ring-offset-card")} data-drop-target={dropTarget || undefined}>
      <SymbolBadge kind={element.symbol} missing={missing} className="size-full" />
      {round ? <span className={cn("absolute -right-0.5 -top-0.5 size-3 rounded-full ring-2 ring-card", indicatorBar(ROUND_STATUS[round.status].tone))} aria-hidden="true" data-testid="image-map-status" data-status={round.status} /> : null}
      {/* What is wrong on the linked machine (from the tree the page already has): red Felanmäld or Ur drift, amber Service snart. */}
      {alert ? <span className={cn("absolute -left-0.5 -top-0.5 size-3 rounded-full ring-2 ring-card", indicatorBar(alert))} aria-hidden="true" data-testid="image-map-alert" data-alert={alert} /> : null}
      {hasMap ? <MapMark className="absolute -bottom-1 -right-1" /> : null}
    </span>
    {element.label.trim() ? <span className="mt-0.5 max-w-32 truncate rounded bg-card/90 px-1 text-[11px] leading-4">{element.label.trim()}</span> : null}
  </span>;
}

/**
 * Where an element sits: a button and a symbol by their centre (scaled back by the zoom, so they keep their size on the screen), an
 * area by its box, a line along its length (as a turned strip).
 */
export function placement(element: MapElement, size: { w: number; h: number }, zoom: number): CSSProperties {
  if (element.type === "area") return { left: `${element.x}%`, top: `${element.y}%`, width: `${element.w}%`, height: `${element.h}%` };
  if (element.type === "line") {
    const dx = (element.x2 - element.x1) * size.w / 100;
    const dy = (element.y2 - element.y1) * size.h / 100;
    return { left: `${element.x1}%`, top: `${element.y1}%`, width: Math.max(8, Math.hypot(dx, dy)), height: 16 / zoom, marginTop: -8 / zoom, transform: `rotate(${Math.atan2(dy, dx)}rad)`, transformOrigin: "0 50%" };
  }
  return { left: `${element.x}%`, top: `${element.y}%`, transform: `translate(-50%, -50%) scale(${1 / zoom})` };
}

function EditableElement({ element, targets, rounds, chosen, size, zoom, hasMap, alert, dropTarget, passive, onSelect, onKey }: {
  element: MapElement; targets: readonly TargetPart[]; rounds: readonly RoundPoint[]; chosen: boolean; size: { w: number; h: number }; zoom: number; hasMap: boolean; alert: "danger" | "warning" | null; dropTarget: boolean;
  /** A drawing tool is chosen: a click here belongs to the tool (the surface takes it), so it neither chooses nor drags this. */
  passive: boolean;
  /** Chosen with a click (Skift: added to or taken from the marked) or the keyboard's focus. */
  onSelect: (shift: boolean) => void; onKey: (event: KeyboardEvent) => void;
}) {
  const { setNodeRef, attributes, listeners } = useDraggable({ id: handleId("move", element.id), disabled: passive });
  // The focus from a click is left to the click (which knows Skift); the keyboard's focus chooses at once.
  const byPointer = useRef(false);
  const name = `${ELEMENT_LABEL[element.type]}: ${elementText(element, targets)}`;
  return <div ref={setNodeRef} {...attributes} {...listeners} role="button" aria-pressed={chosen} aria-label={`${name}. Pilarna flyttar, Skift och pilarna ändrar storleken.`}
    tabIndex={0} onPointerDownCapture={() => { byPointer.current = true; }} onClick={(event) => { byPointer.current = false; if (!passive) onSelect(event.shiftKey); }}
    onFocus={() => { if (!byPointer.current) onSelect(false); }} onKeyDown={onKey}
    className={cn("absolute touch-none rounded-md outline-none", passive ? "cursor-crosshair" : "cursor-grab", chosen && element.type !== "line" && "ring-2 ring-primary ring-offset-2 ring-offset-background",
      element.type === "line" && "rounded-full hover:bg-primary/10", element.type === "line" && chosen && "bg-primary/15")}
    style={placement(element, size, zoom)} data-map-item="" data-testid="image-map-element" data-element-type={element.type} data-element-id={element.id}>
    <Face element={element} targets={targets} rounds={rounds} size={size} hasMap={hasMap} alert={alert} live={false} dropTarget={dropTarget} />
  </div>;
}

function AreaCorner({ id, style, zoom }: { id: string; style: CSSProperties; zoom: number }) {
  const { setNodeRef, attributes, listeners } = useDraggable({ id: handleId("resize", id) });
  return <button type="button" ref={setNodeRef} {...attributes} {...listeners} aria-label="Ändra storlek" title="Dra för att ändra storlek" data-map-item=""
    className="absolute z-10 flex size-6 cursor-nwse-resize items-center justify-center rounded-full border bg-card text-primary shadow touch-none" style={{ ...style, transform: `translate(-50%, -50%) scale(${1 / zoom})` }} data-testid="image-map-resize">
    <MoveDiagonal2 className="size-3.5" aria-hidden="true" />
  </button>;
}

function EndHandle({ line, end, zoom }: { line: MapLine; end: "end1" | "end2"; zoom: number }) {
  const { setNodeRef, attributes, listeners } = useDraggable({ id: handleId(end, line.id) });
  const [x, y] = end === "end1" ? [line.x1, line.y1] : [line.x2, line.y2];
  return <button type="button" ref={setNodeRef} {...attributes} {...listeners} aria-label={end === "end1" ? "Flytta linjens början" : "Flytta linjens slut"} data-map-item=""
    className="absolute z-10 size-4 cursor-move rounded-full border-2 border-primary bg-card touch-none" style={{ left: `${x}%`, top: `${y}%`, transform: `translate(-50%, -50%) scale(${1 / zoom})` }} data-testid="image-map-line-end" />;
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
function LinkElement({ element, targets, rounds, size, zoom, hasMap, alert, highlighted, onFollow }: {
  element: MapElement; targets: readonly TargetPart[]; rounds: readonly RoundPoint[]; size: { w: number; h: number }; zoom: number; hasMap: boolean; alert: "danger" | "warning" | null; highlighted: boolean; onFollow: (target: MapTarget) => void;
}) {
  if (element.type === "line") return null;
  const missing = targetMissing(element.target, targets);
  const text = elementText(element, targets);
  const style = placement(element, size, zoom);
  const target = element.target;
  const mark = highlighted ? <Highlight area={element.type === "area"} /> : null;
  const round = target?.kind === "round" ? rounds.find((item) => item.id === target.id) ?? null : null;
  if (!target || missing || (target.kind === "round" && !round)) return <div className="absolute" style={style} title={missing ? `${text}: ${MISSING_TEXT.toLowerCase()}` : `${text}: inget mål valt`} data-map-item="" data-testid="image-map-element" data-element-type={element.type} data-missing={missing || undefined}>
    <Face element={element} targets={targets} rounds={rounds} size={size} hasMap={false} alert={null} live={false} />{mark}
  </div>;
  const look = "group absolute cursor-pointer rounded-md text-left outline-none";
  if (round) {
    const status = ROUND_STATUS[round.status];
    return <Popover.Root>
      <Popover.Trigger asChild><button type="button" className={look} style={style} aria-label={`Driftronden ${round.title}: ${status.label}`} data-map-item="" data-testid="image-map-element" data-element-type={element.type}>
        <Face element={element} targets={targets} rounds={rounds} size={size} hasMap={false} alert={null} live /><WhereTo text={`Visa driftronden ${round.title}`} element={element} />{mark}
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
    data-map-item="" data-testid="image-map-element" data-element-type={element.type} data-has-map={hasMap || undefined}>
    <Face element={element} targets={targets} rounds={rounds} size={size} hasMap={hasMap} alert={alert} live /><WhereTo text={whereTo} element={element} />{mark}
  </button>;
}
