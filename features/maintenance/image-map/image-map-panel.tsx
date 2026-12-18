"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Shapes, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalDistributeCenter, AlignStartHorizontal, AlignStartVertical, AlignVerticalDistributeCenter, Check, Cog, FlipHorizontal2, GripVertical, MapPin, Plus, Ruler, Trash2, TriangleAlert, X, type LucideIcon } from "lucide-react";
import type { Align } from "@/lib/maintenance/map-selection";
import { FIRST_FLOOR, type Floor } from "@/lib/maintenance/floors";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EDITOR_SIDE_PANEL_HEAD, EditorPanelEmpty } from "@/components/editor-ribbon";
import { WORKSPACE_CARD, WORKSPACE_CARD_BODY } from "@/components/editor-workspace";
import { MAP_NODE_MIME, type DroppedNode } from "./image-map-canvas";
import { Field } from "@/features/kfid/ui";
import { cn } from "@/lib/utils";
import { ELEMENT_LABEL, elementText, LINE_STYLE_LABEL, LINE_STYLES, MISSING_TEXT, MAIN_MAP_NAME, SYMBOL, SYMBOLS, targetMissing, targetsFor, type MapBackground, type MapElement, type MapTarget, type TargetPart } from "@/lib/maintenance/image-map";
import {
  clampOpening, formatArea, formatM, formatMm, OPENING_LABEL, parseLength, removeWall, roomAt, setWallLength, wallLength, type FloorPlan, type OpeningKind,
} from "@/lib/maintenance/floor-plan";
import { SymbolGlyph, useCompanySymbols } from "./symbols";
import { customSymbolKey } from "@/lib/maintenance/map-symbols";

/**
 * Bildkarta: the chosen thing's settings beside the picture (as the board editor's card panel), always there while editing (
 * 2026-12-07: "den måste vara öppen medan man arbetar"):
 * - an element: its text, what it points at (a place, machine or part in this map's subtree, Förråd or a driftrond done there – never
 *   a free address), a symbol's kind (the symbols in a grid with their names), a line's kind, and Ta bort;
 * - a wall: its exact length and thickness in mm (type and Enter); a door or gate: its kind, width and side; a room name: its name and
 *   area in m²;
 * - nothing: how to begin, the sheet's size (a drawn plan) or the picture's scale (Sätt skala), and how many links have lost their target.
 */
/** The two side cards' parts of the column (Ritläget): the settings three fifths, the list two – fixed, so neither pushes the other. */
const PROPERTIES_SHARE = "flex-[3_1_0%]";
const LIST_SHARE = "flex-[2_1_0%]";
const targetValue = (target: MapTarget | null) => !target ? "" : target.kind === "store" || target.kind === "all" ? target.kind : `${target.kind}:${target.id}`;
function targetOf(value: string): MapTarget | null {
  if (value === "store") return { kind: "store" };
  const [kind, id] = value.split(":");
  if (value === "all") return { kind: "all" };
  if ((kind === "part" || kind === "place" || kind === "round") && id) return { kind, id };
  return null;
}

export function ImageMapPanel({ element, elements, targets, everything, ownerName, onChange, onRemove, onClose, plan, selected, onPlan, background, sheet, onSheet, onScaleTool, multi = [], onAlign, onSpread, onRemoveMarked, floors = [], floorId = FIRST_FLOOR, ownTarget, onFloorName, onRemoveFloor, onManageSymbols, nodesFrom = "list" }: {
  element: MapElement | null; elements: readonly MapElement[]; targets: readonly TargetPart[]; everything: readonly TargetPart[]; ownerName: string;
  onChange: (element: MapElement) => void; onRemove: (id: string) => void; onClose: () => void;
  plan: FloorPlan; selected: string | null; onPlan: (plan: FloorPlan, remember?: boolean) => void;
  background: MapBackground; sheet: { width: number; height: number };
  /** Where machines are dragged from: the page's tree (the editor in the page) or the list under this card (the editor alone in its window). */
  nodesFrom?: "tree" | "list";
  /** Rityta: a new real size of a drawn plan's sheet. */
  onSheet: (widthMm: number, heightMm: number) => void;
  /** Sätt skala: the tool that measures two points on the picture. */
  onScaleTool: () => void;
  /** Markera flera: the marked, and what can be done to them together. */
  multi?: readonly string[];
  onAlign?: (how: Align) => void;
  onSpread?: (axis: "x" | "y") => void;
  onRemoveMarked?: () => void;
  /** Våningar: the map's floors, the one shown, this map's own node (a Gå till to one of its floors), rename and remove. */
  floors?: readonly Floor[];
  floorId?: string;
  ownTarget?: MapTarget;
  onFloorName?: (name: string) => void;
  onRemoveFloor?: () => void;
  /** Egna symboler: opens the dialog for the company's own symbols (import, AI package, Skapa med AI). */
  onManageSymbols?: () => void;
}) {
  if (multi.length > 1) return <MultiSettings multi={multi} elements={elements} onAlign={onAlign} onSpread={onSpread} onRemove={onRemoveMarked} onClose={onClose} />;
  const missing = elements.filter((item) => item.type !== "line" && targetMissing(item.target, targetsFor(item, targets, everything))).length;
  const wall = selected ? plan.walls.find((item) => item.id === selected) ?? null : null;
  const opening = selected ? plan.openings.find((item) => item.id === selected) ?? null : null;
  const room = selected ? plan.rooms.find((item) => item.id === selected) ?? null : null;
  const title = element ? `${ELEMENT_LABEL[element.type]}: ${elementText(element, targetsFor(element, targets, everything))}`
    : wall ? "Vägg" : opening ? OPENING_LABEL[opening.kind] : room ? (room.name.trim() || "Rum") : "Bildkartan";
  const chosen = Boolean(element || wall || opening || room);
  const removeButton = (onClick: () => void) => <div><Button type="button" variant="outline" size="sm" className="text-destructive" onClick={onClick} data-testid="image-map-remove"><Trash2 />Ta bort</Button></div>;
  return <aside aria-label="Inställningar" className={cn(WORKSPACE_CARD, PROPERTIES_SHARE)} data-testid="image-map-properties">
    <div className={cn(EDITOR_SIDE_PANEL_HEAD, "shrink-0 justify-between px-4 py-2.5")}>
      <h2 className="truncate text-sm font-semibold">{title}</h2>
      {/* The button keeps its place also when nothing is chosen, so the title row never changes height. */}
      <IconButton size="icon-sm" label="Släpp markeringen" title="Släpp markeringen (Esc)" onClick={onClose} className={cn(!chosen && "invisible")} disabled={!chosen}><X /></IconButton>
    </div>
    <div className={WORKSPACE_CARD_BODY}>
    {wall ? <div className="grid gap-4 p-4" key={wall.id} data-testid="image-map-wall-panel">
      <MeasureField id="image-map-wall-length" label="Längd (mm)" value={wallLength(wall)} onCommit={(value) => onPlan(setWallLength(plan, wall.id, value))}
        help="Skriv till exempel 4500 eller 4,5 m och tryck Enter. Väggen växer från sin början, och väggar som möter den följer med." />
      <MeasureField id="image-map-wall-thickness" label="Tjocklek (mm)" value={wall.thickness} min={10} max={2000}
        onCommit={(value) => onPlan({ ...plan, walls: plan.walls.map((item) => item.id === wall.id ? { ...item, thickness: value } : item) })} />
      <p className="text-xs text-muted-foreground">Dra väggen för att flytta den, eller en hörnpunkt för att ändra den. Håll Alt för att släppa rutnätet.</p>
      {removeButton(() => { onPlan(removeWall(plan, wall.id)); onClose(); })}
    </div> : opening ? <div className="grid gap-4 p-4" key={opening.id} data-testid="image-map-opening-panel">
      <Field id="image-map-opening-kind" label="Slag" value={opening.kind} options={["door", "gate", "window"]} optionLabels={OPENING_LABEL}
        onChange={(kind) => updateOpening(plan, opening.id, { kind: kind as OpeningKind }, onPlan)} />
      <MeasureField id="image-map-opening-width" label="Bredd (mm)" value={opening.width} min={100} max={50_000} onCommit={(width) => updateOpening(plan, opening.id, { width }, onPlan)} />
      {opening.kind === "door" ? <div><Button type="button" variant="outline" size="sm" onClick={() => updateOpening(plan, opening.id, { flip: !opening.flip }, onPlan)} data-testid="image-map-opening-flip"><FlipHorizontal2 />Vänd dörren</Button></div> : null}
      <p className="text-xs text-muted-foreground">Dra {opening.kind === "door" ? "dörren" : opening.kind === "gate" ? "porten" : "fönstret"} längs väggen för att flytta {opening.kind === "window" ? "det" : "den"}.</p>
      {removeButton(() => { onPlan({ ...plan, openings: plan.openings.filter((item) => item.id !== opening.id) }); onClose(); })}
    </div> : room ? <RoomSettings key={room.id} plan={plan} room={room} onPlan={onPlan} onRemove={() => { onPlan({ ...plan, rooms: plan.rooms.filter((item) => item.id !== room.id) }); onClose(); }} />
    : !element ? <>
      <EditorPanelEmpty>Välj ett verktyg ovanför: Vägg (W), Dörr (D), Port (P), Fönster (F), Text (T), Symbol (S) eller Mät (M). Dra en maskin från {nodesFrom === "tree" ? "trädet" : "listan här under"} till ritytan för att lägga in den, eller till en symbol för att koppla den. Högerklicka på något för att kopiera, rotera, koppla eller ta bort det. Ctrl+Z ångrar.</EditorPanelEmpty>
      <div className="grid gap-4 px-4 pb-4">
        {background.kind === "plan" ? <div className="grid grid-cols-2 gap-3" data-testid="image-map-sheet-size">
          <MeasureField id="image-map-sheet-width" label="Rityta, bredd (m)" unit="m" value={sheet.width} min={1000} max={2_000_000} onCommit={(width) => onSheet(width, sheet.height)} />
          <MeasureField id="image-map-sheet-height" label="Höjd (m)" unit="m" value={sheet.height} min={1000} max={2_000_000} onCommit={(height) => onSheet(sheet.width, height)} />
        </div> : <div className="grid gap-1.5" data-testid="image-map-scale">
          <span className="field-label text-xs font-medium">Skala</span>
          <p className="text-xs text-muted-foreground">{plan.mmPerWidth ? `Bildens bredd är ${formatM(plan.mmPerWidth)}. Mått och väggar följer skalan.` : "Ingen skala än. Klicka på två punkter i bilden och skriv det verkliga avståndet, så stämmer måtten."}</p>
          <div><Button type="button" variant="outline" size="sm" onClick={onScaleTool} data-testid="image-map-scale-start"><Ruler />{plan.mmPerWidth ? "Ändra skala" : "Sätt skala"}</Button></div>
        </div>}
        {onFloorName ? <FloorSettings key={floorId} name={floors.find((item) => item.id === floorId)?.name ?? ""} onName={onFloorName} onRemove={onRemoveFloor} /> : null}
        {missing ? <p className="flex items-start gap-1.5 text-xs text-danger" role="status"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{missing} mål finns inte längre här. {missing === 1 ? "Det är markerat" : "De är markerade"} med röd kant.</p> : null}
      </div>
    </> : <div className="grid gap-4 p-4" key={element.id}>
      <Field id="image-map-label" label="Text" value={element.label} onChange={(value) => onChange({ ...element, label: value.slice(0, 60) })}
        help={element.type === "line" ? "Till exempel Huvudledning." : "Tom text visar målets namn."} />
      {element.type === "symbol" ? <SymbolChooser element={element} onChange={onChange} onManage={onManageSymbols} /> : null}
      {element.type === "line"
        ? <Field id="image-map-line-style" label="Slag" value={element.style} options={[...LINE_STYLES]} optionLabels={LINE_STYLE_LABEL}
          onChange={(value) => onChange({ ...element, style: value as typeof element.style })} />
        : element.type === "goto" ? <GotoSelect element={element} everything={everything} floors={floors.length > 1 ? floors : []} ownTarget={ownTarget}
          onChange={(target, label) => onChange({ ...element, target, label: label && !element.label.trim() ? label : element.label })} />
        : <TargetSelect element={element} targets={targets} ownerName={ownerName} onChange={(target) => onChange({ ...element, target })} />}
      {removeButton(() => onRemove(element.id))}
    </div>}
    </div>
  </aside>;
}
const NODE_LIST_LIMIT = 200;
/**
 * Platser och maskiner (Ritläget, 2026-12-10): what lies under the map's node, to put on the drawing – drag a row to the surface
 * (a machine onto a symbol links that symbol), or press + to lay it in the middle. The same thing the page's tree does when it is
 * dragged from (the same data in the drag), here because the drawing fills the window. A tick marks what is already on this floor.
 */
export function MapNodeList({ targets, elements, ownerName, typeOf, onAdd }: {
  targets: readonly TargetPart[]; elements: readonly MapElement[]; ownerName: string;
  /** A machine's type (the symbol it gets). */
  typeOf: (id: string) => string;
  onAdd: (node: DroppedNode) => void;
}) {
  const [query, setQuery] = useState("");
  const nodes = useMemo(() => targets.filter((item): item is TargetPart & { kind: "part" | "place" } => item.kind !== "round"), [targets]);
  const placed = useMemo(() => new Set(elements.flatMap((element) => element.type !== "line" && element.target && "id" in element.target ? [`${element.target.kind}:${element.target.id}`] : [])), [elements]);
  const wanted = query.trim().toLowerCase();
  const found = wanted ? nodes.filter((item) => `${item.path} ${item.name}`.toLowerCase().includes(wanted)) : nodes;
  const shown = found.slice(0, NODE_LIST_LIMIT);
  const nodeOf = (item: TargetPart & { kind: "part" | "place" }): DroppedNode => ({ kind: item.kind, id: item.id, name: item.name, partType: item.kind === "part" ? typeOf(item.id) : "" });
  return <section aria-label="Platser och maskiner" className={cn(WORKSPACE_CARD, LIST_SHARE)} data-testid="image-map-nodes">
    <div className={cn(EDITOR_SIDE_PANEL_HEAD, "shrink-0 px-4 py-2.5")}><h2 className="truncate text-sm font-semibold">Platser och maskiner</h2></div>
    {nodes.length > 8 ? <div className="shrink-0 border-b p-2"><Input aria-label="Sök plats eller maskin" placeholder="Sök plats eller maskin" value={query} onChange={(event) => setQuery(event.target.value)} className="h-8" data-testid="image-map-nodes-search" /></div> : null}
    <div className={WORKSPACE_CARD_BODY}>
      {!nodes.length ? <p className="p-4 text-xs leading-5 text-muted-foreground">Inget ligger under {ownerName} än. Lägg till platser och maskiner i trädet, så kan de läggas in på ritningen.</p>
        : !shown.length ? <p className="p-4 text-xs text-muted-foreground">Inget matchar sökningen.</p>
        : <ul className="p-1">
          {shown.map((item) => {
            const Icon = item.kind === "place" ? MapPin : Cog;
            const on = placed.has(`${item.kind}:${item.id}`);
            return <li key={`${item.kind}:${item.id}`} draggable title="Dra till ritytan" data-testid="image-map-node-row" data-node-kind={item.kind} data-node-id={item.id} data-placed={on || undefined}
              onDragStart={(event) => { event.dataTransfer.setData(MAP_NODE_MIME[item.kind], JSON.stringify(nodeOf(item))); event.dataTransfer.effectAllowed = "move"; }}
              className="flex cursor-grab items-center gap-1.5 rounded-md px-1.5 py-1 text-sm hover:bg-secondary/60 active:cursor-grabbing">
              <GripVertical className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="min-w-0 flex-1"><span className="block truncate">{item.name}</span>{item.path ? <span className="block truncate text-[11px] leading-4 text-muted-foreground">{item.path}</span> : null}</span>
              {on ? <Check className="size-4 shrink-0 text-muted-foreground" aria-label="Finns på ritningen" /> : null}
              <IconButton label={`Lägg in ${item.name} på ritningen`} className="size-7 shrink-0" onClick={() => onAdd(nodeOf(item))} data-testid="image-map-node-add"><Plus /></IconButton>
            </li>;
          })}
        </ul>}
      {found.length > shown.length ? <p className="px-4 pb-3 text-xs text-muted-foreground">Visar {shown.length} av {found.length}. Sök för att hitta fler.</p> : null}
    </div>
  </section>;
}

function updateOpening(plan: FloorPlan, id: string, change: Partial<FloorPlan["openings"][number]>, onPlan: (plan: FloorPlan) => void) {
  onPlan({ ...plan, openings: plan.openings.map((opening) => {
    if (opening.id !== id) return opening;
    const wall = plan.walls.find((item) => item.id === opening.wallId);
    const next = { ...opening, ...change };
    return wall ? clampOpening(next, wall) : next;
  }) });
}

/** A room name: the name, and the area of the walls round it. */
function RoomSettings({ plan, room, onPlan, onRemove }: { plan: FloorPlan; room: FloorPlan["rooms"][number]; onPlan: (plan: FloorPlan, remember?: boolean) => void; onRemove: () => void }) {
  const area = roomAt(plan, room);
  // A new name is written at once: the field has the focus when the name is empty (Text puts the name where one clicked) – without
  // scrolling the page to it (#52: the page must not jump while drawing), as autoFocus would.
  const field = useRef<HTMLInputElement>(null);
  const focusFirst = useRef(!room.name);
  useEffect(() => { if (focusFirst.current) field.current?.focus({ preventScroll: true }); }, []);
  return <div className="grid gap-4 p-4" data-testid="image-map-room-panel">
    <div className="grid gap-1.5">
      <Label htmlFor="image-map-room-name" className="field-label text-xs font-medium">Namn</Label>
      <Input ref={field} id="image-map-room-name" value={room.name} placeholder="Till exempel Pumprum" maxLength={60}
        onChange={(event) => onPlan({ ...plan, rooms: plan.rooms.map((item) => item.id === room.id ? { ...item, name: event.target.value.slice(0, 60) } : item) }, false)} data-testid="image-map-room-name" />
    </div>
    <p className="text-sm" data-testid="image-map-room-area-text">{area ? <>Yta <span className="font-semibold">{formatArea(area.area)}</span></> : <span className="text-xs text-muted-foreground">Väggarna sluter inte runt namnet. Rita väggarna runt rummet så räknas ytan.</span>}</p>
    <div><Button type="button" variant="outline" size="sm" className="text-destructive" onClick={onRemove} data-testid="image-map-remove"><Trash2 />Ta bort</Button></div>
  </div>;
}

/**
 * A measure typed in mm (or m with `unit`): it is kept on Enter or when the field is left, never letter by letter, and a text that is
 * not a length says so. "4,5 m" and "450 cm" are understood too.
 */
function MeasureField({ id, label, value, onCommit, help, unit = "mm", min = 1, max = 10_000_000 }: {
  id: string; label: string; value: number; onCommit: (mm: number) => void; help?: string; unit?: "mm" | "m"; min?: number; max?: number;
}) {
  const shown = unit === "m" ? String(Math.round(value / 100) / 10).replace(".", ",") : String(Math.round(value));
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");
  const commit = () => {
    if (text === null) return;
    const mm = parseLength(text, unit);
    if (!mm || mm < min || mm > max) { setError(`Skriv ett mått mellan ${unit === "m" ? formatM(min) : formatMm(min)} och ${unit === "m" ? formatM(max) : formatMm(max)}.`); return; }
    setError("");
    setText(null);
    if (Math.round(mm) !== Math.round(value)) onCommit(mm);
  };
  return <div className="grid min-w-0 content-start gap-1.5">
    <Label htmlFor={id} className="field-label text-xs font-medium">{label}</Label>
    <Input id={id} inputMode="decimal" value={text ?? shown} onChange={(event) => setText(event.target.value)} onBlur={commit} aria-invalid={error ? true : undefined}
      aria-describedby={[help ? `${id}-help` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined}
      onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } if (event.key === "Escape") { setText(null); setError(""); } }} data-testid={id} />
    {error ? <p id={`${id}-error`} className="text-xs text-danger" role="alert">{error}</p> : help ? <p id={`${id}-help`} className="text-xs text-muted-foreground">{help}</p> : null}
  </div>;
}

/** Gå till: one select over the whole tree – Huvudkarta, every place, machine and part with its way down (the exception from the subtree rule). */
function GotoSelect({ element, everything, floors, ownTarget, onChange }: {
  element: Extract<MapElement, { type: "goto" }>; everything: readonly TargetPart[]; floors: readonly Floor[]; ownTarget?: MapTarget;
  /** The new target, and a text for an empty label (a floor: "Gå till Plan 2"). */
  onChange: (target: MapTarget | null, label?: string) => void;
}) {
  const missing = targetMissing(element.target, everything);
  const target = element.target;
  const toFloor = target && "floor" in target && target.floor && ownTarget && targetValue({ ...target, floor: undefined } as MapTarget) === targetValue(ownTarget) ? target.floor : null;
  const value = toFloor ? `floor:${toFloor}` : targetValue(target);
  const choose = (next: string) => {
    if (next.startsWith("floor:") && ownTarget) {
      const id = next.slice(6);
      onChange({ ...ownTarget, floor: id } as MapTarget, `Gå till ${floors.find((item) => item.id === id)?.name ?? ""}`);
      return;
    }
    onChange(targetOf(next));
  };
  const option = (item: TargetPart) => <option key={`${item.kind}:${item.id}`} value={`${item.kind}:${item.id}`}>{item.path ? `${item.path} › ${item.name}` : item.name}</option>;
  return <div className="grid gap-1.5">
    <label htmlFor="image-map-goto" className="field-label text-xs font-medium">Gå till</label>
    <select id="image-map-goto" className="form-select" value={value} onChange={(event) => choose(event.target.value)} aria-invalid={missing || undefined} data-testid="image-map-goto">
      <option value="">Välj vart</option>
      {missing ? <option value={value}>Finns inte längre</option> : null}
      {floors.length ? <optgroup label="Våningar på den här kartan">{floors.map((item) => <option key={item.id} value={`floor:${item.id}`}>{item.name}</option>)}</optgroup> : null}
      <option value="all">{MAIN_MAP_NAME} (Alla platser)</option>
      <optgroup label="Platser">{everything.filter((item) => item.kind === "place").map(option)}</optgroup>
      <optgroup label="Maskiner och delar">{everything.filter((item) => item.kind === "part").map(option)}</optgroup>
    </select>
    {missing ? <p className="text-xs text-danger" role="alert">Platsen, maskinen eller delen finns inte längre. Välj en ny.</p>
      : <p className="text-xs text-muted-foreground">En genväg till vilken nivå som helst i trädet. Snabbare: dra en plats från trädet till kartan.</p>}
  </div>;
}

/**
 * Mål (2026-12-05): one select over this map's subtree only – the places, then the machines and parts under the owner, each
 * with its way down – Förråd and the driftronder done on them. The quick way is to drag the machine from the tree onto the symbol
 * (2026-12-07); the select stays for the keyboard and touch.
 */
function TargetSelect({ element, targets, ownerName, onChange }: { element: Exclude<MapElement, { type: "line" }>; targets: readonly TargetPart[]; ownerName: string; onChange: (target: MapTarget | null) => void }) {
  const missing = targetMissing(element.target, targets);
  const value = targetValue(element.target);
  const places = targets.filter((item) => item.kind === "place");
  const parts = targets.filter((item) => item.kind === "part");
  const rounds = targets.filter((item) => item.kind === "round");
  const option = (item: TargetPart) => <option key={`${item.kind}:${item.id}`} value={`${item.kind}:${item.id}`}>{item.path ? `${item.path} › ${item.name}` : item.name}</option>;
  return <div className="grid gap-1.5">
    <label htmlFor="image-map-target" className="field-label text-xs font-medium">Mål</label>
    <select id="image-map-target" className="form-select" value={value} onChange={(event) => onChange(targetOf(event.target.value))} aria-invalid={missing || undefined} data-testid="image-map-target">
      <option value="">Inget mål</option>
      {missing ? <option value={value}>{MISSING_TEXT}</option> : null}
      {places.length ? <optgroup label={`Platser under ${ownerName}`}>{places.map(option)}</optgroup> : null}
      <optgroup label={`Maskiner och delar under ${ownerName}`}>
        {parts.length ? parts.map(option) : <option value="" disabled>Inga maskiner eller delar under {ownerName}</option>}
      </optgroup>
      <optgroup label="Förråd"><option value="store">Förråd</option></optgroup>
      {rounds.length ? <optgroup label="Driftronder">
        {rounds.map((round) => <option key={round.id} value={`round:${round.id}`}>{round.name}</option>)}
      </optgroup> : null}
    </select>
    {missing ? <p className="text-xs text-danger" role="alert">{MISSING_TEXT}. Kartan kan bara peka på det som ligger under {ownerName}. Välj ett nytt mål.</p>
      : <p className="text-xs text-muted-foreground">{element.target?.kind === "round" ? "Visar hur driftronden gick senast." : element.type === "symbol" ? "Snabbare: dra maskinen från trädet till symbolen." : `Bara det som ligger under ${ownerName}, aldrig en fri länk.`}</p>}
  </div>;
}

const ALIGN: { how: Align; label: string; icon: LucideIcon }[] = [
  { how: "left", label: "Vänsterkant", icon: AlignStartVertical }, { how: "centerX", label: "Mitten vågrätt", icon: AlignCenterVertical }, { how: "right", label: "Högerkant", icon: AlignEndVertical },
  { how: "top", label: "Överkant", icon: AlignStartHorizontal }, { how: "middleY", label: "Mitten lodrätt", icon: AlignCenterHorizontal }, { how: "bottom", label: "Nederkant", icon: AlignEndHorizontal },
];
/**
 * Markera flera (2026-12-07): how many are marked, Justera and Fördela for the symbols, buttons and Gå till among them, and Ta
 * bort for all. Moving: drag one of them, or the arrow keys.
 */
function MultiSettings({ multi, elements, onAlign, onSpread, onRemove, onClose }: {
  multi: readonly string[]; elements: readonly MapElement[]; onAlign?: (how: Align) => void; onSpread?: (axis: "x" | "y") => void; onRemove?: () => void; onClose: () => void;
}) {
  const points = elements.filter((element) => multi.includes(element.id) && (element.type === "symbol" || element.type === "button" || element.type === "goto")).length;
  return <aside aria-label="Inställningar" className={cn(WORKSPACE_CARD, PROPERTIES_SHARE)} data-testid="image-map-properties">
    <div className={cn(EDITOR_SIDE_PANEL_HEAD, "shrink-0 justify-between px-4 py-2.5")}>
      <h2 className="truncate text-sm font-semibold" data-testid="image-map-multi-count">{multi.length} markerade</h2>
      <IconButton size="icon-sm" label="Släpp markeringen" title="Släpp markeringen (Esc)" onClick={onClose}><X /></IconButton>
    </div>
    <div className={WORKSPACE_CARD_BODY}><div className="grid gap-4 p-4" data-testid="image-map-multi-panel">
      <p className="text-xs text-muted-foreground">Dra en av dem för att flytta alla, eller använd pilarna (100 mm, med Skift 10 mm). Väggar som möter de markerade följer med. Högerklicka för att kopiera, rotera eller spegla.</p>
      <div className="grid gap-1.5">
        <span className="field-label text-xs font-medium">Justera symbolerna</span>
        <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Justera symbolerna">
          {ALIGN.map(({ how, label, icon: Icon }) => <Button key={how} type="button" variant="outline" size="sm" title={label} aria-label={label} disabled={points < 2} onClick={() => onAlign?.(how)} data-testid={`image-map-align-${how}`}><Icon /></Button>)}
        </div>
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Fördela symbolerna">
          <Button type="button" variant="outline" size="sm" disabled={points < 3} onClick={() => onSpread?.("x")} data-testid="image-map-spread-x"><AlignHorizontalDistributeCenter />Fördela vågrätt</Button>
          <Button type="button" variant="outline" size="sm" disabled={points < 3} onClick={() => onSpread?.("y")} data-testid="image-map-spread-y"><AlignVerticalDistributeCenter />Fördela lodrätt</Button>
        </div>
        {points < 2 ? <p className="text-xs text-muted-foreground">Markera minst två symboler eller knappar för att justera, tre för att fördela.</p> : null}
      </div>
      <div><Button type="button" variant="outline" size="sm" className="text-destructive" onClick={onRemove} data-testid="image-map-remove"><Trash2 />Ta bort alla {multi.length}</Button></div>
    </div></div>
  </aside>;
}

/** The floor shown: its name (kept on Enter or when the field is left) and, for every floor but the first, Ta bort våningen. */
function FloorSettings({ name, onName, onRemove }: { name: string; onName: (name: string) => void; onRemove?: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => { if (text !== null && text.trim() && text.trim() !== name) onName(text.trim()); setText(null); };
  return <div className="grid gap-1.5" data-testid="image-map-floor-settings">
    <Label htmlFor="image-map-floor-name" className="field-label text-xs font-medium">Våningens namn</Label>
    <Input id="image-map-floor-name" value={text ?? name} maxLength={40} onChange={(event) => setText(event.target.value)} onBlur={commit}
      onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } if (event.key === "Escape") setText(null); }} data-testid="image-map-floor-name" />
    {onRemove ? <div><Button type="button" variant="outline" size="sm" className="text-destructive" onClick={onRemove} data-testid="image-map-floor-remove"><Trash2 />Ta bort våningen</Button></div> : null}
  </div>;
}

/**
 * The symbol's kind: the built-in symbols (with the company's replacement pictures) and, after them, the company's own symbols
 * (Egna symboler, 2026-12-07) – one radio group – and the button to the company's own symbols.
 */
function SymbolChooser({ element, onChange, onManage }: { element: Extract<MapElement, { type: "symbol" }>; onChange: (element: MapElement) => void; onManage?: () => void }) {
  const own = useCompanySymbols().filter((symbol) => !symbol.replaces);
  const tile = (key: string, label: string, short: string) => {
    const on = element.symbol === key;
    return <button key={key} type="button" role="radio" aria-checked={on} aria-label={label} title={label} onClick={() => onChange({ ...element, symbol: key as typeof element.symbol })} data-symbol={key}
      className={cn("flex flex-col items-center gap-1 rounded-lg border px-1 py-2 text-[11px] leading-none outline-none focus-visible:ring-2 focus-visible:ring-ring", on ? "border-primary/40 bg-secondary text-secondary-foreground" : "text-muted-foreground hover:border-primary/40 hover:text-foreground")}>
      <SymbolGlyph kind={key} className={cn("size-7", on && "text-primary")} /><span className="w-full truncate text-center">{short}</span>
    </button>;
  };
  return <div className="grid gap-1.5">
    <span className="field-label text-xs font-medium" id="image-map-symbol-label">Symbol</span>
    <div role="radiogroup" aria-labelledby="image-map-symbol-label" className="grid gap-2" data-testid="image-map-symbols">
      <div className="grid grid-cols-3 gap-1.5">{SYMBOLS.map((kind) => tile(kind, SYMBOL[kind].label, SYMBOL[kind].short))}</div>
      {own.length ? <>
        <span className="text-xs font-medium text-muted-foreground">Egna symboler</span>
        <div className="grid grid-cols-3 gap-1.5" data-testid="image-map-own-symbols">{own.map((symbol) => tile(customSymbolKey(symbol.id), symbol.name, symbol.name))}</div>
      </> : null}
    </div>
    {onManage ? <div><Button type="button" variant="outline" size="sm" onClick={onManage} data-testid="image-map-manage-symbols"><Shapes />Egna symboler</Button></div> : null}
  </div>;
}
