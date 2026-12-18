"use client";

import { useMemo, useRef, useState } from "react";
import { FileUp, Import } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Field } from "@/features/kfid/ui";
import { DXF_MAX_BYTES, DXF_UNITS, DxfError, dxfToPlan, parseDxf, unitMm, type DxfDrawing } from "@/lib/maintenance/dxf";
import { DEFAULT_WALL_MM, parseLength, type FloorPlan } from "@/lib/maintenance/floor-plan";

/**
 * Importera DXF (2026-12-07): a drawing from a CAD program as the map's walls. The file is read here in the browser – nothing
 * is uploaded or sent to anyone else (lib/maintenance/dxf.ts). The person sees a preview, chooses the layers (a plan usually has
 * walls, furniture and text on different layers) and the unit (from the file when it says), and the wall thickness. DWG is closed:
 * the dialog says to save the drawing as DXF.
 */
const UNIT_KEYS = ["4", "5", "14", "6", "1", "2"];

export function DxfImport({ onImport }: { onImport: (drawn: { plan: FloorPlan; aspect: number }) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [drawing, setDrawing] = useState<{ file: string; data: DxfDrawing } | null>(null);
  const [layers, setLayers] = useState<ReadonlySet<string>>(new Set());
  const [unit, setUnit] = useState("4");
  const [thickness, setThickness] = useState(String(DEFAULT_WALL_MM));
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);

  const read = async (file: File) => {
    setError("");
    if (/\.dwg$/i.test(file.name)) { setError("DWG kan inte läsas. Spara som DXF i ert CAD-program och välj den filen."); return; }
    if (file.size > DXF_MAX_BYTES) { setError("Filen är för stor. Högst 15 MB."); return; }
    setReading(true);
    try {
      const data = parseDxf(await file.text());
      setDrawing({ file: file.name, data });
      setLayers(new Set(data.layers.map((layer) => layer.name)));
      setUnit(data.insunits !== null && DXF_UNITS[data.insunits] ? String(data.insunits) : "4");
    } catch (cause) {
      setDrawing(null);
      setError(cause instanceof DxfError ? cause.message : "Filen kunde inte läsas som DXF.");
    } finally { setReading(false); }
  };
  const chosen = useMemo(() => drawing ? drawing.data.segments.filter((segment) => layers.has(segment.layer)) : [], [drawing, layers]);
  const wallMm = parseLength(thickness) ?? 0;
  const problem = !drawing ? "Välj en DXF-fil först." : !chosen.length ? "Välj minst ett lager." : wallMm < 10 || wallMm > 2000 ? "Väggtjockleken ska vara 10–2 000 mm." : null;
  const importNow = () => {
    if (!drawing || problem) return;
    try { onImport(dxfToPlan(drawing.data, { layers: [...layers], mmPerUnit: unitMm(Number(unit)), thickness: wallMm })); }
    catch (cause) { setError(cause instanceof DxfError ? cause.message : "Ritningen kunde inte läsas in."); }
  };

  return <div className="grid gap-3" data-testid="image-map-dxf">
    <p className="-mt-2 text-xs text-muted-foreground">En ritning från ett CAD-program blir kartans väggar. DWG går inte att läsa: spara som DXF i ert CAD-program. Filen läses här i webbläsaren.</p>
    <input ref={input} type="file" accept=".dxf,.dwg,application/dxf,image/vnd.dxf" className="hidden" data-testid="image-map-dxf-input" onChange={(event) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (file) void read(file);
    }} />
    <div><Button type="button" variant="outline" onClick={() => input.current?.click()} disabled={reading} data-testid="image-map-dxf-file"><FileUp />{reading ? "Läser…" : drawing ? "Välj en annan DXF" : "Välj DXF-fil"}</Button></div>
    {error ? <p className="text-xs text-danger" role="alert" data-testid="image-map-dxf-error">{error}</p> : null}
    {drawing ? <>
      <DxfPreview segments={chosen} />
      <p className="text-xs text-muted-foreground" data-testid="image-map-dxf-summary">{drawing.file}: {chosen.length.toLocaleString("sv-SE")} linjer valda{drawing.data.blocks ? `, ${drawing.data.blocks} block hoppas över (bryt upp dem i CAD-programmet om de behövs)` : ""}.</p>
      <fieldset className="grid gap-1.5" data-testid="image-map-dxf-layers">
        <legend className="field-label mb-1 text-xs font-medium">Lager</legend>
        <div className="grid max-h-36 gap-1 overflow-y-auto pr-1">
          {drawing.data.layers.map((layer) => <label key={layer.name} className="flex items-center gap-2 text-sm">
            <Checkbox checked={layers.has(layer.name)} onCheckedChange={(on) => setLayers((now) => { const next = new Set(now); if (on === true) next.add(layer.name); else next.delete(layer.name); return next; })} />
            <span className="min-w-0 flex-1 truncate">{layer.name}</span><span className="text-xs text-muted-foreground tabular-nums">{layer.count}</span>
          </label>)}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <Field id="image-map-dxf-unit" label="Ritningens enhet" value={unit} options={UNIT_KEYS} optionLabels={Object.fromEntries(UNIT_KEYS.map((key) => [key, DXF_UNITS[Number(key)].label]))} onChange={setUnit}
          help={drawing.data.insunits && DXF_UNITS[drawing.data.insunits] ? "Från filen." : "Filen säger inte; mm antas."} />
        <div className="grid content-start gap-1.5">
          <Label htmlFor="image-map-dxf-thickness" className="field-label text-xs font-medium">Väggtjocklek (mm)</Label>
          <Input id="image-map-dxf-thickness" inputMode="numeric" value={thickness} onChange={(event) => setThickness(event.target.value)} data-testid="image-map-dxf-thickness" />
        </div>
      </div>
      <div><Button type="button" onClick={importNow} disabledReason={problem} data-testid="image-map-dxf-import"><Import />Läs in ritningen</Button></div>
    </> : null}
  </div>;
}

/** The chosen lines, small, y turned as on the map. */
function DxfPreview({ segments }: { segments: DxfDrawing["segments"] }) {
  const shown = segments.slice(0, 5000);
  if (!shown.length) return <div className="flex aspect-[1.6] items-center justify-center rounded-lg border bg-muted/40 text-xs text-muted-foreground">Inga lager valda</div>;
  const xs = shown.flatMap((segment) => [segment.x1, segment.x2]), ys = shown.flatMap((segment) => [-segment.y1, -segment.y2]);
  const minX = Math.min(...xs), minY = Math.min(...ys), w = Math.max(1e-6, Math.max(...xs) - minX), h = Math.max(1e-6, Math.max(...ys) - minY);
  const pad = Math.max(w, h) * 0.04;
  return <svg viewBox={`${minX - pad} ${minY - pad} ${w + 2 * pad} ${h + 2 * pad}`} className="aspect-[1.6] w-full rounded-lg border bg-card text-foreground" role="img" aria-label="Förhandsvisning av ritningen" data-testid="image-map-dxf-preview">
    {shown.map((segment, index) => <line key={index} x1={segment.x1} y1={-segment.y1} x2={segment.x2} y2={-segment.y2} stroke="currentColor" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />)}
  </svg>;
}
