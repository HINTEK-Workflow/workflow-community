/**
 * Bildkartans symboler (2026-12-11: "inga ikoner från Google"): line icons from Lucide (lucide-react, the icons of the whole
 * app) and, where Lucide has no picture of the thing, Workflow's own drawings in the same grid and style (./drawn-symbols.ts). One
 * style for all of them. They are pictures of the things, not codes from a standard or a symbol sheet,
 * and carry no manufacturer's name. Nothing is fetched: the icons are part of the app.
 *
 * ONE table chooses the picture, SYMBOL_ICON below. The keys are what a saved map holds (lib/maintenance/image-map.ts SYMBOLS); the
 * picture behind a key may change, the key never does – so a map saved with the earlier pictures shows the new ones with no change
 * of data.
 *
 * On the map a symbol sits in a round badge (2026-12-05: "större och tydligare"): a filled disc in the primary colour with the
 * symbol in the primary text colour and a thin ring in the card colour round it, so it stands out on a light and on a dark background
 * picture, in both themes. Only the app's CSS variables, no colours of their own.
 */
"use client";

import { createContext, useContext, type ReactNode } from "react";
import {
  AlarmSmoke, BellRing, Cog, DoorOpen, Engine, EvCharger, Fan, Faucet, FireExtinguisher, Funnel, Gauge, Heater, Layers, Lightbulb, OctagonX, Plug, Radio, Snowflake, Thermometer,
  Warehouse, Zap, type LucideIcon,
} from "lucide-react";
import { isCustomSymbol, SYMBOL, symbolOf, type SymbolKind } from "@/lib/maintenance/image-map";
import { SYMBOL_VIEWBOX, type CompanySymbol } from "@/lib/maintenance/map-symbols";
import {
  CompressorSymbol, ConveyorSymbol, FlowSymbol, GateSymbol, HoistSymbol, LevelSymbol, PanelSymbol, PumpSymbol, SubstationSymbol, TransformerSymbol, ValveSymbol,
} from "./drawn-symbols";

/** The picture of every built-in symbol: a Lucide icon, or one of Workflow's own drawings (…Symbol) where Lucide has none. */
export const SYMBOL_ICON: Record<SymbolKind, LucideIcon> = {
  sensor: Radio,
  temperature: Thermometer,
  pressure: Gauge,
  level: LevelSymbol,
  flow: FlowSymbol,
  alarm: BellRing,
  smoke: AlarmSmoke,
  machine: Cog,
  motor: Engine,
  pump: PumpSymbol,
  fan: Fan,
  valve: ValveSymbol,
  filter: Funnel,
  compressor: CompressorSymbol,
  conveyor: ConveyorSymbol,
  hoist: HoistSymbol,
  panel: PanelSymbol,
  substation: SubstationSymbol,
  transformer: TransformerSymbol,
  outlet: Plug,
  light: Lightbulb,
  generator: Zap,
  charger: EvCharger,
  heating: Heater,
  cooling: Snowflake,
  water: Faucet,
  door: DoorOpen,
  gate: GateSymbol,
  estop: OctagonX,
  extinguisher: FireExtinguisher,
  store: Warehouse,
};

/**
 * Gå till's icon, on the map's button and in the ribbon: stacked layers, a way to another level (the picture the owner chose
 * 2026-12-07, now Lucide's). No arrow on a text button (2026-10-24).
 */
export const GotoIcon: LucideIcon = Layers;

/**
 * Egna symboler (2026-12-07; lib/maintenance/map-symbols.ts): the company's own symbols for everything drawn under the provider –
 * a "custom:<id>" key shows its drawing, and a built-in key shows the company's replacement when it has one. The drawings are already
 * sanitised path data; nothing else is ever put in the SVG.
 */
const CompanySymbolsContext = createContext<readonly CompanySymbol[]>([]);
export function CompanySymbolsProvider({ symbols, children }: { symbols: readonly CompanySymbol[]; children: ReactNode }) {
  return <CompanySymbolsContext.Provider value={symbols}>{children}</CompanySymbolsContext.Provider>;
}
export const useCompanySymbols = () => useContext(CompanySymbolsContext);

/**
 * The drawing for a symbol key: the company's own (filled path data in its own grid), its replacement of a built-in, else the
 * built-in's icon. An unknown key, or a company symbol that is gone, is a Givare.
 */
export type SymbolDrawing = { icon: LucideIcon } | { path: string };
export function symbolDrawing(kind: string, own: readonly CompanySymbol[]): SymbolDrawing {
  if (isCustomSymbol(kind)) {
    const path = own.find((symbol) => `custom:${symbol.id}` === kind)?.path;
    return path ? { path } : { icon: SYMBOL_ICON.sensor };
  }
  const builtin = symbolOf(kind);
  const path = own.find((symbol) => symbol.replaces === builtin)?.path;
  return path ? { path } : { icon: SYMBOL_ICON[builtin] ?? SYMBOL_ICON.sensor };
}
/** A symbol's name: the company's own name, else the built-in's. */
export function symbolName(kind: string, own: readonly CompanySymbol[]): string {
  if (isCustomSymbol(kind)) return own.find((symbol) => `custom:${symbol.id}` === kind)?.name ?? "Egen symbol";
  return SYMBOL[symbolOf(kind)].label;
}

/** Where a drawing sits inside another SVG (the badge); left out, the size comes from the class. */
type Box = { x?: number; y?: number; width?: number; height?: number };

/** A company's own drawing: one filled shape in the company symbols' grid, in the current text colour. */
export function PathGlyph({ path, className, ...box }: { path: string; className?: string } & Box) {
  return <svg viewBox={SYMBOL_VIEWBOX} fill="currentColor" className={className} aria-hidden="true" focusable="false" {...box}><path d={path} /></svg>;
}

/** Any drawing in the current text colour: a line icon, or a company's filled shape. */
function Drawing({ drawing, className, ...box }: { drawing: SymbolDrawing; className?: string } & Box) {
  if ("path" in drawing) return <PathGlyph path={drawing.path} className={className} {...box} />;
  const Icon = drawing.icon;
  return <Icon className={className} aria-hidden="true" focusable="false" {...box} />;
}

/** Just the symbol, in the current text colour (the chooser's tiles). */
export function SymbolGlyph({ kind, className }: { kind: string; className?: string }) {
  return <Drawing drawing={symbolDrawing(kind, useCompanySymbols())} className={className} />;
}

/** The drawing fills most of the disc: 26 of its 36 units, so a line icon's strokes are a little over 2 px on the 40 px badge. */
const IN_BADGE: Box = { x: 7, y: 7, width: 26, height: 26 };
/**
 * The round badge (see the top of the file) round any drawing. `missing`: the target is gone – a card-coloured disc with a dashed red
 * ring and a red symbol, as an area whose target is gone. The size comes from `className` (size-10 on the map).
 */
function Badge({ drawing, missing = false, className }: { drawing: SymbolDrawing; missing?: boolean; className?: string }) {
  return <svg viewBox="0 0 40 40" className={className} aria-hidden="true" focusable="false" style={{ color: missing ? "var(--danger-text)" : "var(--primary-foreground)" }}>
    <circle cx="20" cy="20" r="19.5" fill="var(--card)" />
    {missing
      ? <circle cx="20" cy="20" r="17.4" fill="var(--card)" stroke="var(--destructive)" strokeWidth={2} strokeDasharray="4 3" />
      : <circle cx="20" cy="20" r="18" fill="var(--primary)" />}
    <Drawing drawing={drawing} {...IN_BADGE} />
  </svg>;
}

/** A symbol on the map, in its badge. */
export function SymbolBadge({ kind, missing = false, className }: { kind: string; missing?: boolean; className?: string }) {
  return <Badge drawing={symbolDrawing(kind, useCompanySymbols())} missing={missing} className={className} />;
}

/** A drawing that is not (yet) one of the company's, from its sanitised path, as it will look on the map (Egna symboler). */
export function PathBadge({ path, className = "size-10" }: { path: string; className?: string }) {
  return <Badge drawing={{ path }} className={className} />;
}
