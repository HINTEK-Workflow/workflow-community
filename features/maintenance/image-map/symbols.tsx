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
import type { SymbolKind } from "@/lib/maintenance/image-map";
import { MATERIAL_SYMBOL_PATH, MATERIAL_SYMBOL_VIEWBOX } from "./material-symbol-paths";

/** Just the symbol, in the current text colour (the chooser's tiles). */
export function SymbolGlyph({ kind, className }: { kind: SymbolKind; className?: string }) {
  return <svg viewBox={MATERIAL_SYMBOL_VIEWBOX} fill="currentColor" className={className} aria-hidden="true" focusable="false">
    <path d={MATERIAL_SYMBOL_PATH[kind] ?? MATERIAL_SYMBOL_PATH.sensor} />
  </svg>;
}

/**
 * A symbol on the map: the symbol in its round badge (see the top of the file). `missing`: the target is gone – a card-coloured disc
 * with a dashed red ring and a red symbol, as an area whose target is gone. The size comes from `className` (size-10 on the map).
 */
export function SymbolBadge({ kind, missing = false, className }: { kind: SymbolKind; missing?: boolean; className?: string }) {
  return <svg viewBox="0 0 40 40" className={className} aria-hidden="true" focusable="false">
    <circle cx="20" cy="20" r="19.5" fill="var(--card)" />
    {missing
      ? <circle cx="20" cy="20" r="17.4" fill="var(--card)" stroke="var(--destructive)" strokeWidth={2} strokeDasharray="4 3" />
      : <circle cx="20" cy="20" r="18" fill="var(--primary)" />}
    {/* The symbol fills most of the disc: 26 of its 36 units. */}
    <svg x="7" y="7" width="26" height="26" viewBox={MATERIAL_SYMBOL_VIEWBOX} style={{ color: missing ? "var(--danger-text)" : "var(--primary-foreground)" }}>
      <path d={MATERIAL_SYMBOL_PATH[kind] ?? MATERIAL_SYMBOL_PATH.sensor} fill="currentColor" />
    </svg>
  </svg>;
}
