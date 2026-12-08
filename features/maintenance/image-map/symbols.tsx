/**
 * Bildkartans symboler (2026-12-05: "Använd Google men ladda ner, jag vill inte ha grafiska bilder utan mer ikonliknande"):
 * Material Symbols Rounded from Google, downloaded into the repository (./material-symbol-paths.ts, ./material-symbols/) and drawn from
 * there – never fetched from Google. One style for all of them. They are pictures of the things, not codes from a standard or a symbol
 * sheet, and carry no manufacturer's name.
 *
 * On the map a symbol sits in a round badge (2026-12-05: "större och tydligare"): a filled disc in the primary colour with the symbol in
 * the primary text colour and a thin ring in the card colour round it, so it stands out on a light and on a dark background picture,
 * in both themes. Only the app's CSS variables, no colours of their own.
 */
"use client";

import { createContext, forwardRef, useContext, type ReactNode, type SVGProps } from "react";
import { DoorOpen, Footprints, Navigation, Signpost, SquareArrowOutUpRight, type LucideIcon } from "lucide-react";
import { isCustomSymbol, SYMBOL, symbolOf } from "@/lib/maintenance/image-map";
import type { CompanySymbol } from "@/lib/maintenance/map-symbols";
import { GOTO_ICON_NAME, GOTO_SYMBOL_PATH, MATERIAL_SYMBOL_PATH, MATERIAL_SYMBOL_VIEWBOX } from "./material-symbol-paths";

/**
 * Which picture each symbol has is chosen in ONE table, ./symbol-choice.json (2026-12-07: he picks among candidates on the page
 * scripts/maintenance/image-map-symbols.mjs writes). Change a letter there and run the script: it rewrites ./material-symbol-paths.ts.
 * Gå till's icon is a Lucide line icon (no arrow on a text button, 2026-10-24), its candidates here by name.
 */
const GOTO_ICONS: Record<string, LucideIcon> = { "door-open": DoorOpen, footprints: Footprints, "square-arrow-out-up-right": SquareArrowOutUpRight, navigation: Navigation, signpost: Signpost };
/**
 * Gå till drawn as the symbols are (2026-12-07, his own set: stacked layers): a filled drawing in the symbols' grid, in the
 * current text colour, sized like a Lucide icon by its class – so it fits the button and the ribbon the same way.
 */
const FilledGotoIcon = forwardRef<SVGSVGElement, SVGProps<SVGSVGElement>>(function FilledGotoIcon({ className, ...props }, ref) {
  return <svg ref={ref} viewBox={MATERIAL_SYMBOL_VIEWBOX} width={24} height={24} fill="currentColor" className={className} aria-hidden="true" focusable="false" {...props}><path d={GOTO_SYMBOL_PATH} /></svg>;
});
export const GotoIcon: LucideIcon = GOTO_SYMBOL_PATH ? FilledGotoIcon as unknown as LucideIcon : GOTO_ICONS[GOTO_ICON_NAME] ?? DoorOpen;

/** Just the symbol, in the current text colour (the chooser's tiles). */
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
/** The drawing for a symbol key: the company's own, its replacement of a built-in, else the built-in (an unknown key: Givare). */
export function symbolPath(kind: string, own: readonly CompanySymbol[]): string {
  if (isCustomSymbol(kind)) return own.find((symbol) => `custom:${symbol.id}` === kind)?.path ?? MATERIAL_SYMBOL_PATH.sensor;
  const builtin = symbolOf(kind);
  return own.find((symbol) => symbol.replaces === builtin)?.path ?? MATERIAL_SYMBOL_PATH[builtin] ?? MATERIAL_SYMBOL_PATH.sensor;
}
/** A symbol's name: the company's own name, else the built-in's. */
export function symbolName(kind: string, own: readonly CompanySymbol[]): string {
  if (isCustomSymbol(kind)) return own.find((symbol) => `custom:${symbol.id}` === kind)?.name ?? "Egen symbol";
  return SYMBOL[symbolOf(kind)].label;
}

export function SymbolGlyph({ kind, className }: { kind: string; className?: string }) {
  const own = useCompanySymbols();
  return <svg viewBox={MATERIAL_SYMBOL_VIEWBOX} fill="currentColor" className={className} aria-hidden="true" focusable="false">
    <path d={symbolPath(kind, own)} />
  </svg>;
}

/**
 * A symbol on the map: the symbol in its round badge (see the top of the file). `missing`: the target is gone – a card-coloured disc
 * with a dashed red ring and a red symbol, as an area whose target is gone. The size comes from `className` (size-10 on the map).
 */
export function SymbolBadge({ kind, missing = false, className }: { kind: string; missing?: boolean; className?: string }) {
  const own = useCompanySymbols();
  return <svg viewBox="0 0 40 40" className={className} aria-hidden="true" focusable="false">
    <circle cx="20" cy="20" r="19.5" fill="var(--card)" />
    {missing
      ? <circle cx="20" cy="20" r="17.4" fill="var(--card)" stroke="var(--destructive)" strokeWidth={2} strokeDasharray="4 3" />
      : <circle cx="20" cy="20" r="18" fill="var(--primary)" />}
    {/* The symbol fills most of the disc: 26 of its 36 units. */}
    <svg x="7" y="7" width="26" height="26" viewBox={MATERIAL_SYMBOL_VIEWBOX} style={{ color: missing ? "var(--danger-text)" : "var(--primary-foreground)" }}>
      <path d={symbolPath(kind, own)} fill="currentColor" />
    </svg>
  </svg>;
}
