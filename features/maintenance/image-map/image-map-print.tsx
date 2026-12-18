"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { elementText, targetsFor, type ImageMap, type MapElement, type MapLine, type RoundPoint, type TargetPart } from "@/lib/maintenance/image-map";
import { emptyPlan, scaleBar, sheetOf } from "@/lib/maintenance/floor-plan";
import { Face, LINE_STROKE, placement } from "./image-map-canvas";
import { PlanLayer } from "./plan-layer";
import { SampleDrawing } from "./sample-plan";

/**
 * Skriv ut bildkartan (2026-12-07: utskrift/PDF av planen): the map on one A4 or A3 sheet in landscape – a title, the plan with
 * its walls, doors, gates, windows, room names and areas, the symbols, buttons and Gå till, the scale bar, and the day it was printed.
 *
 * As the place labels print (features/workflow/place-labels.tsx): a copy of the sheet lies directly in <body> and is the only thing
 * printed, so the app's frame neither shows nor cuts it; the print dialog also saves it as PDF. Always in the light theme's colours
 * (paper is white). The sheet is drawn only while printing and the dialog opens once its picture has loaded.
 */
export type Paper = "A4" | "A3";
export const PAPER_LABEL: Record<Paper, string> = { A4: "A4 liggande", A3: "A3 liggande" };
/** The printable box in mm (landscape, 10 mm margin), less the title and the foot. */
const PAPER_MM: Record<Paper, { w: number; h: number }> = { A4: { w: 277, h: 190 - 24 }, A3: { w: 400, h: 277 - 24 } };
const PX_PER_MM = 96 / 25.4;
/** The map's box on the paper in mm: as large as fits, its proportions kept. */
export function printBox(paper: Paper, aspect: number) {
  const box = PAPER_MM[paper];
  const widthMm = Math.min(box.w, box.h * (aspect || 1.6));
  return { widthMm, heightMm: widthMm / (aspect || 1.6), paperWidthMm: box.w };
}
/** The light theme's colours for paper, whatever the screen shows. */
const PAPER_COLOURS = {
  "--background": "#ffffff", "--card": "#ffffff", "--foreground": "#0f172a", "--muted-foreground": "#46566b", "--border": "#cbd5e1", "--primary": "#0b65c2",
  "--primary-foreground": "#ffffff", "--popover": "#ffffff", "--popover-foreground": "#0f172a", "--muted": "#f1f5f9", "--destructive": "#dc2626", "--danger-text": "#b91c1c",
  color: "#0f172a", background: "#ffffff",
} as React.CSSProperties;

const PRINT_CSS = (paper: Paper) => `@media screen { .image-map-print { display: none !important; } }
@media print { html, body { height: auto !important; overflow: visible !important; background: #fff !important; } body > *:not(.image-map-print) { display: none !important; } .image-map-print { display: block !important; } @page { size: ${paper} landscape; margin: 10mm; } }`;

export function ImageMapPrint({ map, backgroundUrl, title, subtitle, targets, everything, rounds, paper, onDone }: {
  map: ImageMap; backgroundUrl: string | null; title: string; subtitle: string; targets: readonly TargetPart[]; everything: readonly TargetPart[]; rounds: readonly RoundPoint[];
  paper: Paper; onDone: () => void;
}) {
  const sheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let cancelled = false;
    const done = () => { window.removeEventListener("afterprint", done); if (!cancelled) onDone(); };
    const images = [...(sheetRef.current?.querySelectorAll("img") ?? [])];
    void Promise.all(images.map((image) => image.decode().catch(() => undefined))).then(() => {
      if (cancelled) return;
      window.addEventListener("afterprint", done);
      window.print();
    });
    return () => { cancelled = true; window.removeEventListener("afterprint", done); };
  }, [onDone]);

  const aspect = map.aspect || 1.6;
  const { widthMm, heightMm, paperWidthMm } = printBox(paper, aspect);
  const size = { w: widthMm * PX_PER_MM, h: heightMm * PX_PER_MM };
  const plan = map.plan ?? emptyPlan(null);
  const sheet = sheetOf(plan, aspect);
  const pxMm = sheet.width / size.w;
  const scaleKnown = map.background.kind === "plan" || plan.mmPerWidth !== null;
  const bar = scaleKnown ? scaleBar(pxMm, 140) : null;
  const listFor = (element: MapElement) => targetsFor(element, targets, everything);
  const lines = map.elements.filter((element): element is MapLine => element.type === "line");
  const day = new Date().toLocaleDateString("sv-SE", { day: "numeric", month: "long", year: "numeric" });

  return createPortal(<div className="image-map-print" style={PAPER_COLOURS} data-testid="image-map-print">
    <style>{PRINT_CSS(paper)}</style>
    <div ref={sheetRef} style={{ width: `${paperWidthMm}mm`, fontFamily: "inherit" }}>
      <header style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "6mm", marginBottom: "4mm" }}>
        <h1 style={{ fontSize: "16pt", fontWeight: 700, margin: 0 }}>{title}</h1>
        <p style={{ fontSize: "9pt", margin: 0, color: "#46566b" }}>{subtitle}</p>
      </header>
      <div style={{ position: "relative", width: `${widthMm}mm`, height: `${heightMm}mm`, overflow: "hidden", border: "0.3mm solid #cbd5e1", margin: "0 auto" }}>
        {map.background.kind === "sample" ? <SampleDrawing drawing={map.background.drawing} className="absolute inset-0 size-full" />
          : map.background.kind === "image" || map.background.kind === "upload" ? backgroundUrl
            // eslint-disable-next-line @next/next/no-img-element -- the company's own picture, printed as it is
            ? <img src={backgroundUrl} alt="" className="absolute inset-0 size-full object-fill" /> : null : null}
        <PlanLayer plan={plan} sheet={sheet} pxMm={pxMm} editing={false} selected={null} />
        {map.elements.filter((element) => element.type === "area").map((element) => <div key={element.id} className="absolute" style={placement(element, size, 1)}>
          <Face element={element} targets={listFor(element)} rounds={rounds} size={size} hasMap={false} alert={null} live={false} /></div>)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full">
          {lines.map((line) => <line key={line.id} x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} strokeWidth={3} strokeLinecap="round" vectorEffect="non-scaling-stroke" className={LINE_STROKE[line.style] ?? LINE_STROKE.other}><title>{elementText(line, targets)}</title></line>)}
        </svg>
        {map.elements.filter((element) => element.type === "button" || element.type === "symbol" || element.type === "goto").map((element) => <div key={element.id} className="absolute" style={placement(element, size, 1)}>
          <Face element={element} targets={listFor(element)} rounds={rounds} size={size} hasMap={false} alert={null} live={false} /></div>)}
        {bar ? <div style={{ position: "absolute", left: "3mm", bottom: "3mm", background: "#ffffffe6", padding: "1mm 1.5mm", fontSize: "8pt", fontWeight: 600 }} data-testid="image-map-print-scale">
          <span style={{ display: "block" }}>Skala {bar.label}</span>
          <span style={{ display: "block", marginTop: "0.8mm", height: "1.6mm", width: bar.px, borderLeft: "0.5mm solid #0f172a", borderRight: "0.5mm solid #0f172a", borderBottom: "0.5mm solid #0f172a" }} />
        </div> : null}
      </div>
      <p style={{ fontSize: "8pt", color: "#46566b", margin: "3mm 0 0" }}>Utskriven {day}</p>
    </div>
  </div>, document.body);
}
