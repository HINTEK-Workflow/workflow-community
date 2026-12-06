"use client";

import { Trash2, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { EDITOR_SIDE_PANEL, EDITOR_SIDE_PANEL_HEAD, EditorPanelEmpty } from "@/components/editor-ribbon";
import { Field } from "@/features/kfid/ui";
import { cn } from "@/lib/utils";
import { ELEMENT_LABEL, elementText, LINE_STYLE_LABEL, LINE_STYLES, MISSING_TEXT, MAIN_MAP_NAME, SYMBOL, SYMBOLS, targetMissing, targetsFor, type MapElement, type MapTarget, type TargetPart } from "@/lib/maintenance/image-map";
import { SymbolGlyph } from "./symbols";

/**
 * Bildkarta: the chosen element's settings beside the picture (as the board editor's card panel): its text, what it points at (a
 * place, machine or part in this map's subtree, Förråd or a driftrond done there – never a free address), a symbol's kind (the
 * symbols in a grid with their names), a line's kind, and Ta bort. With nothing chosen it says how to begin and how many links no
 * longer have a target here.
 */
const targetValue = (target: MapTarget | null) => !target ? "" : target.kind === "store" || target.kind === "all" ? target.kind : `${target.kind}:${target.id}`;
function targetOf(value: string): MapTarget | null {
  if (value === "store") return { kind: "store" };
  const [kind, id] = value.split(":");
  if (value === "all") return { kind: "all" };
  if ((kind === "part" || kind === "place" || kind === "round") && id) return { kind, id };
  return null;
}

export function ImageMapPanel({ element, elements, targets, everything, ownerName, onChange, onRemove, onClose }: {
  element: MapElement | null; elements: readonly MapElement[]; targets: readonly TargetPart[]; everything: readonly TargetPart[]; ownerName: string;
  onChange: (element: MapElement) => void; onRemove: (id: string) => void; onClose: () => void;
}) {
  const missing = elements.filter((item) => item.type !== "line" && targetMissing(item.target, targetsFor(item, targets, everything))).length;
  const title = element ? `${ELEMENT_LABEL[element.type]}: ${elementText(element, targetsFor(element, targets, everything))}` : "Bildkartan";
  return <aside aria-label="Inställningar" className={EDITOR_SIDE_PANEL} data-testid="image-map-properties">
    <div className={cn(EDITOR_SIDE_PANEL_HEAD, "justify-between px-4 py-2.5")}>
      <h2 className="truncate text-sm font-semibold">{title}</h2>
      {element ? <IconButton label="Släpp markeringen" onClick={onClose}><X /></IconButton> : null}
    </div>
    {!element ? <>
      <EditorPanelEmpty>Klicka på något i bilden för att välja text och mål. Lägg till med Knapp, Ruta, Linje eller Symbol ovanför. Pilarna flyttar det markerade och Delete tar bort det.</EditorPanelEmpty>
      {missing ? <p className="mx-4 mb-4 flex items-start gap-1.5 text-xs text-danger" role="status"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{missing} mål finns inte längre här. {missing === 1 ? "Det är markerat" : "De är markerade"} med röd kant.</p> : null}
    </> : <div className="grid gap-4 p-4" key={element.id}>
      <Field id="image-map-label" label="Text" value={element.label} onChange={(value) => onChange({ ...element, label: value.slice(0, 60) })}
        help={element.type === "line" ? "Till exempel Huvudledning." : "Tom text visar målets namn."} />
      {element.type === "symbol" ? <div className="grid gap-1.5">
        <span className="field-label text-xs font-medium" id="image-map-symbol-label">Symbol</span>
        <div role="radiogroup" aria-labelledby="image-map-symbol-label" className="grid grid-cols-3 gap-1.5" data-testid="image-map-symbols">
          {SYMBOLS.map((kind) => {
            const { label, short } = SYMBOL[kind];
            const on = element.symbol === kind;
            return <button key={kind} type="button" role="radio" aria-checked={on} aria-label={label} title={label} onClick={() => onChange({ ...element, symbol: kind })} data-symbol={kind}
              className={cn("flex flex-col items-center gap-1 rounded-lg border px-1 py-2 text-[11px] leading-none outline-none focus-visible:ring-2 focus-visible:ring-ring", on ? "border-primary/40 bg-secondary text-secondary-foreground" : "text-muted-foreground hover:border-primary/40 hover:text-foreground")}>
              <SymbolGlyph kind={kind} className={cn("size-7", on && "text-primary")} /><span className="w-full truncate text-center">{short}</span>
            </button>;
          })}
        </div>
      </div> : null}
      {element.type === "line"
        ? <Field id="image-map-line-style" label="Slag" value={element.style} options={[...LINE_STYLES]} optionLabels={LINE_STYLE_LABEL}
          onChange={(value) => onChange({ ...element, style: value as typeof element.style })} />
        : element.type === "goto" ? <GotoSelect element={element} everything={everything} onChange={(target) => onChange({ ...element, target })} />
        : <TargetSelect element={element} targets={targets} ownerName={ownerName} onChange={(target) => onChange({ ...element, target })} />}
      <div><Button type="button" variant="outline" size="sm" className="text-destructive" onClick={() => onRemove(element.id)} data-testid="image-map-remove"><Trash2 />Ta bort</Button></div>
    </div>}
  </aside>;
}

/** Gå till: one select over the whole tree – Huvudkarta, every place, machine and part with its way down (the exception from the subtree rule). */
function GotoSelect({ element, everything, onChange }: { element: Extract<MapElement, { type: "goto" }>; everything: readonly TargetPart[]; onChange: (target: MapTarget | null) => void }) {
  const missing = targetMissing(element.target, everything);
  const value = targetValue(element.target);
  const option = (item: TargetPart) => <option key={`${item.kind}:${item.id}`} value={`${item.kind}:${item.id}`}>{item.path ? `${item.path} › ${item.name}` : item.name}</option>;
  return <div className="grid gap-1.5">
    <label htmlFor="image-map-goto" className="field-label text-xs font-medium">Gå till</label>
    <select id="image-map-goto" className="form-select" value={value} onChange={(event) => onChange(targetOf(event.target.value))} aria-invalid={missing || undefined} data-testid="image-map-goto">
      <option value="">Välj vart</option>
      {missing ? <option value={value}>Finns inte längre</option> : null}
      <option value="all">{MAIN_MAP_NAME} (Alla platser)</option>
      <optgroup label="Platser">{everything.filter((item) => item.kind === "place").map(option)}</optgroup>
      <optgroup label="Maskiner och delar">{everything.filter((item) => item.kind === "part").map(option)}</optgroup>
    </select>
    {missing ? <p className="text-xs text-danger" role="alert">Platsen, maskinen eller delen finns inte längre. Välj en ny.</p>
      : <p className="text-xs text-muted-foreground">En genväg till vilken nivå som helst i trädet. Ett klick öppnar den, på dess bildkarta om den har en.</p>}
  </div>;
}

/**
 * Mål (2026-12-05): one select over this map's subtree only – the places, then the machines and parts under the owner, each
 * with its way down – Förråd and the driftronder done on them.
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
      : <p className="text-xs text-muted-foreground">{element.target?.kind === "round" ? "Visar hur driftronden gick senast." : `Bara det som ligger under ${ownerName}, aldrig en fri länk.`}</p>}
  </div>;
}
